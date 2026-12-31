import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { scanPosts } from '../scripts/collect.mjs';
import { countReposts } from '../scripts/metrics.mjs';
import { browserSteps } from '../scripts/in-page.mjs';

// Real Chrome against a fictional LinkedIn: every request is answered here.
let browser, dir;
before(async () => { browser = await chromium.launch({ channel: 'chrome' }); dir = await mkdtemp(join(tmpdir(), 'scan-')); });
after(async () => { await browser?.close(); await rm(dir, { recursive: true, force: true }); });

const daily = Array.from({ length: 365 }, (_, i) => ({ date: new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10) }));
const book = { daily, topByImpressions: [{ date: '2026-03-02', value: 9 }], topByEngagements: [] };
const id = date => String(BigInt(Date.parse(date + 'T12:00:00Z')) << 22n);
const card = date => `<article data-urn="urn:li:activity:${id(date)}"><a data-view-name="feed-actor" href="/in/ada-example/">Ada Example</a><time>2d</time><p class="update-components-text">Post of ${date}</p><a href="/analytics/post-summary/urn:li:activity:${id(date)}/">Analytics</a><div>10 impressions</div><div>3 reposts</div></article>`;
async function run(dates, file, me = '', home = '<nav><a aria-label="View my profile" href="/in/ada-example/">Ada</a></nav>') {
  const context = await browser.newContext();
  await context.route('**/*', route => {
    const path = new URL(route.request().url()).pathname;
    return route.fulfill({ contentType: 'text/html', body: path === '/feed/' ? home : path === '/in/me/' ? me : `<main>${dates.map(card).join('')}</main>` });
  });
  try { return await scanPosts(context, book, file); } finally { await context.close(); }
}
const old = Array.from({ length: 12 }, (_, i) => `2025-11-${String(28 - i)}`);

test('the scan finds the profile, stops after the start of the period and feeds the slides', async () => {
  const file = join(dir, 'full.csv');
  const result = await run(['2026-12-01', '2025-06-01', '2026-03-02', '2026-03-01', ...old], file); // one old post out of order
  assert.deepEqual(result, { status: 'reached-start', posts: 3, used: true });
  const counted = countReposts(await readFile(file, 'utf8'), '2026-01-01', '2026-12-31');
  assert.equal(counted.total, 9);
  assert.deepEqual(counted.dates, ['2026-12-01', '2026-03-02', '2026-03-01']);
});

test('the profile comes from /in/me/ even when the home page has no link to it', async () => {
  const me = '<script>setTimeout(() => history.replaceState(null, "", "/in/ada-example/"), 300)</script>';
  const result = await run(['2026-12-01', '2026-03-02', ...old], join(dir, 'me.csv'), me, '<main>No profile link</main>');
  assert.equal(result.status, 'reached-start'); assert.equal(result.posts, 2);
});

test('a feed that stops loading too soon is left off the slides', async () => {
  const file = join(dir, 'short.csv');
  const result = await run(['2026-12-01'], file);
  assert.equal(result.status, 'no-more-loaded'); assert.equal(result.used, false); assert.match(result.reason, /earlier posts/);
  assert.equal(existsSync(file), false);
});

test('being signed out ends the scan without an error', async () => {
  const result = await run([], join(dir, 'none.csv'), '', '<form action="/login"><input type="password"></form>');
  assert.equal(result.status, 'sign-in-required'); assert.equal(result.used, false);
});

test('the in-page scan for the user\'s own Chrome saves the same posts', async () => {
  const context = await browser.newContext({ acceptDownloads: true });
  try {
    await context.route('**/*', route => route.fulfill({ contentType: 'text/html', body: `<main>${['2026-12-01', '2025-06-01', '2026-03-02', ...old].map(card).join('').replace('<div>3 reposts</div>', '<button aria-label="Repost">4</button>')}</main>` }));
    const page = await context.newPage();
    await page.goto('https://www.linkedin.com/in/ada-example/recent-activity/all/');
    const arriving = page.waitForEvent('download');
    const step = browserSteps(Date.parse('2026-12-31T10:00:00Z')).at(-1);
    assert.equal(await page.evaluate(step.script), 'scanning');
    const saved = JSON.parse(await readFile(await (await arriving).path(), 'utf8'));
    assert.equal(saved.scan.status, 'reached-start');
    assert.deepEqual(saved.scan.items.map(i => [i.activityId, i.reposts, i.content]), [[id('2026-12-01'), 4, 'Post of 2026-12-01'], [id('2026-03-02'), 3, 'Post of 2026-03-02']]);
  } finally { await context.close(); }
});
