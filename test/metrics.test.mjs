import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { audience, build, countReposts, parseCsv, postCoverage, chooseRoute, requireFullYear, waitForWorkbook, workbookAge } from '../scripts/metrics.mjs';
import { slides } from '../scripts/render.mjs';

// All fixtures are fictional.
const book = (extra = {}) => ({
  daily: Array.from({ length: 365 }, (_, i) => ({ date: new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10), impressions: i === 40 ? 5000 : 10, engagements: 1 })),
  gained: [{ date: '2026-01-02', count: 7 }], impressions: 8640, membersReached: 4000, engagements: 365, totalFollowers: 90,
  topByImpressions: [{ url: 'https://www.linkedin.com/posts/example', date: '2026-02-10', value: 4000 }], topByEngagements: [], demographics: [], ...extra });

test('CSV keeps rows apart when quotes are escaped either way', () => {
  const rows = parseCsv('Date,Message\n1,"she said \\"hi\\", twice"\n2,"a ""quoted"" word\nnext line"\n3,plain\n');
  assert.deepEqual(rows.map(r => r[0]), ['Date', '1', '2', '3']);
  assert.equal(rows[1][1], 'she said "hi", twice');
  assert.equal(rows[2][1], 'a "quoted" word\nnext line');
});

test('reposts come from per-post counts, never the yearly total', () => {
  const id = date => String(BigInt(Date.parse(date)) << 22n);
  const csv = `type,activityId,reposts,capturedAt\npost,${id('2026-03-02T12:00:00Z')},5,2026-06-01T00:00:00Z\npost,${id('2026-03-02T12:00:00Z')},5,2026-06-01T00:00:00Z\nrepost,${id('2026-03-05T12:00:00Z')},90,2026-06-01T00:00:00Z\npost,${id('2024-03-02T12:00:00Z')},7,2026-06-01T00:00:00Z\n`;
  assert.deepEqual(countReposts(csv, '2026-01-01', '2026-12-31'), { total: 5, through: '2026-06-01', dates: ['2026-03-02'], texts: [''] });
  const data = build(book(), {}, countReposts(csv, '2026-01-01', '2026-12-31'));
  assert.equal(data.rhythm.posts, 1); assert.equal(data.rhythm.through, '2026-06-01');
  assert.ok(slides(data, {}, {}).some(s => s.name === 'rhythm'));
  assert.equal(build(book(), { reposts: 50 }).received.reposts, null);
});

test('the top post keeps its text when its count moved after the page was read', () => {
  const url = 'https://www.linkedin.com/posts/example_share-7400000000000000001-abcd';
  const b = book({ topByImpressions: [{ url, date: '2026-02-10', value: 4003 }] });
  const page = { topPosts: [{ url: 'https://www.linkedin.com/feed/update/urn:li:share:7400000000000000001/', impressions: 4000, text: 'Hello', image: 'x.jpg' }] };
  assert.equal(build(b, page).top.text, 'Hello');
  page.topPosts[0].url = 'https://www.linkedin.com/feed/update/urn:li:share:7000000000000000000/';
  assert.equal(build(b, page).top.text, ''); // never another post's words
});

test('runners-up appear only when the ranking agrees on the biggest post', () => {
  const b = book({ topByImpressions: [{ url: 'https://www.linkedin.com/posts/example_share-7400000000000000001-abcd', date: '2026-02-10', value: 4003 }] });
  const topPosts = [{ activityId: '9', url: 'https://www.linkedin.com/feed/update/urn:li:share:7400000000000000001/', impressions: 4000, text: 'Hello' }];
  const ranking = ['9', '8', '7', '6', '5', '4'].map((activityId, i) => ({ activityId, impressions: 4000 - i, text: `Post ${activityId}` }));
  assert.deepEqual(build(b, { topPosts, ranking }).runnersUp.map(p => p.text), ['Post 8', 'Post 7', 'Post 6', 'Post 5']);
  assert.deepEqual(build(b, { topPosts, ranking: ranking.slice(1) }).runnersUp, []);
});

test('the audience slide uses the largest group per category and skips tiny shares', () => {
  const row = (kind, value, share) => ({ kind, value, share });
  const rows = [row('Seniority', 'Entry', '15%'), row('Seniority', 'Senior', '34%'), row('Location', 'Oslo', '28%'), row('Industry', 'Design', 0.19), row('Job title', 'Founder', '< 1%')];
  assert.deepEqual(audience(rows).groups.map(g => [g.value, g.percent]), [['Senior', 34], ['Oslo', 28], ['Design', 19]]);
  assert.equal(audience(rows.slice(0, 3)), null);
});

