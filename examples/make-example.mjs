// Rebuilds examples/summary.png and slides.png from invented data. No real member is shown.
import { mkdtemp, writeFile, copyFile, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { build } from '../scripts/metrics.mjs';
import { render } from '../scripts/render.mjs';

let seed = 7; const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
const at = i => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10);
const daily = Array.from({ length: 365 }, (_, i) => ({ date: at(i), impressions: Math.round(320 + random() * 500 + 250 * Math.sin(i / 40) + ({ 71: 16400, 72: 9100, 160: 7300, 255: 12800, 256: 6400, 301: 5200 }[i] || 0)), engagements: 5 }));
const postDates = daily.filter(() => random() < 0.3).flatMap(d => random() < 0.15 ? [d.date, d.date] : [d.date]);
const sum = daily.reduce((s, d) => s + d.impressions, 0);
const data = build({ daily, gained: [{ date: at(3), count: 1306 }], impressions: sum, membersReached: 91240, engagements: 1825, totalFollowers: 3180, topByImpressions: [{ url: 'https://www.linkedin.com/posts/example-1000000000000000001', date: at(71), value: 31870 }], topByEngagements: [], demographics: [['Seniority', 'Manager', '31%'], ['Location', 'Copenhagen', '24%'], ['Industry', 'Design Services', '17%'], ['Job title', 'Project Manager', '12%'], ['Company', 'Northwind', '< 1%'], ['Company', 'Contoso', '< 1%'], ['Company', 'Fabrikam', '< 1%']].map(([kind, value, share]) => ({ kind, value, share })) },
  { name: 'Maya Example', changePercent: 64, reactions: 4120, comments: 936, saves: 702, sends: 58, outOfNetworkPercent: 62, followerGrowthPercent: 68, ranking: [[1, 31870, ''], [2, 18240, 'The best question to ask in a project kick-off.'], [3, 11960, 'We cancelled every Friday meeting for a month.'], [4, 9310, 'Your status update is too long. Mine was too.'], [5, 7480, 'What remote teams get wrong about trust.']].map(([activityId, impressions, text]) => ({ activityId, impressions, text })), topPosts: [{ activityId: 1, url: 'x/1000000000000000001', impressions: 31870, text: 'I stopped writing meeting notes. Here is what my team does instead.' }] },
  { total: 318, through: null, dates: postDates });
const dir = await mkdtemp(join(tmpdir(), 'linkedin-wrapped-')), here = dirname(fileURLToPath(import.meta.url));
try {
  await writeFile(join(dir, 'wrapped.json'), JSON.stringify(data));
  await writeFile(join(dir, 'story.json'), JSON.stringify({ topics: ['Running calmer projects', 'Remote team habits', 'Meetings worth having', 'Leading without a title', 'Tools that saved time'] }));
  const result = await render(dir);
  await copyFile(result.summary, join(here, 'summary.png'));
  const browser = await chromium.launch({ channel: 'chrome' });
  const page = await browser.newPage({ viewport: { width: 1640, height: 1040 } });
  const names = (await readdir(join(dir, 'slides'))).sort().slice(0, 8);
  await writeFile(join(dir, 'sheet.html'), `<style>body{margin:0;background:#fff;display:grid;grid-template-columns:repeat(4,1fr);gap:20px;padding:20px}img{width:100%;display:block}</style>${names.map(n => `<img src="slides/${n}">`).join('')}`);
  await page.goto('file://' + join(dir, 'sheet.html'), { waitUntil: 'load' });
  await page.screenshot({ path: join(here, 'slides.png'), fullPage: true });
  await browser.close();
} finally { await rm(dir, { recursive: true }); }
