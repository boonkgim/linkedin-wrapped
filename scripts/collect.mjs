// Opens the member's own analytics page once, runs LinkedIn's own Export, and reads what is on screen.
// No private APIs, no bot-detection workarounds. Stops on sign-in walls and security checks.
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { activityUrl, discoverProfile, saveActivityCsv, scanActivity } from './activity.mjs';
import { postCoverage, readWorkbook, requireFullYear } from './metrics.mjs';

const PAGE = 'https://www.linkedin.com/analytics/creator/content/?metricType=IMPRESSIONS&timeRange=past_365_days';
const share = join(homedir(), '.local', 'share');
const sibling = join(share, 'linkedin-recent-activity', 'profile'); // shared with get-linkedin-recent-activity
export const profileDir = process.env.LINKEDIN_WRAPPED_PROFILE || (existsSync(sibling) ? sibling : join(share, 'linkedin-wrapped', 'profile'));

export class Stop extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const log = message => console.error(message);

const ready = join(profileDir, '.linkedin-wrapped-ready'); // written after a successful run

// What this computer can do. Opens nothing.
export function browserCheck() {
  let chrome = true;
  try { chromePath(); } catch { chrome = false; }
  const desktop = process.platform !== 'linux' || Boolean(process.env.DISPLAY || process.env.WAYLAND_DISPLAY);
  return { chrome, desktop, usedBefore: existsSync(ready) };
}

function chromePath() {
  const paths = {
    darwin: ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'],
    win32: ['PROGRAMFILES', 'PROGRAMFILES(X86)', 'LOCALAPPDATA'].filter(k => process.env[k])
      .map(k => join(process.env[k], 'Google', 'Chrome', 'Application', 'chrome.exe')),
    linux: ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/opt/google/chrome/chrome'],
  }[process.platform] || [];
  const found = paths.find(existsSync);
  if (!found) throw new Stop('chrome-missing', 'Google Chrome was not found. Install it, then run again.');
  return found;
}

const open = () => chromium.launchPersistentContext(profileDir, {
  channel: 'chrome', headless: false, locale: 'en-US', viewport: { width: 1280, height: 900 }, acceptDownloads: true,
  ignoreDefaultArgs: ['--password-store=basic', '--use-mock-keychain'], // lets the saved sign-in decrypt
});

// Sign-in happens in ordinary Chrome with no automation attached. Closing the window continues the run.
async function signIn() {
  log('Sign in to LinkedIn in the Chrome window that just opened, then close that window. The rest is automatic.');
  const child = spawn(chromePath(), [`--user-data-dir=${profileDir}`, '--no-first-run', '--disable-background-mode', '--new-window', 'https://www.linkedin.com/login'], { stdio: 'ignore' });
  await new Promise((resolve, reject) => { child.once('exit', resolve); child.once('error', reject); });
}

const pathOf = page => { try { return new URL(page.url()).pathname; } catch { return ''; } };
function guard(page) {
  const path = pathOf(page);
  if (/^\/(checkpoint|challenge)/.test(path)) throw new Stop('verification-required', 'LinkedIn is asking for a security check. Complete it yourself in Chrome, then run again.');
  if (/^\/(login|uas|authwall|signup)/.test(path)) throw new Stop('sign-in-required', 'Not signed in to LinkedIn.');
}

async function exportWorkbook(page, dir) {
  const button = page.getByRole('button', { name: 'Export', exact: true }).or(page.getByRole('link', { name: 'Export', exact: true })).first();
  try { await button.waitFor({ timeout: 25000 }); } catch {
    guard(page);
    throw new Stop('layout-changed', 'The Export button was not found. The LinkedIn interface must be in English, or the page has changed.');
  }
  await page.getByText('Members reached', { exact: true }).first().waitFor({ timeout: 15000 }).catch(() => {});
  // The period comes from the URL, so confirm LinkedIn applied it before trusting any figure.
  try { await page.getByRole('button', { name: /^(past )?365 days$/i }).first().waitFor({ timeout: 10000 }); } catch {
    throw new Stop('wrong-period', 'LinkedIn is not showing the 365-day period, so nothing was read.');
  }
  await page.locator('a[href*="/analytics/post-summary/"]').first().waitFor({ timeout: 15000 }).catch(() => {}); // loads last
  const arriving = page.waitForEvent('download', { timeout: 60000 });
  arriving.catch(() => {});
  await button.click();
  // LinkedIn asks "Your analytics export is being prepared. Confirm to begin downloading."
  const confirm = page.locator('dialog[open], [role=dialog]').getByRole('button', { name: 'Confirm', exact: true });
  await Promise.race([confirm.waitFor({ timeout: 10000 }).then(() => confirm.click()), arriving]);
  const download = await arriving;
  const file = join(dir, 'analytics.xlsx');
  await download.saveAs(file);
  return file;
}

