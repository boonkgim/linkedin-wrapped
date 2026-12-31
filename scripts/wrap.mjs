#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { spawn } from 'node:child_process';
import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { browserCheck, collect, fromBrowser, rescan, Stop } from './collect.mjs';
import { build, chooseRoute, countReposts, findWorkbook, nameFromWorkbook, readWorkbook, requireFullYear, waitForWorkbook, workbookAge } from './metrics.mjs';
import { browserSteps } from './in-page.mjs';
import { render } from './render.mjs';

const { values: o } = parseArgs({ options: { out: { type: 'string' }, xlsx: { type: 'string' }, 'no-browser': { type: 'boolean' }, 'two-clicks': { type: 'boolean' }, check: { type: 'boolean' }, photo: { type: 'string' }, posts: { type: 'string' }, 'no-scan': { type: 'boolean' }, rescan: { type: 'boolean' }, 'browser-steps': { type: 'boolean' }, 'from-browser': { type: 'boolean' }, 'render-only': { type: 'boolean' }, reuse: { type: 'boolean' }, help: { type: 'boolean' } } });
if (o.help) {
  console.log(`node start.mjs [options]
  (none)            sign in if needed, download analytics, read your posts, calculate, render
  --no-scan         skip reading your posts (faster; no calendar, streak, reposts or themes)
  --out DIR         output folder (default ./linkedin-wrapped-output)
  --check           report what to tell the user and what to run; opens nothing
  --two-clicks      open your analytics in your usual browser, wait for you to export, then finish
  --browser-steps   print the pages and scripts for an agent driving the user's own Chrome
  --from-browser    wait for the two files those steps save in Downloads, then finish
  --no-browser      never open LinkedIn; use the newest AggregateAnalytics_*.xlsx in Downloads
  --xlsx FILE       the same, with a file you name
  --photo FILE      profile photo for the no-browser route
  --posts CSV       per-post counts (activityId, reposts), from another export; adds reposts and the posting calendar
  --rescan          read your posts again, keeping the last analytics download
  --reuse           recalculate from the last download
  --render-only     redraw after editing story.json`);
  process.exit(0);
}
if (o.rescan) o.reuse = true;
const TWO_CLICKS = 'Your LinkedIn analytics page is opening. Click Export, then Confirm. I will pick up the file and do the rest.';
const AUTOMATIC = 'I am opening LinkedIn in Chrome to read your own analytics and posts. LinkedIn restricts automated access, so if you would rather export the file yourself in two clicks, tell me.';
const NEXT = { // what the agent says, then runs
  automatic: { tellUser: `${AUTOMATIC} Please leave that window alone; it can take ten minutes or more.`, run: '' },
  'automatic-after-sign-in': { tellUser: `${AUTOMATIC} Sign in to LinkedIn in the window that opens, then close it. I will do the rest, which can take ten minutes or more.`, run: '' },
  'use-export': { tellUser: 'I am using the LinkedIn export in your Downloads folder.', run: '--no-browser' },
  manual: { tellUser: 'I cannot open a browser on this computer. On a computer where you use LinkedIn, open Analytics, then Post impressions, choose 365 days, and click Export, then Confirm. Give me the file.', run: '--xlsx FILE' },
  'install-chrome': { tellUser: 'This needs Google Chrome. Install it from https://www.google.com/chrome/, then ask me again.', run: null },
};
if (o['browser-steps']) { console.log(JSON.stringify(browserSteps(), null, 2)); process.exit(0); }
if (o.check) {
  const file = await findWorkbook();
  const facts = { export: file, exportAgeDays: workbookAge(file), ...browserCheck() };
  const route = chooseRoute(facts);
  console.log(JSON.stringify({ route, ...NEXT[route], ...facts }, null, 2));
  process.exit(0);
}
// Hands the address to the operating system, exactly like clicking a link. Nothing is automated.
async function openAnalytics() {
  const url = 'https://www.linkedin.com/analytics/creator/content/?metricType=IMPRESSIONS&timeRange=past_365_days';
  const [command, ...args] = { darwin: ['open', url], win32: ['rundll32', 'url.dll,FileProtocolHandler', url] }[process.platform] || ['xdg-open', url];
  const child = spawn(command, args, { detached: true, stdio: 'ignore' });
  await new Promise(done => {
    child.once('error', () => { console.error(`Could not open a browser. Open this page yourself: ${url}`); done(); });
    child.once('spawn', () => { child.unref(); done(); });
  });
}
async function browserFiles() {
  const since = Date.now() - 30 * 60000; // the steps may already have finished
  const data = await waitForWorkbook(since, { pattern: /^linkedin-wrapped-data.*\.json$/ });
  const file = data && await waitForWorkbook(since, { timeout: 30000 });
  if (!file) throw new Stop('export-missing', data ? 'The analytics export did not arrive in Downloads.' : 'The post scan did not save its file in Downloads.');
  browserData = JSON.parse(await readFile(data, 'utf8'));
  await rm(data); // made by this skill a moment ago
  return file;
}
let browserData = null;
async function twoClicks() {
  const since = Date.now();
  await openAnalytics();
  console.error(`${TWO_CLICKS} Waiting for the file…`);
  const file = await waitForWorkbook(since);
  if (!file) throw new Stop('export-missing', 'No new analytics file arrived in Downloads.');
  return file;
}
const dir = resolve(process.env.INIT_CWD || '.', o.out || 'linkedin-wrapped-output');
let scan = null;
try {
  if (!o['render-only']) {
    const source = join(dir, 'source');
    await mkdir(source, { recursive: true, mode: 0o700 });
    const given = o.xlsx ? resolve(process.env.INIT_CWD || '.', o.xlsx) : o['two-clicks'] ? await twoClicks() : o['from-browser'] ? await browserFiles() : o['no-browser'] && !o.reuse ? await findWorkbook() : null;
    if (o['no-browser'] && !given && !o.reuse) throw new Stop('export-missing', 'No AggregateAnalytics_*.xlsx in Downloads. On LinkedIn open Analytics, Post impressions, choose 365 days, Export, Confirm.');
    if (given) {
      await copyFile(given, join(source, 'analytics.xlsx'));
      if (o.photo) await copyFile(resolve(process.env.INIT_CWD || '.', o.photo), join(source, 'photo.jpg'));
      if (!browserData) await writeFile(join(source, 'page.json'), JSON.stringify({ name: nameFromWorkbook(given), photo: o.photo ? 'photo.jpg' : null }));
      console.error(`Analytics export used: ${given}`);
    }
    const saved = join(source, 'posts.csv');
    if (o.posts) await copyFile(resolve(process.env.INIT_CWD || '.', o.posts), saved);
    else if (!o.reuse) await rm(saved, { force: true });
    if (browserData) scan = await fromBrowser(source, browserData);
    if (!given && !o.reuse) scan = await collect(source, { scan: !o['no-scan'] && !o.posts });
    if (o.rescan) scan = await rescan(source);
    const page = existsSync(join(source, 'page.json')) ? JSON.parse(await readFile(join(source, 'page.json'), 'utf8')) : {};
    const book = await readWorkbook(join(source, 'analytics.xlsx'));
    requireFullYear(book);
    console.error(`Period: ${book.daily[0].date} to ${book.daily.at(-1).date}`);
    const posts = existsSync(saved) ? countReposts(await readFile(saved, 'utf8'), book.daily[0].date, book.daily.at(-1).date) : null;
    const data = build(book, page, posts);
    for (const [holder, key] of [[data, 'photo'], [data.top || {}, 'image']]) if (holder[key]) holder[key] = join('source', holder[key]);
    await writeFile(join(dir, 'wrapped.json'), JSON.stringify(data, null, 2));
    const texts = posts?.texts;
    if (texts) await writeFile(join(source, 'post-texts.json'), JSON.stringify(texts, null, 2));
    if (!posts) console.error('No post scan used, so the posting calendar and reposts are left out.');
  }
  console.log(JSON.stringify({ status: 'done', folder: dir, ...(scan ? { postScan: scan } : {}), ...await render(dir) }, null, 2));
} catch (error) {
  const status = error instanceof Stop ? error.status : 'failed', automatic = !o.xlsx && !o['no-browser'] && !o['two-clicks'] && !o['from-browser'] && !o.reuse && !o['render-only'];
  const next = status === 'chrome-missing' ? NEXT['install-chrome']
    : status === 'verification-required' ? { tellUser: 'LinkedIn wants a security check. Complete it yourself in Chrome, then ask me again.', run: null }
    : automatic ? { tellUser: `The automatic way did not work, so here is the easy one. ${TWO_CLICKS}`, run: '--two-clicks' } : {};
  console.log(JSON.stringify({ status, message: error.message.split('\n')[0], ...next }, null, 2));
  process.exitCode = error.status === 'sign-in-required' ? 2 : 1;
}
