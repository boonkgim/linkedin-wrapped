// Turns the export, page data and optional post scan into wrapped.json. Every figure on a slide comes from here.
import { readdir, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import * as xlsx from 'read-excel-file/node';

const readSheet = xlsx.default;
const num = value => Number(String(value ?? '').replaceAll(',', '')) || 0;
const day = 86400000;
const iso = date => date.toISOString().slice(0, 10);

function dateParser(samples) {
  const parts = samples.map(s => String(s).split('/').map(Number));
  const build = ([a, b, y], dayFirst) => new Date(Date.UTC(y, (dayFirst ? b : a) - 1, dayFirst ? a : b));
  const consecutive = dayFirst => parts.every((p, i) => !i || build(p, dayFirst) - build(parts[i - 1], dayFirst) === day);
  const dayFirst = !consecutive(false) && consecutive(true); // the export follows the account's locale
  return value => iso(build(String(value).split('/').map(Number), dayFirst));
}

export async function readWorkbook(file) {
  const sheet = async name => { try { return await readSheet(file, { sheet: name }); } catch { return []; } };
  const [discovery, engagement, top, followers, demographics] = [await sheet('DISCOVERY'), await sheet('ENGAGEMENT'), await sheet('TOP POSTS'), await sheet('FOLLOWERS'), await sheet('DEMOGRAPHICS')];
  const rows = engagement.filter(r => /^\d+\/\d+\/\d{4}$/.test(r[0]));
  if (!rows.length) throw new Error('This is not a LinkedIn content analytics export (no daily ENGAGEMENT rows).');
  const parse = dateParser(rows.map(r => r[0]));
  const daily = rows.map(r => ({ date: parse(r[0]), impressions: num(r[1]), engagements: num(r[2]) }));
  const gained = followers.filter(r => /^\d+\/\d+\/\d{4}$/.test(r[0])).map(r => ({ date: parse(r[0]), count: num(r[1]) }));
  const list = offset => top.filter(r => /^https:/.test(r[offset] || '')).map(r => ({ url: r[offset], date: parse(r[offset + 1]), value: num(r[offset + 2]) }));
  const find = label => discovery.find(r => r[0] === label)?.[1];
  const totalRow = followers.find(r => /^Total followers/.test(r[0] || ''));
  return {
    daily, gained, impressions: num(find('Impressions')) || daily.reduce((s, d) => s + d.impressions, 0), membersReached: num(find('Members reached')) || null,
    engagements: daily.reduce((s, d) => s + d.engagements, 0), totalFollowers: totalRow ? num(totalRow[1]) : null,
    topByEngagements: list(0), topByImpressions: list(4),
    demographics: demographics.slice(1).map(r => ({ kind: r[0], value: r[1], share: r[2] })),
  };
}

export function requireFullYear(book) {
  const days = book.daily.length;
  if (days < 360) throw new Error(`This export covers ${days} days, not a year. In LinkedIn choose 365 days, export again and rerun.`);
}

export function parseCsv(text) {
  const rows = []; let row = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    // LinkedIn escapes quotes two ways: "" in most files, \" in Comments.csv.
    if (quoted) { if (c === '\\' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += c; }
    else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell.replace(/\r$/, '')); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}
// For people who export by hand: LinkedIn names the file AggregateAnalytics_<name>_<start>_<end>.xlsx.
export async function findWorkbook(folder = join(homedir(), 'Downloads'), pattern = /^AggregateAnalytics_.*\.xlsx$/i) {
  if (!existsSync(folder)) return null;
  const names = (await readdir(folder)).filter(n => pattern.test(n));
  const found = await Promise.all(names.map(async n => ({ path: join(folder, n), info: await stat(join(folder, n)) })));
  return found.sort((a, b) => b.info.mtimeMs - a.info.mtimeMs)[0]?.path || null;
}
// Waits for an export that arrives after `since` and has finished downloading (two equal, non-empty sizes).
export async function waitForWorkbook(since, { folder, timeout = 20 * 60000, every = 1500, pattern } = {}) {
  let last = null;
  for (const end = Date.now() + timeout; Date.now() < end; await new Promise(r => setTimeout(r, every))) {
    const path = await findWorkbook(folder, pattern), info = path && await stat(path).catch(() => null);
    const now = info && info.mtimeMs >= since - 2000 && info.size ? `${path}:${info.size}` : null;
    if (now && now === last) return path;
    last = now;
  }
  return null;
}
// The export's own end date says how current it is; a copied or re-saved file keeps it.
export const workbookAge = (path, now = Date.now()) => {
  const end = path?.match(/_(\d{4}-\d\d-\d\d)(?: ?\(\d+\))?\.xlsx$/)?.[1];
  return end ? Math.max(0, Math.floor((now - Date.parse(end)) / day)) : null;
};
export function chooseRoute({ exportAgeDays, chrome, desktop, usedBefore }) {
  if (!chrome) return 'install-chrome'; // Chrome also draws the images
  if (desktop) return usedBefore ? 'automatic' : 'automatic-after-sign-in'; // gives more than an export alone
  return exportAgeDays !== null && exportAgeDays <= 3 ? 'use-export' : 'manual';
}

// A scan that stopped early would put too low a post count on a slide, so it must reach back to the start of the period.
// A feed that simply stops loading looks the same as a short history; the export's own top posts tell them apart.
export function postCoverage(status, dates, book) {
  if (status === 'reached-start') return { complete: true };
  if (status !== 'no-more-loaded') return { complete: false, reason: `the scan stopped early (${status})` };
  const oldest = [...dates].sort()[0], start = book.daily[0].date;
  const missed = [...book.topByImpressions, ...book.topByEngagements].filter(p => p.date >= start && (!oldest || Date.parse(p.date) < Date.parse(oldest) - day));
  return missed.length ? { complete: false, reason: `the feed stopped loading at ${oldest || 'the first post'}, but the export has earlier posts` } : { complete: true };
}
export const nameFromWorkbook = path => path.match(/AggregateAnalytics_(.+?)_\d{4}-\d\d-\d\d_/)?.[1] || null;

// LinkedIn's yearly repost total can be far below the sum of its own per-post counts (seen: 50 against 714),
// so reposts are only shown when they can be added up from a per-post CSV.
export function countReposts(csv, start, end) {
  const rows = parseCsv(csv.replace(/^\uFEFF/, '')), at = name => rows[0].indexOf(name);
  const id = Math.max(at('activityId'), at('activity_id')), count = at('reposts'), kind = at('type'), text = Math.max(at('content'), at('opening')), captured = Math.max(at('capturedAt'), at('captured_at'));
  if (id < 0 || count < 0) throw new Error('The posts CSV needs activityId and reposts columns.');
  const seen = new Set(), dates = [], texts = []; let total = 0, counted = 0, through = '';
  for (const r of rows.slice(1)) {
    if (!/^\d{15,}$/.test(r[id] || '') || seen.has(r[id]) || r[kind] === 'repost') continue;
    seen.add(r[id]);
    const at = Number(BigInt(r[id]) >> 22n); // LinkedIn IDs carry the creation time
    const date = iso(new Date(at - new Date(at).getTimezoneOffset() * 60000));
    if (date < start || date > end) continue;
    if (!/^[\d,]*$/.test(r[count])) throw new Error(`Unreadable repost count "${r[count]}" in the posts CSV.`);
    total += num(r[count]); if (r[count]) counted++; dates.push(date); texts.push(r[text] || '');
    if ((r[captured] || '').slice(0, 10) > through) through = r[captured].slice(0, 10);
  }
  // No readable count at all means unknown, not zero.
  return { total: counted ? total : null, through: through && through < end ? through : null, dates, texts };
}

export function build(book, page = {}, posts = null) {
  const start = book.daily[0].date, end = book.daily.at(-1).date;
  const months = {};
  for (const d of book.daily) (months[d.date.slice(0, 7)] ||= { impressions: 0, days: 0 }).impressions += d.impressions, months[d.date.slice(0, 7)].days++;
  let monthly = Object.entries(months).map(([month, m]) => ({ month, ...m }));
  // A few days at either end would read as a bad month. Longer part months stay and are labelled.
  if (monthly.length > 12 && monthly[0].days < 7) monthly = monthly.slice(1);
  if (monthly.length > 12 && monthly.at(-1).days < 7) monthly = monthly.slice(0, -1);
  const bestDay = book.daily.reduce((a, b) => b.impressions > a.impressions ? b : a);
  const best = book.topByImpressions[0];
  // Match by post ID: impressions keep moving between reading the page and exporting, so counts can differ.
  const ids = url => url?.match(/\d{15,}/g) || [];
  const seen = best ? page.topPosts?.find(p => ids(p.url).some(id => ids(best.url).includes(id))) : page.topPosts?.[0];
  const top = best || seen ? { url: best?.url || seen.url, date: best?.date || null, impressions: best?.value ?? seen.impressions,
    share: (best?.value ?? seen.impressions) / book.impressions, text: seen?.text || '', image: seen?.image || null } : null;
  // The next four, only when the ranking's first post is the one shown as biggest.
  const listed = seen?.activityId && page.ranking?.[0]?.activityId === seen.activityId ? page.ranking.slice(1, 5) : [];
  const runnersUp = listed.length === 4 ? listed.map(({ impressions, text }) => ({ impressions, text })) : [];
  // Activity IDs in the post scan carry when each post went live.
  let rhythm = null;
  const postDates = posts?.dates || [];
  if (postDates.length) {
    const days = [...new Set(postDates)].sort();
    let run = 1, streak = 1;
    for (let i = 1; i < days.length; i++) { run = new Date(days[i]) - new Date(days[i - 1]) === day ? run + 1 : 1; streak = Math.max(streak, run); }
    const weekdays = Array(7).fill(0);
    postDates.forEach(d => weekdays[new Date(d).getUTCDay()]++);
    rhythm = { through: posts.through || end, posts: postDates.length, activeDays: days.length, streak, weekdays, favourite: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][weekdays.indexOf(Math.max(...weekdays))], dates: postDates };
  }
  const { reactions = null, comments = null, saves = null, sends = null } = page;
  const data = {
    name: page.name || null, headline: page.headline || null, photo: page.photo || null, period: { start, end },
    impressions: book.impressions, changePercent: page.changePercent ?? null, membersReached: book.membersReached, outOfNetworkPercent: page.outOfNetworkPercent ?? null,
    engagements: book.engagements, received: { reactions, comments, reposts: posts?.total ?? null, saves, sends }, repostsThrough: posts?.through || null,
    followers: { gained: book.gained.reduce((s, d) => s + d.count, 0), total: book.totalFollowers, growthPercent: page.followerGrowthPercent ?? null }, audience: audience(book.demographics), runnersUp,
    nextByDate: book.topByImpressions.slice(1, 5).map(p => ({ date: p.date, impressions: p.value })),
    monthly, partMonths: monthly.length > 12, daily: book.daily.map(d => d.impressions), bestDay, top, rhythm,
  };
  data.type = creatorType(data);
  return data;
}