// Runs in the page. LinkedIn's class names are generated, so this relies on labels, links and image kinds.
export function readPage() {
  const text = document.body.innerText;
  const number = value => Number(value.replaceAll(',', ''));
  const after = label => { const m = text.match(new RegExp(`(?:^|\\n)${label}\\s*\\n+\\s*([\\d,]+)\\s*(?:\\n|$)`)); return m ? number(m[1]) : null; };
  const percent = label => { const m = text.match(new RegExp(`${label}\\s*\\n+\\s*(\\d+)%`)); return m ? Number(m[1]) : null; };
  let changePercent = null;
  const prior = [...document.querySelectorAll('p, span')].find(e => /^vs\. prior 365 days$/.test(e.textContent.trim()));
  const row = prior?.parentElement;
  const change = row?.innerText.match(/([\d,.]+)%/);
  const caret = row?.querySelector('svg[id*="caret"]')?.id || '';
  if (change && /caret-(up|down)/.test(caret)) changePercent = number(change[1]) * (caret.includes('down') ? -1 : 1);
  const src = image => image?.currentSrc || image?.src || null;
  const photo = [...document.querySelectorAll('img[alt]')].find(i => i.alt.trim() && /profile-displayphoto/.test(src(i) || ''));
  const profileLink = [...document.querySelectorAll('a[href*="/in/"]')].find(a => photo && a.innerText.trim().startsWith(photo.alt.trim()));
  const lines = (profileLink?.innerText || '').split('\n').map(s => s.trim()).filter(Boolean);
  const idOf = a => a.getAttribute('href').match(/activity:(\d+)/)?.[1];
  const topPosts = [];
  for (const link of document.querySelectorAll('a[href*="/analytics/post-summary/"]')) {
    const id = idOf(link);
    if (!id || topPosts.some(p => p.activityId === id)) continue;
    let card = link;
    while (card.parentElement && ![...card.parentElement.querySelectorAll('a[href*="/analytics/post-summary/"]')].some(a => idOf(a) !== id)) card = card.parentElement;
    const post = card.querySelector('a[href*="/feed/update/"]');
    const counts = link.innerText.match(/([\d,]+)\s+impressions?\D+([\d,]+)\s+engagements?/i);
    const body = card.innerText.split(/\nFeed post\n/)[1] || post?.innerText || '';
    topPosts.push({
      activityId: id, url: post?.href.split('?')[0] || `https://www.linkedin.com/feed/update/urn:li:activity:${id}/`,
      impressions: counts ? number(counts[1]) : null, engagements: counts ? number(counts[2]) : null,
      text: body.trim(), image: src([...card.querySelectorAll('img')].find(i => /feedshare|article-cover|videocover|document-cover/.test(src(i) || ''))),
    });
  }
  return {
    name: photo?.alt.trim() || lines[0] || null, headline: lines.find((l, i) => i > 0 && l !== photo?.alt.trim()) || null, photo: src(photo), changePercent,
    outOfNetworkPercent: percent('Out-of-network'), reactions: after('Reactions'), comments: after('Comments'), reposts: after('Reposts'),
    saves: after('Saves'), sends: after('Sends on LinkedIn'), linkVisits: after('Visits to links in all posts'), topPosts,
  };
}

// The full ranking. Each count is read with its own post's words, so they cannot be mismatched.
export function readRanking() {
  const idOf = a => a.getAttribute('href').match(/activity:(\d+)/)?.[1], links = [...document.querySelectorAll('a[href*="/analytics/post-summary/"]')], found = [];
  for (const link of links) {
    const id = idOf(link), count = link.innerText.match(/([\d,]+)\s*impressions/i);
    if (!id || !count || found.some(p => p.activityId === id)) continue;
    let card = link;
    while (card.parentElement && !links.some(a => idOf(a) !== id && card.parentElement.contains(a))) card = card.parentElement;
    const words = [...card.querySelectorAll('a[href*="/feed/update/"]')].map(a => a.innerText.trim()).find(t => t && !/^.{0,120} (re)?posted this\b/.test(t));
    found.push({ activityId: id, impressions: Number(count[1].replaceAll(',', '')), text: words || '' });
    if (found.length === 6) break;
  }
  return found;
}

