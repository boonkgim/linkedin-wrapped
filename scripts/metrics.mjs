// Turns the export, page data and optional LinkedIn archive into wrapped.json. Every figure on a slide comes from here.
import { readFile, readdir, stat } from 'node:fs/promises';
import { existsSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import * as xlsx from 'read-excel-file/node';
import { unzipSync, strFromU8 } from 'fflate';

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
const records = (text, firstColumn) => {
  const rows = parseCsv(text.replace(/^\uFEFF/, '')), at = rows.findIndex(r => r[0] === firstColumn);
  return at < 0 ? [] : rows.slice(at + 1).filter(r => r.length > 1).map(r => Object.fromEntries(rows[at].map((k, i) => [k, r[i] ?? ''])));
};

// The only archive files ever opened. Messages, searches, logins, contact details and invitations stay untouched.
const ARCHIVE_FILES = ['Shares.csv', 'Comments.csv', 'Reactions.csv', 'Connections.csv', 'Inferred Credibility Scores.csv'];

export async function findArchive(folder = join(homedir(), 'Downloads')) {
  if (!existsSync(folder)) return null;
  const names = (await readdir(folder)).filter(n => /^Complete_LinkedInDataExport_/i.test(n));
  const all = await Promise.all(names.map(async n => ({ path: join(folder, n), info: await stat(join(folder, n)) })));
  const found = all.filter(f => f.info.isDirectory() || /\.zip$/i.test(f.path)); // Safari unzips downloads into a folder
  return found.sort((a, b) => b.info.mtimeMs - a.info.mtimeMs)[0]?.path || null;
}

// For people who export by hand: LinkedIn names the file AggregateAnalytics_<name>_<start>_<end>.xlsx.
export async function findWorkbook(folder = join(homedir(), 'Downloads')) {
  if (!existsSync(folder)) return null;
  const names = (await readdir(folder)).filter(n => /^AggregateAnalytics_.*\.xlsx$/i.test(n));
  const found = await Promise.all(names.map(async n => ({ path: join(folder, n), info: await stat(join(folder, n)) })));
  return found.sort((a, b) => b.info.mtimeMs - a.info.mtimeMs)[0]?.path || null;
}
// The export's own end date says how current it is; a copied or re-saved file keeps it.
export const workbookAge = (path, now = Date.now()) => {
  const end = path?.match(/_(\d{4}-\d\d-\d\d)(?: ?\(\d+\))?\.xlsx$/)?.[1];
  return end ? Math.max(0, Math.floor((now - Date.parse(end)) / day)) : null;
};
// Archive names end in month-day-year, e.g. Complete_LinkedInDataExport_11-30-2026.zip
export const archiveAge = (path, now = Date.now()) => {
  const m = path?.match(/DataExport_(\d\d)-(\d\d)-(\d{4})/);
  return m ? Math.max(0, Math.floor((now - Date.UTC(m[3], m[1] - 1, m[2])) / day)) : null;
};
export function chooseRoute({ exportAgeDays, chrome, desktop, usedBefore }) {
  if (!chrome) return 'install-chrome'; // Chrome also draws the images
  if (exportAgeDays !== null && exportAgeDays <= 3) return 'use-export';
  if (!desktop) return 'manual';
  return usedBefore ? 'script' : 'offer-script';
}
export const nameFromWorkbook = path => path.match(/AggregateAnalytics_(.+?)_\d{4}-\d\d-\d\d_/)?.[1] || null;

export async function readArchive(path, start, end) {
  const files = {};
  if (statSync(path).isDirectory()) {
    for (const name of ARCHIVE_FILES) if (existsSync(join(path, name))) files[name] = await readFile(join(path, name), 'utf8');
  } else {
    const zip = unzipSync(new Uint8Array(await readFile(path)), { filter: f => ARCHIVE_FILES.includes(f.name) });
    for (const [name, bytes] of Object.entries(zip)) files[name] = strFromU8(bytes);
  }
  if (!files['Shares.csv']) return null;
  // Archive times are UTC; show them in the member's own time zone.
  const local = value => { const m = String(value).match(/^(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d)/); if (!m) return null; const d = new Date(`${m[1]}T${m[2]}Z`); return new Date(d - d.getTimezoneOffset() * 60000); };
  const dated = name => records(files[name] || '', 'Date').map(r => ({ ...r, at: local(r.Date) })).filter(r => r.at);
  const within = r => { const d = iso(r.at); return d >= start && d <= end; };
  const all = ['Shares.csv', 'Comments.csv', 'Reactions.csv'].flatMap(dated);
  const through = all.length ? iso(new Date(all.reduce((max, r) => Math.max(max, +r.at), 0))) : null;
  if (!through || through < start) return null; // archive predates the period
  const posts = dated('Shares.csv').filter(within);
  const clean = s => s.replace(/"\n"/g, '\n').replaceAll('""', '"'); // each line is quoted separately
  const connections = files['Connections.csv'] ? records(files['Connections.csv'], 'First Name').map(r => new Date(`${r['Connected On']} UTC`)).filter(d => !isNaN(d)).map(iso).filter(d => d >= start && d <= end).length : null;
  const topics = records(files['Inferred Credibility Scores.csv'] || '', 'ScoreType').filter(r => r.Category === 'Topic normalized score' && r.Topic)
    .map(r => ({ name: r.Topic, score: Math.max(...Object.entries(r).filter(([k, v]) => k >= start && k <= end && /^\d{4}-/.test(k) && v && !isNaN(v)).map(([, v]) => Number(v))) }))
    .filter(t => isFinite(t.score)).sort((a, b) => b.score - a.score).slice(0, 5);
  return {
    through: through && through < end ? through : end, posts: posts.length, postDates: posts.map(p => iso(p.at)), postTexts: posts.map(p => clean(p.ShareCommentary)),
    textById: Object.fromEntries(posts.map(p => [decodeURIComponent(p.ShareLink).match(/\d{15,}/)?.[0], clean(p.ShareCommentary)])),
    commentsWritten: files['Comments.csv'] ? dated('Comments.csv').filter(within).length : null, reactionsGiven: files['Reactions.csv'] ? dated('Reactions.csv').filter(within).length : null,
    newConnections: connections, topics,
  };
}

// LinkedIn's yearly repost total can be far below the sum of its own per-post counts (seen: 50 against 714),
// so reposts are only shown when they can be added up from a per-post CSV.
export function countReposts(csv, start, end) {
  const rows = parseCsv(csv.replace(/^\uFEFF/, '')), at = name => rows[0].indexOf(name);
  const id = Math.max(at('activityId'), at('activity_id')), count = at('reposts'), kind = at('type'), text = Math.max(at('content'), at('opening')), captured = Math.max(at('capturedAt'), at('captured_at'));
  if (id < 0 || count < 0) throw new Error('The posts CSV needs activityId and reposts columns.');
  const seen = new Set(), dates = [], texts = []; let total = 0, through = '';
  for (const r of rows.slice(1)) {
    if (!/^\d{15,}$/.test(r[id] || '') || seen.has(r[id]) || r[kind] === 'repost') continue;
    seen.add(r[id]);
    const at = Number(BigInt(r[id]) >> 22n); // LinkedIn IDs carry the creation time
    const date = iso(new Date(at - new Date(at).getTimezoneOffset() * 60000));
    if (date < start || date > end) continue;
    if (!/^[\d,]*$/.test(r[count])) throw new Error(`Unreadable repost count "${r[count]}" in the posts CSV.`);
    total += num(r[count]); dates.push(date); texts.push(r[text] || '');
    if ((r[captured] || '').slice(0, 10) > through) through = r[captured].slice(0, 10);
  }
  return { total, through: through && through < end ? through : null, dates, texts };
}

export function build(book, page = {}, archive = null, posts = null) {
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
    share: (best?.value ?? seen.impressions) / book.impressions, text: seen?.text || (best && archive?.textById?.[ids(best.url)[0]]) || '', image: seen?.image || null } : null;
  // Archive dates are when a post was written or scheduled. Feed activity IDs carry when it went live, so they win.
  let rhythm = null;
  const live = Boolean(posts?.dates?.length), postDates = live ? posts.dates : archive?.postDates || [];
  if (postDates.length) {
    const days = [...new Set(postDates)].sort();
    let run = 1, streak = 1;
    for (let i = 1; i < days.length; i++) { run = new Date(days[i]) - new Date(days[i - 1]) === day ? run + 1 : 1; streak = Math.max(streak, run); }
    const weekdays = Array(7).fill(0);
    postDates.forEach(d => weekdays[new Date(d).getUTCDay()]++);
    rhythm = { basis: live ? 'published' : 'written', through: (live ? posts.through : archive.through) || end, posts: postDates.length, activeDays: days.length, streak, weekdays, favourite: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][weekdays.indexOf(Math.max(...weekdays))], dates: postDates };
  }
  const { reactions = null, comments = null, saves = null, sends = null } = page;
  const data = {
    name: page.name || null, headline: page.headline || null, photo: page.photo || null, period: { start, end },
    impressions: book.impressions, changePercent: page.changePercent ?? null, membersReached: book.membersReached, outOfNetworkPercent: page.outOfNetworkPercent ?? null,
    engagements: book.engagements, received: { reactions, comments, reposts: posts?.total ?? null, saves, sends }, repostsThrough: posts?.through || null,
    followers: { gained: book.gained.reduce((s, d) => s + d.count, 0), total: book.totalFollowers },
    monthly, partMonths: monthly.length > 12, daily: book.daily.map(d => d.impressions), bestDay, top, rhythm,
    given: archive ? { comments: archive.commentsWritten, reactions: archive.reactionsGiven, connections: archive.newConnections } : null,
    topics: archive?.topics || [], archiveThrough: archive?.through || null,
  };
  data.type = creatorType(data);
  return data;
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
