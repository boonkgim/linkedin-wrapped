// wrapped.json (+ optional story.json wording) -> 1080x1350 PNG slides, one summary card, one PDF carousel.
import { chromium } from 'playwright';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const FONT = join(root, 'node_modules/@fontsource-variable/bricolage-grotesque/files/bricolage-grotesque-latin-standard-normal.woff2');
const C = { ink: '#17130F', paper: '#FFF3DF', tomato: '#FF5533', cobalt: '#2A3BEB', gold: '#FFBE1F', mint: '#19C28A', pink: '#FFA3CF' };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const full = n => n.toLocaleString('en-US');
const short = n => n >= 1e6 ? `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)}M` : n >= 1e5 ? `${Math.round(n / 1e3)}K` : n >= 1e4 ? `${(n / 1e3).toFixed(1).replace(/\.0$/, '')}K` : full(n);
const date = (s, o = { day: 'numeric', month: 'short', year: 'numeric' }) => new Date(s).toLocaleDateString('en-GB', { ...o, timeZone: 'UTC' });
const clip = (s, n) => s.length <= n ? s : s.slice(0, n).replace(/\s+\S*$/, '') + '…';
const fit = (text, max, width, ratio = 0.56) => Math.min(max, Math.floor(width / (String(text).length * ratio)));

// The signature mark: one ray per day of the year, its length set by that day's impressions.
function yearRing(d, { size, inner, reach, colour, photo }) {
  const c = size / 2, top = Math.max(...d.daily, 1);
  const rays = d.daily.map((v, i) => {
    const a = i / d.daily.length * 2 * Math.PI - Math.PI / 2, r = inner + 8 + Math.sqrt(v / top) * reach;
    const p = q => `${(c + Math.cos(a) * q).toFixed(1)} ${(c + Math.sin(a) * q).toFixed(1)}`;
    return `M${p(inner)}L${p(r)}`;
  }).join('');
  const disc = inner - 16;
  return `<svg class="ring" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><path d="${rays}" stroke="${colour}" stroke-width="${(size / 170).toFixed(1)}" stroke-linecap="round"/>
  ${photo ? `<clipPath id="p${size}"><circle cx="${c}" cy="${c}" r="${disc}"/></clipPath><image href="${photo}" x="${c - disc}" y="${c - disc}" width="${disc * 2}" height="${disc * 2}" preserveAspectRatio="xMidYMid slice" clip-path="url(#p${size})"/>` : `<circle cx="${c}" cy="${c}" r="${disc}" fill="${colour}"/>`}</svg>`;
}

const bars = (d, { height, colour, peak }) => {
  const top = Math.max(...d.monthly.map(m => m.impressions), 1), best = d.monthly.reduce((a, b) => b.impressions > a.impressions ? b : a);
  return `<div class="bars" style="height:${height}px">${d.monthly.map(m => `<div><b>${m === best ? short(m.impressions) : ''}</b><i style="height:${Math.max(1, m.impressions / top * (height - 100))}px;background:${m === best ? peak : colour}"></i><span>${date(m.month + '-01', { month: 'narrow' })}</span></div>`).join('')}</div>`;
};

function calendar(d) {
  const counts = {}; d.rhythm.dates.forEach(x => { counts[x] = (counts[x] || 0) + 1; });
  const start = new Date(d.period.start), offset = (start.getUTCDay() + 6) % 7, cell = 30, gap = 4.6, cols = 27;
  // Two half-year bands keep each day big enough to read on a phone.
  let out = '';
  for (let i = 0; i < d.daily.length; i++) {
    const at = new Date(+start + i * 86400000).toISOString().slice(0, 10), week = Math.floor((i + offset) / 7), row = (i + offset) % 7;
    const n = counts[at] || 0, future = at > d.rhythm.through;
    out += `<rect x="${week % cols * (cell + gap)}" y="${Math.floor(week / cols) * 278 + row * (cell + gap)}" width="${cell}" height="${cell}" rx="8" fill="${n > 1 ? C.gold : n ? C.tomato : '#fff'}" opacity="${n ? 1 : future ? .04 : .13}"/>`;
  }
  return `<svg width="${cols * (cell + gap)}" height="516">${out}</svg>`;
}

const slide = (name, bg, fg, html) => ({ name, html: `<section class="slide ${name}" style="background:${bg};color:${fg}">${html}</section>` });