// Nice-to-have pages: a problem here leaves a detail out instead of losing the export.
async function extra(page, url, settled, read) {
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
    guard(page);
    await settled(page).waitFor({ timeout: 15000 });
    await page.waitForTimeout(1500);
    return await page.evaluate(read);
  } catch (error) { if (error instanceof Stop) throw error; return null; }
}

const viaBrowser = context => async url => {
  const r = await context.request.get(url, { timeout: 15000 });
  return r.ok() && /^image\//.test(r.headers()['content-type'] || '') ? r.body() : null;
};
const viaFetch = async url => { // LinkedIn's image addresses are signed and need no sign-in
  const r = await fetch(url, { signal: AbortSignal.timeout(15000), redirect: 'error' });
  return r.ok && /^image\//.test(r.headers.get('content-type') || '') ? Buffer.from(await r.arrayBuffer()) : null;
};
async function saveImage(get, url, file) {
  if (!url || !/^https:\/\/[^/]+\.licdn\.com\//.test(url)) return null;
  try {
    const response = await get(url);
    if (!response) return null;
    await writeFile(file, response);
    return file;
  } catch { return null; }
}

// The analytics page only has thumbnails. Look for larger copies on the member's own profile and top post.
async function largestImage(page, url, kind) {
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
    guard(page);
    // Small copies often load first, so wait for a large one before settling for what is there.
    await page.waitForFunction(source => [...document.querySelectorAll('main img')].some(i => new RegExp(source).test(i.currentSrc || i.src) && i.naturalWidth > 200), kind, { timeout: 10000 }).catch(() => {});
    return await page.evaluate(source => {
      const match = new RegExp(source);
      const found = [...document.querySelectorAll('main img')].filter(i => match.test(i.currentSrc || i.src));
      found.sort((a, b) => b.naturalWidth - a.naturalWidth);
      return found[0] ? { url: found[0].currentSrc || found[0].src, width: found[0].naturalWidth } : null;
    }, kind);
  } catch (error) {
    if (error instanceof Stop) throw error;
    return null;
  }
}

