import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { archiveAge, build, countReposts, parseCsv, readArchive, chooseRoute, requireFullYear, workbookAge } from '../scripts/metrics.mjs';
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

test('archive counts stay inside the period and read only the listed files', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'linkedin-wrapped-'));
  try {
    await writeFile(join(dir, 'Shares.csv'), 'Date,ShareLink,ShareCommentary\n2026-03-02 12:00:00,x,"One"\n2026-03-03 12:00:00,x,"Two"\n2024-03-03 12:00:00,x,"Old"\n');
    await writeFile(join(dir, 'Comments.csv'), 'Date,Link,Message\n2026-03-02 12:00:00,x,"\\"Yes\\""\n2026-03-04 12:00:00,x,ok\n');
    await writeFile(join(dir, 'Connections.csv'), 'Notes:\n"A preamble"\n\nFirst Name,Last Name,Connected On\nAda,Example,05 Mar 2026\nBob,Example,05 Mar 2020\n');
    await writeFile(join(dir, 'messages.csv'), 'must never be read');
    const archive = await readArchive(dir, '2026-01-01', '2026-12-31');
    assert.equal(archive.posts, 2); assert.equal(archive.commentsWritten, 2); assert.equal(archive.newConnections, 1);
    assert.equal(archive.reactionsGiven, null); assert.equal(archive.through, '2026-03-04');
    const data = build(book(), {}, archive);
    assert.equal(data.rhythm.streak, 2); assert.equal(data.rhythm.basis, 'written');
    // A feed scan knows when posts went live, so it replaces the archive's writing dates.
    const both = build(book(), {}, archive, { total: 0, through: null, dates: ['2026-03-09'], texts: [] });
    assert.equal(both.rhythm.basis, 'published'); assert.equal(both.rhythm.posts, 1); assert.equal(both.given.comments, 2);
    assert.ok(!JSON.stringify(archive).includes('must never be read'));
  } finally { await rm(dir, { recursive: true }); }
});

test('reposts come from per-post counts, never the yearly total', () => {
  const id = date => String(BigInt(Date.parse(date)) << 22n);
  const csv = `type,activityId,reposts,capturedAt\npost,${id('2026-03-02T12:00:00Z')},5,2026-06-01T00:00:00Z\npost,${id('2026-03-02T12:00:00Z')},5,2026-06-01T00:00:00Z\nrepost,${id('2026-03-05T12:00:00Z')},90,2026-06-01T00:00:00Z\npost,${id('2024-03-02T12:00:00Z')},7,2026-06-01T00:00:00Z\n`;
  assert.deepEqual(countReposts(csv, '2026-01-01', '2026-12-31'), { total: 5, through: '2026-06-01', dates: ['2026-03-02'], texts: [''] });
  const data = build(book(), {}, null, countReposts(csv, '2026-01-01', '2026-12-31'));
  assert.equal(data.rhythm.posts, 1); assert.equal(data.rhythm.basis, 'published'); assert.equal(data.rhythm.through, '2026-06-01');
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

test('the route follows what the computer can do', () => {
  const can = { exportAgeDays: null, chrome: true, desktop: true, usedBefore: false };
  assert.equal(chooseRoute(can), 'offer-script');
  assert.equal(chooseRoute({ ...can, usedBefore: true }), 'script');
  assert.equal(chooseRoute({ ...can, exportAgeDays: 1 }), 'use-export');
  assert.equal(chooseRoute({ ...can, exportAgeDays: 90 }), 'offer-script');
  assert.equal(chooseRoute({ ...can, desktop: false }), 'manual');
  assert.equal(chooseRoute({ ...can, chrome: false, exportAgeDays: 1 }), 'install-chrome');
  const now = Date.parse('2026-12-28T10:00:00Z');
  assert.equal(workbookAge('/x/AggregateAnalytics_Ada Example_2025-12-29_2026-12-28 (1).xlsx', now), 0);
  assert.equal(workbookAge('/x/AggregateAnalytics_Ada Example_2025-09-28_2026-09-27.xlsx', now), 92);
  assert.equal(workbookAge(null, now), null);
  assert.equal(archiveAge('/x/Complete_LinkedInDataExport_11-30-2026.zip', now), 28);
  assert.equal(archiveAge(null, now), null);
});

test('the export alone still makes a complete set', () => {
  const data = build(book());
  assert.equal(data.followers.gained, 7); assert.equal(data.rhythm, null);
  const names = slides(data, {}, {}).map(s => s.name);
  assert.deepEqual(names, ['cover', 'impressions', 'breakout', 'type', 'summary']);
});

test('post text and story wording cannot inject markup', () => {
  const data = build(book(), { name: '<img src=x>' });
  const html = slides(data, { topPostLine: '<script>alert(1)</script>' }, {}).map(s => s.html).join('');
  assert.ok(!html.includes('<script>') && !html.includes('<img src=x>'));
});