// First sentence of the first line, for the short list.
const opening = text => { const line = text.split('\n').find(l => l.trim())?.trim() || ''; return line.match(/^.{12,}?[.!?]["”’]?(?=\s|$)/)?.[0] || line; };

export function slides(d, story, images) {
  const out = [], period = `${date(d.period.start)} – ${date(d.period.end)}`, type = { ...d.type, ...story.creatorType };
  out.push(slide('cover', C.cobalt, C.paper, `<h1>${esc(story.title || 'My year in posts')}</h1>${yearRing(d, { size: 940, inner: 250, reach: 205, colour: C.gold, photo: images.photo })}<footer><strong>${esc(d.name || '')}</strong><span>${period}</span></footer>`));

  const change = d.changePercent;
  out.push(slide('impressions', C.tomato, C.ink, `<h2>My posts were seen</h2><div class="huge" style="font-size:${fit(full(d.impressions), 330, 940)}px">${full(d.impressions)}</div><p class="lead">times${change ? `, ${change > 0 ? 'up' : 'down'} ${full(Math.abs(change))}% on the year before` : ''}.${d.membersReached ? ` That reached ${full(d.membersReached)} people.` : ''}${d.outOfNetworkPercent >= 50 ? ` ${d.outOfNetworkPercent}% of impressions came from outside my network.` : ''}</p>${bars(d, { height: 560, colour: C.ink, peak: C.paper })}`));

  if (d.top && d.runnersUp?.length) {
    const quote = clip((story.topPostLine || d.top.text.split('\n').find(l => l.trim()) || '').trim(), 90);
    out.push(slide('breakout', C.gold, C.ink, `<h2>My biggest posts of the year</h2><div class="lead-post">${images.top ? `<img src="${images.top}">` : ''}<div>${quote ? `<p>${esc(quote)}</p>` : ''}<b>${full(d.top.impressions)}</b><span>impressions, ${Math.max(1, Math.round(d.top.share * 100))}% of my year</span></div></div><div class="next">${d.runnersUp.map(p => `<div><b>${short(p.impressions)}</b><p>${esc(clip(opening(p.text) || 'A post without words', 74))}</p></div>`).join('')}</div>`));
  } else if (d.top?.date && !d.top.text && !images.top && !story.topPostLine) {
    // The export has no post text, so name posts by the day they went out.
    const on = s => date(s, { day: 'numeric', month: 'long' }), next = d.nextByDate || [];
    out.push(slide('breakout', C.gold, C.ink, `<h2>My biggest post of the year</h2><div class="huge" style="font-size:${fit(full(d.top.impressions), 300, 940)}px">${full(d.top.impressions)}</div><p class="lead">impressions for my post on ${on(d.top.date)}. That’s ${Math.max(1, Math.round(d.top.share * 100))}% of my whole year.</p>${next.length ? `<div class="next dated"><h3>Next biggest</h3>${next.map(p => `<div><b>${short(p.impressions)}</b><p>${on(p.date)}</p></div>`).join('')}</div>` : ''}`));
  } else if (d.top) {
    const quote = clip((story.topPostLine || d.top.text.split('\n').find(l => l.trim()) || '').trim(), 110);
    out.push(slide('breakout', C.gold, C.ink, `<h2>${d.top.share > 0.3 ? 'One post did the heavy lifting' : 'My biggest post of the year'}</h2><div class="post">${images.top ? `<img src="${images.top}">` : ''}${quote ? `<p style="font-size:${quote.length > 70 ? 42 : 52}px">${esc(quote)}</p>` : ''}</div><div class="split"><div><b>${full(d.top.impressions)}</b><span>impressions</span></div><div><b>${Math.max(1, Math.round(d.top.share * 100))}%</b><span>of my whole year</span></div></div>`));
  }
  const rhythmUntil = d.rhythm && d.rhythm.through < d.period.end ? ` Counted to ${date(d.rhythm.through)}.` : '';
  if (d.rhythm) out.push(slide('rhythm', C.ink, C.paper, `<h2>I posted <em>${full(d.rhythm.posts)}</em> times. ${d.rhythm.favourite} was my day.</h2>${calendar(d)}<div class="split"><div><b>${d.rhythm.activeDays}</b><span>days with a post</span></div><div><b>${d.rhythm.streak}</b><span>days in a row at my best</span></div></div><small>Gold means two or more posts that day.${rhythmUntil}</small>`));

  const got = [['reactions', d.received.reactions, C.tomato], ['comments', d.received.comments, C.cobalt], ['saves', d.received.saves, C.ink], ['sends', d.received.sends, C.paper], ['reposts', d.received.reposts, C.gold]].filter(x => x[1]).sort((a, b) => b[1] - a[1]);
  if (got.length) {
    const most = Math.sqrt(got[0][1]);
    const row = ([label, n, colour]) => `<div class="blob"><i style="width:${Math.max(28, Math.sqrt(n) / most * 270)}px;background:${colour}"></i><p><b>${full(n)}</b> ${label}</p></div>`;
    out.push(slide('received', C.pink, C.ink, `<h2>What came back</h2><div class="blobs">${got.map(row).join('')}</div>${d.followers.gained ? `<p class="lead">And ${full(d.followers.gained)} new followers${d.followers.total ? `, ${full(d.followers.total)} in all` : ''}${d.followers.growthPercent > 0 ? `. That’s ${full(d.followers.growthPercent)}% growth` : ''}.</p>` : ''}${d.received.reposts && d.repostsThrough ? `<small>Reposts counted to ${date(d.repostsThrough)}.</small>` : ''}`));
  }
  if (d.audience) out.push(slide('audience', C.mint, C.ink, `<h2>Who’s in the room</h2><div class="room">${d.audience.groups.map(g => `<div><b>${g.percent}%</b><p>${esc({ Seniority: `${g.value} level`, Location: `in ${g.value}`, Industry: g.value, 'Job title': g.value }[g.kind])}<span>${{ Seniority: 'top seniority', Location: 'top location', Industry: 'top industry', 'Job title': 'top job title' }[g.kind]}</span></p></div>`).join('')}</div>${d.audience.companies.length === 3 ? `<p class="also">Also here: people from ${esc(d.audience.companies.slice(0, 2).join(', '))} and ${esc(d.audience.companies[2])}.</p>` : ''}<small>The largest group of my followers in each category. Groups overlap.</small>`));
  if (story.topics?.length) out.push(slide('topics', C.paper, C.ink, `<h2>What I kept writing about</h2><ol>${story.topics.slice(0, 5).map((name, i) => `<li style="--c:${[C.tomato, C.cobalt, C.mint, C.pink, C.gold][i]};--w:${100 - i * 14}%"><p><span>${esc(name)}</span></p><i></i></li>`).join('')}</ol>`));

  out.push(slide('type', C.cobalt, C.paper, `<h2>That makes me</h2><div class="huge" style="font-size:${fit(type.title.split(' ').reduce((a, b) => b.length > a.length ? b : a), 200, 900, .58)}px">${esc(type.title)}</div><p class="lead">${esc(type.line)}</p>`));

  const brief = s => date(s, { day: 'numeric', month: 'short' }), notes = [d.rhythm && d.rhythm.through < d.period.end && `Posts to ${brief(d.rhythm.through)}`].filter(Boolean);
  const cells = [[short(d.impressions), 'impressions'], d.membersReached && [short(d.membersReached), 'people reached'], d.followers.gained && [`+${full(d.followers.gained)}`, 'followers'], d.received.comments && [full(d.received.comments), 'comments received'], d.rhythm && [full(d.rhythm.posts), 'posts'], d.received.reactions && [full(d.received.reactions), 'reactions'], !d.rhythm && d.received.saves && [full(d.received.saves), 'saves']].filter(Boolean).slice(0, 6), size = Math.min(...cells.map(([n]) => fit(n, 100, 262, .6)));
  out.push(slide('summary', C.paper, C.ink, `<header>${yearRing(d, { size: 460, inner: 112, reach: 105, colour: C.tomato, photo: images.photo })}<div><h2>${esc(d.name || 'My year')}</h2><p>${esc(type.title)}</p><span>${period}</span></div></header><div class="facts">${cells.map(([n, l], i) => `<div style="background:${[C.tomato, C.gold, C.mint, C.pink, C.ink, C.cobalt][i]};color:${i > 3 ? C.paper : C.ink}"><b style="font-size:${size}px">${n}</b><span>${l}</span></div>`).join('')}</div>${bars(d, { height: 330, colour: C.ink, peak: C.tomato })}<footer><span>Impressions by month${d.partMonths ? ' (first and last are part months)' : ''}${notes.length ? `. ${notes.join(', ')}` : ''}</span><span>${esc(story.credit ?? 'Made with linkedin-wrapped')}</span></footer>`));
  return out;
}

const css = font => `@font-face{font-family:B;src:url(${font}) format("woff2");font-weight:200 800;font-stretch:75% 100%}
*{box-sizing:border-box;margin:0}body{font-family:B,sans-serif;-webkit-print-color-adjust:exact}
.slide{width:1080px;height:1350px;padding:72px 70px;position:relative;overflow:hidden;display:flex;flex-direction:column;page-break-after:always;break-after:page}
.slide:last-child{page-break-after:auto;break-after:auto}
h1{font-size:150px;line-height:.86;letter-spacing:-.045em;font-weight:800;max-width:900px}h2{font-size:84px;line-height:.95;letter-spacing:-.035em;font-weight:750;max-width:930px;text-wrap:balance}h2 em{font-style:normal;color:${C.gold}}
.huge{font-weight:800;line-height:.88;letter-spacing:-.04em;margin:36px 0 30px -6px}.lead{font-size:50px;line-height:1.14;font-weight:500;letter-spacing:-.015em;max-width:900px;text-wrap:pretty}small{font-size:29px;font-weight:500;opacity:.72;margin-top:auto}
.cover .ring{position:absolute;left:70px;top:290px}.cover footer{margin-top:auto;display:flex;justify-content:space-between;align-items:baseline;font-size:34px;font-weight:500;position:relative}.cover footer strong{font-size:46px;font-weight:750}
.bars{display:flex;gap:14px;align-items:flex-end;margin-top:auto}.bars div{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;height:100%}.bars i{display:block;width:100%;border-radius:12px 12px 0 0}.bars b{font-size:34px;font-weight:750;white-space:nowrap;margin-bottom:8px}.bars span{font-size:32px;font-weight:650;margin-top:12px}
.post{flex:1;min-height:0;margin:44px 0;background:${C.paper};border-radius:36px;padding:36px;display:flex;flex-direction:column;gap:30px;justify-content:center}.post img{width:100%;min-height:0;flex:1;object-fit:contain;border-radius:18px}.post p{line-height:1.1;font-weight:700;letter-spacing:-.02em}
.lead-post{display:flex;gap:36px;align-items:stretch;background:${C.paper};border-radius:36px;padding:32px;margin:40px 0 44px;height:500px}.lead-post img{height:100%;max-width:400px;object-fit:contain;border-radius:18px}.lead-post div{flex:1;display:flex;flex-direction:column;justify-content:center}.lead-post p{font-size:46px;font-weight:700;line-height:1.08;letter-spacing:-.02em;margin-bottom:auto;text-wrap:balance}.lead-post b{font-size:112px;font-weight:800;letter-spacing:-.035em;line-height:.9}.lead-post span{font-size:33px;font-weight:550;margin-top:12px}
.next{display:flex;flex-direction:column;justify-content:space-between;flex:1}.next div{display:grid;grid-template-columns:200px 1fr;gap:26px;align-items:center}.next b{font-size:66px;font-weight:800;letter-spacing:-.03em;line-height:1}.next p{font-size:36px;font-weight:600;line-height:1.1;letter-spacing:-.01em}
.next.dated{flex:none;margin-top:auto;gap:22px}.next h3{font-size:38px;font-weight:700;margin:0 0 6px}.next.dated p{font-size:46px}
.room{flex:1;display:flex;flex-direction:column;justify-content:space-evenly;margin:20px 0}.room div{display:grid;grid-template-columns:390px 1fr;gap:30px;align-items:center}.room b{font-size:176px;font-weight:800;letter-spacing:-.04em;line-height:.85}.room p{font-size:52px;font-weight:700;line-height:1.04;letter-spacing:-.02em}.room span{display:block;font-size:31px;font-weight:550;letter-spacing:0;margin-top:10px}.also{font-size:38px;font-weight:600;line-height:1.16;margin-bottom:26px;text-wrap:pretty}.audience small{margin-top:0}
.split{display:grid;grid-template-columns:1fr 1fr;gap:30px}.split b{display:block;font-size:124px;line-height:.9;letter-spacing:-.03em;font-weight:800}.split span{display:block;font-size:37px;font-weight:500;line-height:1.1;margin-top:12px}
.rhythm svg{margin:56px 0 44px}.received small{margin-top:0;padding-top:16px}.rhythm small,.topics small{padding-top:20px}
.blobs{flex:1;display:flex;flex-direction:column;justify-content:center;gap:24px}.blob{display:grid;grid-template-columns:290px 1fr;gap:44px;align-items:center}.blob i{aspect-ratio:1;border-radius:50%;justify-self:center}.blob p{font-size:46px;font-weight:500}.blob b{font-size:92px;font-weight:800;letter-spacing:-.025em;margin-right:8px}
ol{list-style:none;padding:0;margin:auto 0;display:grid;gap:42px}li p{display:flex;justify-content:space-between;gap:24px;align-items:flex-end;font-size:46px;font-weight:650;line-height:1.05;letter-spacing:-.02em}li i{display:block;height:58px;width:var(--w);background:var(--c);border-radius:14px;margin-top:14px}
.type{justify-content:center}.type .huge{margin:48px 0}
.summary{padding:56px 60px}.summary header{display:flex;align-items:center;gap:26px;margin:-36px 0 -10px -36px}.summary h2{font-size:74px}.summary header p{font-size:44px;font-weight:700;color:${C.cobalt};margin:18px 0 12px;line-height:1}.summary header span{font-size:29px;font-weight:500}
.facts{display:grid;grid-template-columns:repeat(3,1fr);gap:16px}.facts div{border-radius:28px;padding:26px 24px;height:190px;display:flex;flex-direction:column;justify-content:space-between}.facts b{font-weight:800;letter-spacing:-.03em;line-height:.9}.facts span{font-size:31px;font-weight:600;line-height:1}
.summary footer{display:flex;gap:40px;justify-content:space-between;font-size:28px;font-weight:550;margin-top:22px}.summary footer span:last-child{white-space:nowrap}`;

const embed = async file => {
  if (!file || !existsSync(file)) return null;
  const bytes = await readFile(file), type = bytes[0] === 0x89 ? 'png' : bytes.subarray(8, 12).toString() === 'WEBP' ? 'webp' : bytes[0] === 0x47 ? 'gif' : 'jpeg';
  return `data:image/${type};base64,${bytes.toString('base64')}`;
};

export async function render(dir) {
  const read = async name => JSON.parse(await readFile(join(dir, name), 'utf8'));
  const data = await read('wrapped.json'), story = existsSync(join(dir, 'story.json')) ? await read('story.json') : {};
  const images = { photo: await embed(data.photo && join(dir, data.photo)), top: await embed(data.top?.image && join(dir, data.top.image)) };
  const font = `data:font/woff2;base64,${(await readFile(FONT)).toString('base64')}`;
  const list = slides(data, story, images);
  const page$ = body => `<!doctype html><html lang="en"><meta charset="utf-8"><title>${esc(data.name || 'LinkedIn')} wrapped</title><style>@page{size:1080px 1350px;margin:0}${css(font)}</style><body>${body}</body></html>`;
  const out = join(dir, 'slides');
  await mkdir(out, { recursive: true });
  for (const name of await readdir(out)) if (/^\d\d-[a-z]+\.png$/.test(name)) await rm(join(out, name));
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1080, height: 1350 } });
    const html = page$(list.map(s => s.html).join(''));
    await writeFile(join(dir, 'wrapped.html'), html);
    await page.setContent(html, { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    const overflow = await page.evaluate(() => [...document.querySelectorAll('.slide')].filter(s => s.scrollHeight > s.clientHeight + 1 || s.scrollWidth > s.clientWidth + 1).map(s => s.classList[1]));
    const sections = await page.locator('.slide').all();
    const files = [];
    for (const [i, section] of sections.entries()) {
      const file = join(out, `${String(i + 1).padStart(2, '0')}-${list[i].name}.png`);
      await section.screenshot({ path: file }); files.push(file);
    }
    await page.pdf({ path: join(dir, 'carousel.pdf'), width: '1080px', height: '1350px', printBackground: true });
    // Numbers typed into story.json go stale when the data is refreshed.
    const known = new Set(JSON.stringify([data.impressions, data.changePercent, data.membersReached, data.received, data.followers, data.top?.impressions, Math.round((data.top?.share || 0) * 100), data.rhythm && [data.rhythm.posts, data.rhythm.activeDays, data.rhythm.streak]]).match(/\d+/g));
    const unmatched = (`${story.title || ''} ${story.creatorType?.title || ''} ${story.creatorType?.line || ''}`.match(/\d[\d,]*/g) || []).filter(n => !known.has(n.replaceAll(',', '')));
    return { summary: files.at(-1), slides: files.map(f => basename(f)), carousel: join(dir, 'carousel.pdf'), overflow, unmatchedStoryNumbers: unmatched };
  } finally { await browser.close(); }
}