// The largest follower group in each category. LinkedIn gives shares such as 28% or "< 1%"; the small ones are left out.
export function audience(rows = []) {
  const share = value => typeof value === 'number' ? Math.round(value * (value <= 1 ? 100 : 1)) : /^\d+%$/.test(value || '') ? parseInt(value, 10) : 0;
  const groups = ['Seniority', 'Location', 'Industry', 'Job title'].map(kind => ({ kind, ...rows.filter(r => r.kind === kind).map(r => ({ value: r.value, percent: share(r.share) })).sort((a, b) => b.percent - a.percent)[0] })).filter(g => g.percent);
  return groups.length < 3 ? null : { groups: groups.sort((a, b) => b.percent - a.percent), companies: rows.filter(r => r.kind === 'Company').slice(0, 3).map(r => r.value) };
}

// Default creator type. The agent may replace the wording through story.json, never the numbers.
export function creatorType(d) {
  const { reactions, comments, saves } = d.received, f = n => n.toLocaleString('en-US');
  if (d.top?.share > 0.35) return { title: 'The Lightning Rod', line: `One post brought in ${Math.round(d.top.share * 100)}% of the year's impressions.` };
  if (reactions && comments / reactions > 0.25) return { title: 'The Conversation Starter', line: `${f(comments)} comments against ${f(reactions)} reactions. My posts start conversations.` };
  if (reactions && saves / reactions > 0.15) return { title: 'The Reference Shelf', line: `${f(saves)} saves. People kept these for later.` };
  if (d.rhythm?.posts >= 150) return { title: 'The Metronome', line: `${f(d.rhythm.posts)} posts in a year.` };
  return { title: 'The Steady Builder', line: `${f(d.impressions)} impressions, one post at a time.` };
}
