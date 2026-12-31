// For agents with a browser tool attached to the user's own signed-in Chrome: short scripts the agent runs in the page.
// Results stay in the tab until the last step saves them as one file in Downloads, so nothing long passes through the chat.
import { readPage, readRanking } from './collect.mjs';

const KEY = 'linkedin-wrapped';
const keep = (name, fn) => `(() => { const s = JSON.parse(sessionStorage.getItem('${KEY}') || '{}'); s.${name} = (${fn})(); sessionStorage.setItem('${KEY}', JSON.stringify(s)); return 'saved ${name}'; })()`;

function readGrowth() {
  const prior = [...document.querySelectorAll('p, span')].find(e => /^vs\. prior 365 days$/.test(e.textContent.trim())), row = prior && prior.parentElement;
  const change = row && row.innerText.match(/([\d,.]+)%/), caret = row && row.querySelector('svg[id*="caret"]');
  return { changePercent: change && caret ? Number(change[1].replace(/,/g, '')) * (caret.id.includes('down') ? -1 : 1) : null };
}

function readProfile() {
  const photos = [...document.querySelectorAll('main img')].filter(i => /profile-displayphoto/.test(i.currentSrc || i.src)).sort((a, b) => b.naturalWidth - a.naturalWidth);
  return { title: document.title, photo: photos[0] ? photos[0].currentSrc || photos[0].src : null };
}

// Scrolls the member's own activity feed. Only their own posts carry an analytics link.
export async function scanFeed(start, key, limit = 900000) {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const s = JSON.parse(sessionStorage.getItem(key) || '{}');
  const topId = s.page && s.page.topPosts[0] ? s.page.topPosts[0].activityId : null;
  const links = () => [...document.querySelectorAll('main a[href*="/analytics/post-summary/urn:li:activity:"]')];
  const idOf = a => a.href.match(/activity:(\d+)/)[1];
  const dayOf = id => new Date(Number(BigInt(id) >> 22n)).toISOString().slice(0, 10);
  const count = t => { const m = t.replace(/,/g, '').match(/^([\d.]+)\s*([KMB])?/i); return m ? Math.round(m[1] * ({ K: 1e3, M: 1e6, B: 1e9 }[(m[2] || '').toUpperCase()] || 1)) : ''; };
  const posts = {}, seen = new Set(), end = Date.now() + limit;
  let older = 0, status = 'time-limit', idle = 0;
  const read = () => {
    let fresh = 0;
    const all = links();
    for (const link of all) {
      const id = idOf(link);
      let card = link;
      while (card.parentElement && !all.some(a => idOf(a) !== id && card.parentElement.contains(a)) && !card.matches('main, [role="listitem"], [data-urn^="urn:li:activity:"]')) card = card.parentElement;
      const body = card.querySelector('.update-components-text, [data-view-name="feed-commentary"], [data-testid="expandable-text-box"]');
      const own = card.innerText.replace(body ? body.innerText : '', '').split('\n');
      const labels = [...[...card.querySelectorAll('[aria-label]')].filter(e => !body || !body.contains(e)).map(e => e.getAttribute('aria-label')), ...own].map(t => t.trim());
      const badge = [...card.querySelectorAll('button')].find(b => (!body || !body.contains(b)) && (b.matches('[data-view-name="feed-share-button"]') || /^reposts?\b/i.test(b.getAttribute('aria-label') || '')));
      const label = labels.find(t => /^[\d.,]+\s*[KMB]?\s+reposts?\b/i.test(t)) || (badge && /^[\d.,]+\s*[KMB]?$/i.test(badge.innerText.trim()) ? badge.innerText.trim() : '');
      const image = id === topId ? [...card.querySelectorAll('img')].map(i => i.currentSrc || i.src).find(u => /feedshare|article-cover|videocover|document-cover/.test(u)) : null;
      const now = { activityId: id, type: 'post', reposts: label ? count(label) : '', content: body ? body.innerText.trim().replace(/\s*(…|\.\.\.)\s*(see )?more$/i, '') : '' };
      if (image) s.topImage = image;
      if (posts[id]) { if (now.reposts !== '') posts[id].reposts = now.reposts; if (now.content) posts[id].content = now.content; }
      if (seen.has(id)) continue;
      seen.add(id); fresh++;
      if (dayOf(id) < start) older++; else { older = 0; posts[id] = now; }
    }
    return fresh;
  };
  for (let i = 0; i < 40 && !links().length; i++) await sleep(500);
  read();
  while (Date.now() < end) {
    if (/^\/(login|uas|authwall|checkpoint|challenge)/.test(location.pathname)) { status = 'sign-in-required'; break; }
    if (older >= 10) { status = 'reached-start'; break; }
    const main = document.querySelector('main'), box = main && main.scrollHeight > main.clientHeight && /auto|scroll/.test(getComputedStyle(main).overflowY) ? main : document.scrollingElement;
    if (idle) { box.scrollTop -= 3000; await sleep(1500); } // the feed loads again only after moving well away from its end
    box.scrollTop = box.scrollHeight;
    let fresh = 0;
    for (let i = 0; i < 12 && !fresh; i++) { await sleep(300); fresh = read(); }
    if (fresh) idle = 0; else if (++idle >= 5) { status = 'no-more-loaded'; break; }
    window.linkedinWrapped = `${Object.keys(posts).length} posts so far`;
  }
  s.scan = { status, items: Object.values(posts) };
  s.capturedAt = new Date().toISOString();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(s)], { type: 'application/json' }));
  a.download = 'linkedin-wrapped-data.json';
  a.click();
  sessionStorage.removeItem(key);
  window.linkedinWrapped = `done: ${status}, ${s.scan.items.length} posts`;
}

export function browserSteps(now = Date.now()) {
  const start = new Date(now - 366 * 86400000).toISOString().slice(0, 10), base = 'https://www.linkedin.com';
  return [
    { open: `${base}/analytics/creator/content/?metricType=IMPRESSIONS&timeRange=past_365_days`, waitFor: 'Members reached and the top posts', script: keep('page', readPage), then: 'Click Export, then Confirm in the dialog.' },
    { open: `${base}/analytics/creator/audience/?timeRange=past_365_days`, waitFor: 'vs. prior 365 days', script: keep('audience', readGrowth) },
    { open: `${base}/analytics/creator/top-posts/?metricType=IMPRESSIONS&timeRange=past_365_days`, waitFor: 'the list of posts', script: keep('ranking', readRanking) },
    { open: `${base}/in/me/`, waitFor: 'the profile photo', script: `${keep('profile', readProfile)}; location.href = location.pathname.replace(/\\/?$/, '/recent-activity/all/')` },
    { waitFor: 'the first post', script: `void (${scanFeed})('${start}', '${KEY}'); 'scanning'`, then: 'Keep this tab in front. The scan saves its own file when it ends; window.linkedinWrapped shows progress.' },
  ];
}
