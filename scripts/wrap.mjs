#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { spawn } from 'node:child_process';
import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { browserCheck, collect, Stop } from './collect.mjs';
import { archiveAge, build, chooseRoute, countReposts, findArchive, findWorkbook, nameFromWorkbook, readArchive, readWorkbook, requireFullYear, workbookAge } from './metrics.mjs';
import { render } from './render.mjs';

const { values: o } = parseArgs({ options: { out: { type: 'string' }, xlsx: { type: 'string' }, 'no-browser': { type: 'boolean' }, open: { type: 'string' }, check: { type: 'boolean' }, photo: { type: 'string' }, archive: { type: 'string' }, posts: { type: 'string' }, 'no-archive': { type: 'boolean' }, 'render-only': { type: 'boolean' }, reuse: { type: 'boolean' }, help: { type: 'boolean' } } });
if (o.help) {
  console.log(`node wrap.mjs [options]
  (none)            sign in if needed, download analytics, calculate, render
  --out DIR         output folder (default ./linkedin-wrapped-output)
  --check           report which route suits this computer; opens nothing
  --open PAGE       open a LinkedIn page in your usual browser, then stop: analytics or archive
  --no-browser      never open LinkedIn; use the newest AggregateAnalytics_*.xlsx in Downloads
  --xlsx FILE       the same, with a file you name
  --photo FILE      profile photo for the no-browser route
  --archive PATH    LinkedIn data archive (.zip or folder); default: newest Complete_LinkedInDataExport_*.zip in Downloads
  --posts CSV       per-post counts (activityId, reposts), e.g. from get-linkedin-recent-activity; adds reposts, and the posting calendar without an archive
  --no-archive      ignore any archive
  --reuse           recalculate from the last download
  --render-only     redraw after editing story.json`);
  process.exit(0);
}
if (o.check) {
  const file = await findWorkbook(), archive = await findArchive(), age = archiveAge(archive);
  const facts = { export: file, exportAgeDays: workbookAge(file), archive, archiveAgeDays: age, ...browserCheck() };
  console.log(JSON.stringify({ route: chooseRoute(facts), requestArchive: age === null || age > 7, ...facts }, null, 2));
  process.exit(0);
}
// Hands the address to the operating system, exactly like clicking a link. Nothing is automated.
if (o.open) {
  const url = { analytics: 'https://www.linkedin.com/analytics/creator/content/?metricType=IMPRESSIONS&timeRange=past_365_days', archive: 'https://www.linkedin.com/mypreferences/d/download-my-data' }[o.open];
  if (!url) { console.error('Use --open analytics or --open archive.'); process.exit(1); }
  const [command, ...args] = { darwin: ['open', url], win32: ['rundll32', 'url.dll,FileProtocolHandler', url] }[process.platform] || ['xdg-open', url];
  const child = spawn(command, args, { detached: true, stdio: 'ignore' });
  child.once('error', () => { console.log(JSON.stringify({ status: 'open-failed', url })); process.exit(1); });
  child.once('spawn', () => { child.unref(); console.log(JSON.stringify({ status: 'opened', url })); process.exit(0); });
  await new Promise(() => {});
}
const dir = resolve(process.env.INIT_CWD || '.', o.out || 'linkedin-wrapped-output');
try {
  if (!o['render-only']) {
    const source = join(dir, 'source');
    await mkdir(source, { recursive: true, mode: 0o700 });
    const given = o.xlsx ? resolve(process.env.INIT_CWD || '.', o.xlsx) : o['no-browser'] && !o.reuse ? await findWorkbook() : null;
    if (o['no-browser'] && !given && !o.reuse) throw new Stop('export-missing', 'No AggregateAnalytics_*.xlsx in Downloads. On LinkedIn open Analytics, Post impressions, choose 365 days, Export, Confirm.');
    if (given) {
      await copyFile(given, join(source, 'analytics.xlsx'));
      if (o.photo) await copyFile(resolve(process.env.INIT_CWD || '.', o.photo), join(source, 'photo.jpg'));
      await writeFile(join(source, 'page.json'), JSON.stringify({ name: nameFromWorkbook(given), photo: o.photo ? 'photo.jpg' : null }));
      console.error(`Analytics export used: ${given}`);
    }
    else if (!o.reuse) await collect(source);
    const page = existsSync(join(source, 'page.json')) ? JSON.parse(await readFile(join(source, 'page.json'), 'utf8')) : {};
    const book = await readWorkbook(join(source, 'analytics.xlsx'));
    requireFullYear(book);
    console.error(`Period: ${book.daily[0].date} to ${book.daily.at(-1).date}`);
    const path = o['no-archive'] ? null : o.archive ? resolve(process.env.INIT_CWD || '.', o.archive) : await findArchive();
    const archive = path ? await readArchive(path, book.daily[0].date, book.daily.at(-1).date) : null;
    const saved = join(source, 'posts.csv');
    if (o.posts) await copyFile(resolve(process.env.INIT_CWD || '.', o.posts), saved);
    else if (!o.reuse) await rm(saved, { force: true });
    const posts = existsSync(saved) ? countReposts(await readFile(saved, 'utf8'), book.daily[0].date, book.daily.at(-1).date) : null;
    const data = build(book, page, archive, posts);
    for (const [holder, key] of [[data, 'photo'], [data.top || {}, 'image']]) if (holder[key]) holder[key] = join('source', holder[key]);
    await writeFile(join(dir, 'wrapped.json'), JSON.stringify(data, null, 2));
    const texts = archive?.postTexts || posts?.texts;
    if (texts) await writeFile(join(source, 'post-texts.json'), JSON.stringify(texts, null, 2));
    console.error(path ? `Archive used: ${path}` : `No LinkedIn data archive used. ${posts ? 'The posting calendar comes from the posts CSV.' : 'The posting calendar, giving and topic slides are skipped.'}`);
  }
  console.log(JSON.stringify({ status: 'done', folder: dir, ...await render(dir) }, null, 2));
} catch (error) {
  console.log(JSON.stringify({ status: error instanceof Stop ? error.status : 'failed', message: error.message.split('\n')[0], ...(!o.xlsx && !o['no-browser'] && !o.reuse && !o['render-only'] && error.status !== 'verification-required' && error.status !== 'chrome-missing' ? { next: 'Use the manual route: --open analytics, then --no-browser.' } : {}) }, null, 2));
  process.exitCode = error.status === 'sign-in-required' ? 2 : 1;
}