// LinkedIn sends /in/me/ to the signed-in member's own profile. The home page is the fallback.
async function ownProfile(page) {
  await page.goto('https://www.linkedin.com/in/me/', { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
  await page.waitForURL(url => /^\/in\/(?!me\/?$)[^/]+\/?$/.test(url.pathname), { timeout: 10000 }).catch(() => {});
  const url = page.url();
  try { if (!/\/in\/me\/?$/.test(new URL(url).pathname)) return { status: 'found', url: activityUrl(url.split(/[?#]/)[0]) }; } catch { /* not a profile page */ }
  return discoverProfile(page);
}

// Reads the member's own posts for the calendar, streak, reposts and themes. Any problem leaves those out; the export is kept.
export async function scanPosts(context, book, file) {
  const page = await context.newPage();
  try {
    await page.route(/^https:\/\/[^/]+\.licdn\.com(?:.*\/playlist\/vid\/|\/.*mp4-|\/.*\.mp4(?:\?|$))/, route => route.abort()); // no video playback
    const checkpoint = status => /^\/(checkpoint|challenge)/.test(pathOf(page)) ? 'verification-required' : status;
    const own = await ownProfile(page);
    if (own.status !== 'found') return { status: checkpoint(own.status), used: false, reason: own.reason };
    // One day early: the scan and the export may use different time zones. Counting trims to the exact period.
    const since = new Date(Date.parse(book.daily[0].date) - 86400000).toISOString().slice(0, 10);
    const report = await scanActivity(page, own.url, { since, authoredOnly: true });
    const coverage = postCoverage(report.status, report.items.map(i => i.date), book);
    const summary = { status: checkpoint(report.status), posts: report.items.length, used: coverage.complete, ...(coverage.reason ? { reason: coverage.reason } : {}), ...(report.recovery ? { recovery: report.recovery } : {}) };
    if (coverage.complete) await saveActivityCsv(report.items, { output: file, date: new Date(report.capturedAt), report });
    return summary;
  } catch (error) {
    return { status: 'failed', used: false, reason: error.message.split('\n')[0] };
  } finally { await page.close().catch(() => {}); }
}

async function attempt(dir, { scan }) {
  const context = await open();
  try {
    const page = context.pages()[0] || await context.newPage();
    await page.goto(PAGE, { waitUntil: 'domcontentloaded', timeout: 45000 });
    guard(page);
    log('Signed in. Exporting your analytics…');
    const book = await readWorkbook(await exportWorkbook(page, dir));
    requireFullYear(book);
    const data = await page.evaluate(readPage);
    // LinkedIn's percentage here compares total followers, not new ones.
    data.followerGrowthPercent = (await extra(page, 'https://www.linkedin.com/analytics/creator/audience/?timeRange=past_365_days', p => p.getByText('vs. prior 365 days', { exact: true }).first(), readPage))?.changePercent ?? null;
    data.ranking = await extra(page, 'https://www.linkedin.com/analytics/creator/top-posts/?metricType=IMPRESSIONS&timeRange=past_365_days', p => p.getByRole('button', { name: /^past 365 days/i }).first(), readRanking) || [];
    const photoThumb = await saveImage(viaBrowser(context), data.photo, join(dir, 'photo.jpg'));
    const topThumb = await saveImage(viaBrowser(context), data.topPosts[0]?.image, join(dir, 'top-post.jpg'));
    if (data.topPosts[0]?.image) {
      const big = await largestImage(page, data.topPosts[0].url, 'feedshare|article-cover|videocover|document-cover');
      if (big?.width > 200) await saveImage(viaBrowser(context), big.url, join(dir, 'top-post.jpg'));
    }
    // The signed-in member's own profile; the name check avoids picking up anyone else's photo.
    if (data.name) {
      const big = await largestImage(page, 'https://www.linkedin.com/in/me/', 'profile-displayphoto');
      const own = (await page.title().catch(() => '')).includes(data.name);
      if (own && big?.width > 100) await saveImage(viaBrowser(context), big.url, join(dir, 'photo.jpg'));
    }
    data.photo = photoThumb && 'photo.jpg';
    data.topPosts.forEach((post, i) => { post.image = i === 0 && topThumb ? 'top-post.jpg' : null; });
    await writeFile(ready, '');
    data.capturedAt = new Date().toISOString();
    await writeFile(join(dir, 'page.json'), JSON.stringify(data, null, 2));
    if (!scan) return null;
    log('Analytics saved. Reading your posts of the year; this can take up to ten minutes…');
    return await scanPosts(context, book, join(dir, 'posts.csv'));
  } finally { await context.close(); }
}

// Reads the posts again and keeps the last analytics download.
export async function rescan(dir) {
  const book = await readWorkbook(join(dir, 'analytics.xlsx')), context = await open();
  try { return await scanPosts(context, book, join(dir, 'posts.csv')); } finally { await context.close(); }
}

// Turns the file saved by the in-page scripts into the same page.json and posts.csv as an automatic run.
export async function fromBrowser(dir, saved) {
  const book = await readWorkbook(join(dir, 'analytics.xlsx'));
  const data = { ...(saved.page || {}), topPosts: saved.page?.topPosts || [], followerGrowthPercent: saved.audience?.changePercent ?? null, ranking: saved.ranking || [] };
  const own = data.name && saved.profile?.title?.includes(data.name);
  data.photo = (own && await saveImage(viaFetch, saved.profile.photo, join(dir, 'photo.jpg')) || await saveImage(viaFetch, data.photo, join(dir, 'photo.jpg'))) ? 'photo.jpg' : null;
  const image = await saveImage(viaFetch, saved.topImage, join(dir, 'top-post.jpg')) || await saveImage(viaFetch, data.topPosts[0]?.image, join(dir, 'top-post.jpg'));
  data.topPosts.forEach((post, i) => { post.image = i === 0 && image ? 'top-post.jpg' : null; });
  data.capturedAt = saved.capturedAt;
  await writeFile(join(dir, 'page.json'), JSON.stringify(data, null, 2));
  const { status = 'missing', items = [] } = saved.scan || {};
  const dates = items.map(i => new Date(Number(BigInt(i.activityId) >> 22n)).toISOString().slice(0, 10));
  const coverage = postCoverage(status, dates, book);
  if (coverage.complete) await saveActivityCsv(items, { output: join(dir, 'posts.csv'), date: new Date(saved.capturedAt), report: { status } });
  return { status, posts: items.length, used: coverage.complete, ...(coverage.reason ? { reason: coverage.reason } : {}) };
}

export async function collect(dir, options = { scan: true }) {
  await mkdir(profileDir, { recursive: true, mode: 0o700 });
  await mkdir(dir, { recursive: true });
  try { return await attempt(dir, options); } catch (error) {
    if (error.status !== 'sign-in-required') throw error;
    await signIn();
    return attempt(dir, options);
  }
}