test('stub months at either end are dropped, longer part months are flagged', () => {
  const from = start => book({ daily: Array.from({ length: 365 }, (_, i) => ({ date: new Date(Date.parse(start) + i * 86400000).toISOString().slice(0, 10), impressions: 1, engagements: 0 })) });
  assert.equal(build(from('2026-01-04')).monthly.length, 12); // ends 3 Jan
  assert.equal(build(from('2026-01-29')).monthly.length, 12); // starts 29 Jan
  assert.equal(build(from('2026-01-16')).partMonths, true);
});

test('unreadable repost counts stop instead of counting as zero', () => {
  const id = String(BigInt(Date.parse('2026-03-02T12:00:00Z')) << 22n);
  assert.throws(() => countReposts(`activityId,reposts\n${id},1.2K\n`, '2026-01-01', '2026-12-31'));
});

test('a 7-day export is refused', () => {
  assert.throws(() => requireFullYear(book({ daily: book().daily.slice(0, 7) })), /covers 7 days/);
  assert.doesNotThrow(() => requireFullYear(book()));
});

test('the route is automatic wherever Chrome can open, otherwise it is the two clicks', () => {
  const can = { exportAgeDays: null, chrome: true, desktop: true, usedBefore: false };
  assert.equal(chooseRoute(can), 'automatic-after-sign-in');
  assert.equal(chooseRoute({ ...can, usedBefore: true, exportAgeDays: 1 }), 'automatic');
  assert.equal(chooseRoute({ ...can, desktop: false }), 'manual');
  assert.equal(chooseRoute({ ...can, desktop: false, exportAgeDays: 1 }), 'use-export');
  assert.equal(chooseRoute({ ...can, desktop: false, exportAgeDays: 90 }), 'manual');
  assert.equal(chooseRoute({ ...can, chrome: false, exportAgeDays: 1 }), 'install-chrome');
  const now = Date.parse('2026-12-28T10:00:00Z');
  assert.equal(workbookAge('/x/AggregateAnalytics_Ada Example_2025-12-29_2026-12-28 (1).xlsx', now), 0);
  assert.equal(workbookAge('/x/AggregateAnalytics_Ada Example_2025-09-28_2026-09-27.xlsx', now), 92);
  assert.equal(workbookAge(null, now), null);
});

test('the export alone still makes a complete set', () => {
  const data = build(book());
  assert.equal(data.followers.gained, 7); assert.equal(data.rhythm, null);
  const names = slides(data, {}, {}).map(s => s.name);
  assert.deepEqual(names, ['cover', 'impressions', 'breakout', 'type', 'summary']);
  const biggest = slides(data, {}, {}).find(s => s.name === 'breakout').html;
  assert.ok(biggest.includes('10 February') && !biggest.includes('class="post"')); // no empty card without post text
});

test('post text and story wording cannot inject markup', () => {
  const data = build(book(), { name: '<img src=x>' });
  const html = slides(data, { topPostLine: '<script>alert(1)</script>' }, {}).map(s => s.html).join('');
  assert.ok(!html.includes('<script>') && !html.includes('<img src=x>'));
});

test('a post scan counts only when it reaches back to the start of the period', () => {
  const b = book(); // top post dated 2026-02-10
  assert.equal(postCoverage('reached-start', [], b).complete, true);
  assert.equal(postCoverage('no-more-loaded', ['2026-06-01', '2026-02-10'], b).complete, true);
  assert.equal(postCoverage('no-more-loaded', ['2026-06-01'], b).complete, false);
  assert.equal(postCoverage('no-more-loaded', [], b).complete, false);
  for (const status of ['time-limit', 'browser-crashed', 'sign-in-required', 'ui-change-suspected']) assert.equal(postCoverage(status, ['2026-01-01'], b).complete, false);
});

test('two clicks: an older export is ignored and a new one is used once it has finished', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'downloads-'));
  try {
    await writeFile(join(folder, 'AggregateAnalytics_Ada_2025-01-01_2025-12-31.xlsx'), 'old');
    const since = Date.now() + 5000; // the file above now counts as older
    assert.equal(await waitForWorkbook(since, { folder, timeout: 60, every: 10 }), null);
    const file = join(folder, 'AggregateAnalytics_Ada_2026-01-01_2026-12-31.xlsx');
    await writeFile(file, ''); // browsers can create the file before filling it
    setTimeout(() => writeFile(file, 'new'), 60);
    assert.equal(await waitForWorkbook(Date.now(), { folder, timeout: 2000, every: 20 }), file);
  } finally { await rm(folder, { recursive: true }); }
});

test('a scan without any readable repost count leaves reposts out', () => {
  const id = String(BigInt(Date.parse('2026-03-02T12:00:00Z')) << 22n);
  const counted = countReposts(`activityId,reposts\n${id},\n`, '2026-01-01', '2026-12-31');
  assert.equal(counted.total, null); assert.equal(counted.dates.length, 1);
});
