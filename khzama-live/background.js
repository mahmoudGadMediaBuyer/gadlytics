// GADLYTICS · خزامى لحظي — every 2 minutes: load today's Khzama links (1.9.5: the SaaS dashboard's chart view by link, amounts + donations), read the rows the page
// already rendered (reader.js, world MAIN), and POST them to gad-api /khzama/push as a complete snapshot of the day.
// Never touches Khzama cookies or headers and never types anything into Khzama. 1.9.12: in the warm window (warm.js) the signed-in
// page asks Khzama's own links API with its own session — the token is read and used inside that page only, never sent anywhere else.
// links.js is the second job: it registers the affiliate links of campaign builds, one tab of its own per campaign.
// launchtool.js is the third: it runs the Tamkeen launch tool for campaign builds, one tab of its own per campaign.
// live.js is the fourth: «تحديث تلقائي» — TikTok Ads Manager (ديمان + ملبي) and the ديمان backend, read from the page (1.6.0).
importScripts('reader.js', 'warm.js', 'links.js', 'launchtool.js', 'live.js');
// sitebridge.js (content script on the GADLYTICS site, 1.7.0) only forwards «the user pressed refresh» — it reads nothing.

const API = 'https://ibpwudzjwjraqhfdmzet.supabase.co/functions/v1/gad-api';
const CONFIG_JS = 'https://mahmoudgadmediabuyer.github.io/gadlytics/config.js';
const KZ = 'https://admin.molabi.sa/affiliateLinks';                     // old page — links.js (campaign links) still uses it
const KZ2 = 'https://admin.molabi.sa/admin/marketing/links';              // 1.9.5: the SaaS dashboard (Dec 9 2026)
const ALARM = 'kz-tick';
const MIN = 60e3;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const riyadh = () => new Date(Date.now() + 3 * 3600e3);                 // Riyadh = UTC+3, no DST
const today = () => riyadh().toISOString().slice(0, 10);
const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
// 1.8.4: «T00:00» = Riyadh midnight → midnight, same as Khzama's own screen. A bare date (fromDate=D) is read by Khzama as
// UTC midnight = 03:00 Riyadh, so donations from 00:00 to 03:00 used to land in the day before.
const pageUrl = (d, n) => `${KZ}?fromDate=${d}T00:00&toDate=${addDays(d, 1)}T00:00&size=1000&page=${n}`;
// 1.9.5: chart view grouped by link; y = 'amount' (the page's default) or 'donations'. Riyadh midnight → midnight, like before.
const chartUrl = (d, y) => `${KZ2}?donationsFrom=${d}T00%3A00&donationsTo=${addDays(d, 1)}T00%3A00&view=chart&chartX=link` + (y === 'donations' ? '&chartY=donations' : '');
// stable id from the title (the chart carries no link id): 't' + two FNV-1a hashes → matches the server's [0-9A-Za-z:_-]{1,40}
function titleId(t) { let a = 0x811c9dc5, b = 0x01000193 ^ t.length; for (let i = 0; i < t.length; i++) { const c = t.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193) >>> 0; b = Math.imul(b ^ c, 0x5bd1e995) >>> 0; } return 't:' + a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0'); }
const get = (k) => chrome.storage.local.get(k);
const set = (o) => chrome.storage.local.set(o);
class LoginNeeded extends Error {}

// ───────── keys: anon key from the site's public config.js · API key from storage (or key.local.json once) ─────────
async function keys() {
  let { apiKey, anonKey, anonAt } = await get(['apiKey', 'anonKey', 'anonAt']);
  if (!apiKey) {
    try {
      const k = (await (await fetch(chrome.runtime.getURL('key.local.json'))).json()).key;
      if (typeof k === 'string' && k.startsWith('gad_')) { apiKey = k; await set({ apiKey }); }
    } catch { /* no key file */ }
  }
  if (!apiKey) throw new Error('مفيش مفتاح — حطه في صفحة الإعدادات');
  if (!anonKey || Date.now() - (anonAt || 0) > 24 * 60 * MIN) {
    const js = await (await fetch(CONFIG_JS, { cache: 'no-store' })).text();
    const m = /supabaseAnonKey\s*:\s*["']([^"']+)/.exec(js);
    if (!m) throw new Error('مقدرتش أقرا الـ anon key من config.js');
    anonKey = m[1]; await set({ anonKey, anonAt: Date.now() });
  }
  return { apiKey, anonKey };
}

async function api(path, body) {
  const { apiKey, anonKey } = await keys();
  const r = await fetch(API + path, { method: 'POST', body: JSON.stringify(body),
    headers: { 'content-type': 'application/json', Authorization: 'Bearer ' + anonKey, apikey: anonKey, 'x-api-key': apiKey } });
  let j = {}; try { j = await r.json(); } catch { /* */ }
  return { status: r.status, ...j };
}

// ───────── the extension's own pinned Khzama tab (re-created if closed) ─────────
// 1.9.13: «No tab with id» / «The tab was closed» — the reader tab disappeared under the read (Dec 13: 18:36–19:07 and 20:10)
const TAB_GONE = /no tab with id|tab was closed|tabs? .*closed/i;
const SELF_CLOSE = new Set();                                              // ids this extension closes itself (so the log can tell)
async function selfRemove(id) { SELF_CLOSE.add(id); try { await chrome.tabs.remove(id); } finally { setTimeout(() => SELF_CLOSE.delete(id), 5000); } }
chrome.tabs.onRemoved.addListener((id, info) => {                          // who closed the Khzama tab while a read was going?
  get(['tabId']).then(async ({ tabId }) => {
    if (id !== tabId) return;
    const { running } = await chrome.storage.session.get('running');
    const rec = { at: Date.now(), id, self: SELF_CLOSE.has(id), windowClosing: !!info.isWindowClosing, duringRead: !!(running && Date.now() - running < 4 * MIN) };
    const { kzGone } = await get('kzGone'); await set({ kzGone: [...(kzGone || []), rec].slice(-20) });
  }).catch(() => {});
});
async function kzGoneNote(e) { const { kzGoneN } = await get('kzGoneN'); await set({ kzGoneN: (kzGoneN || 0) + 1, kzGoneLast: { at: Date.now(), msg: String(e.message || e).slice(0, 120) } }); }

async function kzTab() {
  const { tabId } = await get('tabId');
  if (tabId != null) {
    try {
      const t = await chrome.tabs.get(tabId);
      if (t.pinned && (!t.url || t.url === 'about:blank' || t.url.includes('admin.molabi.sa'))) return t;
    } catch { /* closed */ }
  }
  // 1.9.12 (Dec 12 2026, «أسرع وأدق للموسم»): Chrome refuses tab edits while a tab is being dragged («Tabs cannot be edited
  // right now») — that one error stopped the Khzama read for ~40 min on Dec 12. Retry it here for ~6 s instead of failing the run.
  let t = null, last = null;
  for (let k = 0; k < 6 && !t; k++) {
    if (k) await sleep(1000 * k);
    try { t = await chrome.tabs.create({ url: 'about:blank', pinned: true, active: false }); } catch (e) { last = e; if (!tabTransient(e)) throw e; }
  }
  if (!t) throw last;
  await pinAdd(t.id);
  for (let k = 0; k < 4; k++) { try { await chrome.tabs.update(t.id, { autoDiscardable: false }); break; } catch (e) { if (!tabTransient(e)) break; await sleep(800); } }
  await set({ tabId: t.id });
  return t;
}

// ───────── 1.9.4 (Dec 8 2026, his request: «اقفلها بعد ما تخلص عالطول»): every PINNED reader tab (Khzama + live sources) is
// written into ONE list, pinOwned, through a queue — the live sources open their tabs at the same instant and used to overwrite
// each other's id in liveTabs, so some tabs were never closed. pinSweep closes every listed tab once no reader run is going;
// it runs at the end of each run, on every alarm tick and at startup (a run killed with the service worker leaves no orphan).
let pinQ = Promise.resolve();
function pinEdit(fn) {
  const r = pinQ.then(async () => { const { pinOwned } = await get('pinOwned'); const st = new Set(pinOwned || []); fn(st); await set({ pinOwned: [...st] }); });
  pinQ = r.catch(() => {});
  return r;
}
const pinAdd = (id) => pinEdit((st) => st.add(id));
async function pinSweep() {
  const ses = await chrome.storage.session.get(['running', 'liveRunning']);
  const busy = (x) => x && Date.now() - x < 6 * MIN;
  if (busy(ses.running) || busy(ses.liveRunning)) return;
  const { pinOwned } = await get('pinOwned');
  for (const id of pinOwned || []) {
    const s2 = await chrome.storage.session.get(['running', 'liveRunning']);   // 1.9.13: a read may have started since the first check
    if (busy(s2.running) || busy(s2.liveRunning)) return;
    try { await selfRemove(id); } catch { /* closed already */ }
  }
  await pinEdit((st) => st.clear());
  await set({ tabId: null, liveTabs: {}, liveTabId: null });
}
// once, on update to 1.9.4: tabs leaked by older versions are not in pinOwned. Ours are the only PINNED tabs with
// autoDiscardable=false on a reader page (Khzama, TikTok Ads, Apple Ads, Salla reports, ديمان backend) or blank.
async function pinLegacySweep() {
  const ses = await chrome.storage.session.get(['running', 'liveRunning']);
  if (ses.running || ses.liveRunning) return;
  const ours = /^(about:blank|https:\/\/(admin\.molabi\.sa|ads\.tiktok\.com|app-ads\.apple\.com|s\.salla\.sa|dashboard\.dimaan\.sa)\/)/;
  for (const t of await chrome.tabs.query({ pinned: true })) {
    if (t.autoDiscardable === false && ours.test(t.url || t.pendingUrl || 'about:blank')) { try { await chrome.tabs.remove(t.id); } catch { /* */ } }
  }
}

function loaded(tabId) {
  return new Promise((resolve) => {
    const done = () => { clearTimeout(to); chrome.tabs.onUpdated.removeListener(fn); resolve(); };
    const fn = (id, info) => { if (id === tabId && info.status === 'complete') done(); };
    const to = setTimeout(done, 45e3);
    chrome.tabs.onUpdated.addListener(fn);
  });
}

// ───────── tab calls shared by the links and launch-tool workers (1.4.2) ─────────
// Chrome sometimes answers a tab create / navigation with «Navigation rejected.» (a tab that is closing, a tab parked by a tab
// suspender, another extension or a policy). Before 1.4.2 that one error stopped a whole batch, and two campaigns that opened
// their first tab in the same second hit it together. Now: (1) every tab create / navigation goes through ONE queue with
// TAB_GAP between calls, so two loops never navigate at the same instant; (2) a rejected navigation is retried on a FRESH tab
// that is loaded with the URL (never the old tab), with a growing pause, TAB_TRIES attempts in all; only when all of them fail
// is the error passed on. A tab belongs to ONE loop (its handle is only ever used by that loop) — the old tab of a retry is
// closed by the loop that owns it, never another one's. `own` = { set: the owner's Set of real tab ids, key: session key }.
const TAB_GAP = 300, TAB_TRIES = 4;
const TAB_REAL = new Map();                                  // a loop's stable tab handle → the tab id behind it now
const tabNow = (h) => (TAB_REAL.has(h) ? TAB_REAL.get(h) : h);
let tabQ = Promise.resolve(), tabLast = 0;
function tabSerial(fn) {
  const run = tabQ.then(async () => {
    const w = tabLast + TAB_GAP - Date.now();
    if (w > 0) await sleep(w);
    try { return await fn(); } finally { tabLast = Date.now(); }
  });
  tabQ = run.catch(() => {});
  return run;
}
// errors that a fresh tab / another try can cure (a tab that closed or was parked under us, a rejected navigation)
const tabTransient = (e) => !e || !e.final && /navigation rejected|no tab with id|tab was closed|tabs cannot be edited|cannot access|frame with id|is showing error page|rejected|discarded/i.test(String(e.message || e));
const tabPersist = async (own) => { try { await chrome.storage.session.set({ [own.key]: [...own.set] }); } catch { /* */ } };
async function tabCreate(own, url, tries) {
  let last = null;
  for (let k = 0; k < (tries || TAB_TRIES); k++) {
    if (k) await sleep(400 * k);
    try {
      const t = await tabSerial(() => chrome.tabs.create({ url: url || 'about:blank', pinned: false, active: false }));
      own.set.add(t.id);
      try { await chrome.tabs.update(t.id, { autoDiscardable: false }); } catch { /* the tab is already going away: the next step finds out */ }
      await tabPersist(own);
      return t;
    } catch (e) { last = e; }
  }
  if (tries === 1) throw last;                              // the caller's own loop is the retry
  const e = new Error('فتح تاب فشل ' + (tries || TAB_TRIES) + ' مرات: ' + String(last && last.message || last).slice(0, 120)); e.final = true; throw e;
}
async function tabClose(own, h) {
  if (h == null) return;
  const real = tabNow(h);
  own.set.delete(real); own.set.delete(h); TAB_REAL.delete(h);
  try { const t = await chrome.tabs.get(real); if (!t.pinned) await chrome.tabs.remove(real); } catch { /* already closed */ }
  await tabPersist(own);
}
// a tab that was just created with its URL: loaded when its status is complete (≤ 45 s) — the callers poll the page anyway
async function loadedNew(id) {
  for (let i = 0; i < 300; i++) {
    try { const t = await chrome.tabs.get(id); if (t.status === 'complete' && t.url && t.url !== 'about:blank') return; } catch { return; }
    await sleep(150);
  }
}
// load `url` in the loop's tab `h` and wait for it. The first try uses the tab itself; every retry opens a fresh tab with the URL
// and swaps it in behind the same handle (the old tab is closed). → the handle stays valid for the caller.
async function tabNavigate(own, h, url) {
  let last = null;
  for (let k = 0; k < TAB_TRIES; k++) {
    const real = tabNow(h);
    try {
      if (k === 0) {
        const wait = loaded(real);
        await tabSerial(async () => {
          const t = await chrome.tabs.get(real);
          if (t.url === url && !t.discarded) await chrome.tabs.reload(real); else await chrome.tabs.update(real, { url });
        });
        await wait;
        return;
      }
      await sleep(400 * k);
      const t = await tabCreate(own, url, 1);               // one try: this loop is the retry
      TAB_REAL.set(h, t.id);
      own.set.delete(real);
      try { const o = await chrome.tabs.get(real); if (!o.pinned) await chrome.tabs.remove(real); } catch { /* the old one is gone already */ }
      await tabPersist(own);
      await loadedNew(t.id);
      return;
    } catch (e) { last = e; }
  }
  const e = new Error('فتح الصفحة فشل ' + TAB_TRIES + ' مرات: ' + String(last && last.message || last).slice(0, 120)); e.final = true; throw e;
}

// one chart load (amounts or donations): full reload, then poll until the chart holds EVERY link for that day (≤ 60 s)
async function readChart(tabId, d, y) {
  const url = chartUrl(d, y), wait = loaded(tabId);
  const t = await chrome.tabs.get(tabId);
  if (t.url === url) await chrome.tabs.reload(tabId); else await chrome.tabs.update(tabId, { url });
  await wait;
  let last = 'not-ready';
  for (let i = 0; i < 30; i++) {
    await sleep(2000);
    let r;
    try { [{ result: r }] = await chrome.scripting.executeScript({ target: { tabId }, world: 'MAIN', func: readKhzamaChart }); } catch (e) { last = String(e.message || e); continue; }
    if (!r) continue;
    if (r.state === 'login') throw new LoginNeeded('login');
    last = r.state;
    if (r.state !== 'ok') continue;
    const wantShown = y === 'donations' ? 'التبرعات' : 'المبالغ';
    if (r.from !== d + 'T00:00' || r.to !== addDays(d, 1) + 'T00:00' || r.x !== 'link' || !r.shown.includes('الرابط') || !r.shown.includes(wantShown)) { last = 'الصفحة مش على اليوم/العرض المطلوب'; continue; }
    if (r.count !== r.total) { last = `${r.count} من ${r.total}`; continue; }               // still filling in
    if (!(r.total > 0) || r.uniq !== r.count) throw new Error('عدد الروابط غريب: ' + r.total + ' (' + r.uniq + ' عنوان مختلف)');
    return r;
  }
  throw new Error(`صفحة خزامى (${y === 'donations' ? 'التبرعات' : 'المبالغ'}) محمّلتش (${last})`);
}

// 1.9.6: real Khzama link ids (2758, 2896…) — the same ids as before the SaaS move. Cached per title in storage (kzIds);
// a title not seen yet is looked up once through the table's search (?q=<title>), ≤ 6 lookups per run.
async function realIds(tabId, titles) {
  const { kzIds } = await get('kzIds'); const map = kzIds || {}; let n = 0, changed = false;
  for (const t of titles) {
    if (map[t] || n >= 6) continue; n++;
    const url = KZ2 + '?q=' + encodeURIComponent(t), wait = loaded(tabId);
    await chrome.tabs.update(tabId, { url }); await wait;
    for (let i = 0; i < 12; i++) {
      await sleep(1500);
      let r; try { [{ result: r }] = await chrome.scripting.executeScript({ target: { tabId }, world: 'MAIN', func: readKhzamaIds }); } catch { continue; }
      if (r && r.state === 'login') throw new LoginNeeded('login');
      if (!r || r.state !== 'ok' || r.q !== t) continue;
      const hit = r.rows.find(([, title]) => title === t);
      if (hit) { map[t] = hit[0]; changed = true; }
      break;
    }
  }
  if (changed) await set({ kzIds: map });
  return map;
}

// 1.9.8: the links table, 1,000 per page, inside the day — one load usually holds every link with a donation; the rows read
// must add up to the page's own «المجموع» (all matching links), otherwise the next page is opened («صفحة N» button) until they do.
const tableUrl = (d) => `${KZ2}?donationsFrom=${d}T00%3A00&donationsTo=${addDays(d, 1)}T00%3A00&pageSize=1000`;
async function readTable(tabId, d) {
  const url = tableUrl(d), wait = loaded(tabId);
  const t = await chrome.tabs.get(tabId);
  if (t.url === url) await chrome.tabs.reload(tabId); else await chrome.tabs.update(tabId, { url });
  await wait;
  const got = new Map(); let page = 1, last = 'not-ready', prevFirst = null, info = null;
  for (let i = 0; i < 45; i++) {
    await sleep(2000);
    let r;
    try { [{ result: r }] = await chrome.scripting.executeScript({ target: { tabId }, world: 'MAIN', func: readKhzamaTable }); } catch (e) { last = String(e.message || e); if (TAB_GONE.test(last)) throw e; continue; }   // 1.9.13: tab gone → reopen now
    if (!r) continue;
    if (r.state === 'login') throw new LoginNeeded('login');
    last = r.state;
    if (r.state !== 'ok') continue;
    if (r.from !== d + 'T00:00' || r.to !== addDays(d, 1) + 'T00:00' || r.size !== '1000') { last = 'الصفحة مش على اليوم/الحجم المطلوب'; continue; }
    if (page > 1 && r.first === prevFirst) continue;                                   // next page not shown yet
    info = r;
    for (const [id, title, dn, am] of r.rows) got.set(id, { link_id: id, title, donations: dn, amount: am });
    const rows = [...got.values()];
    const sd = rows.reduce((a, x) => a + x.donations, 0), sa = Math.round(rows.reduce((a, x) => a + x.amount, 0) * 100) / 100;
    if (sd === r.sumD && Math.abs(sa - r.sumA) < 0.5) return { rows, pages: page, total: r.links };
    const maxPage = Math.ceil(r.links / 1000);
    if (page >= maxPage) throw new Error(`مجموع خزامى مش مطابق: ${sd}/${sa} من ${r.sumD}/${r.sumA}`);
    page++; prevFirst = r.first; last = 'صفحة ' + page;
    try {
      await chrome.scripting.executeScript({ target: { tabId }, world: 'MAIN', args: [page], func: (n) => {
        const b = [...document.querySelectorAll('button')].find((e) => (e.getAttribute('aria-label') || e.textContent).trim() === 'صفحة ' + n || e.textContent.trim() === String(n));
        if (b) b.click(); return !!b; } });
    } catch (e) { last = String(e.message || e); }
  }
  throw new Error(`جدول خزامى محمّلش (${last})`);
}

// a whole day → [{link_id, title, donations, amount}]. 1.9.8: the table first; the old chart path only if the table fails.
async function readDay(d) {
  if (await warmOn()) {                                                    // 1.9.12: the warm tab + Khzama's own API (~1.5–2.5 s)
    try { return await kzWarmRead(d); }
    catch (e) { if (e instanceof LoginNeeded) throw e; console.warn('warm read failed, page reader fallback:', e); }
  }
  for (let a = 0; ; a++) {                                                 // 1.9.13 (Dec 13 2026): the Khzama tab vanished mid-read →
    try { return await readDayTab(d); }                                    // reopen a fresh tab and read again, up to 3 tries
    catch (e) {
      if (a >= 2 || !TAB_GONE.test(String(e.message || e))) throw e;
      await kzGoneNote(e); await set({ tabId: null }); await sleep(1200);
    }
  }
}
async function readDayTab(d) {
  const tab = await kzTab();
  try { return await readTable(tab.id, d); }
  catch (e) { if (e instanceof LoginNeeded || TAB_GONE.test(String(e.message || e))) throw e; console.warn('table read failed, chart fallback:', e); }
  const am = await readChart(tab.id, d, 'amount'), dn = await readChart(tab.id, d, 'donations');
  if (am.total !== dn.total) throw new Error('عدد الروابط اتغير في نص السحبة');
  const A = new Map(am.rows), D = new Map(dn.rows), rows = [];
  for (const title of new Set([...A.keys(), ...D.keys()])) {
    const donations = D.get(title) || 0, amount = A.get(title) || 0;
    if (!Number.isInteger(donations)) throw new Error('عدد تبرعات مش رقم صحيح: ' + title.slice(0, 40));
    rows.push({ link_id: null, title, donations, amount });
  }
  const ids = await realIds(tab.id, rows.map((r) => r.title));
  for (const r of rows) r.link_id = ids[r.title] || titleId(r.title);   // fallback only if the search failed
  return { rows, pages: 2, total: am.total };
}

// ───────── the loop ─────────
async function tick(manual = false) {
  const s = await get(null), now = Date.now();
  if (!manual && s.enabled === false) return;
  if (!manual && s.paused === 'login' && now - (s.loginCheckAt || 0) < 10 * MIN) return;
  if (!manual && s.nextTryAt && now < s.nextTryAt) return;
  const { running } = await chrome.storage.session.get('running');
  if (running && now - running < 4 * MIN) return;
  // 1.8.2: while a campaign is in the launch tool or its Khzama links are being added, the extension does campaign work only;
  // the donations read waits (≤ 2 min later) and catches up with the full day on the next tick — nothing is lost.
  if (!manual) { const { ltRunning, linksRunning } = await chrome.storage.session.get(['ltRunning', 'linksRunning']);
    if ((ltRunning && now - ltRunning < 200e3) || (linksRunning && now - linksRunning < 150e3)) return; }
  await chrome.storage.session.set({ running: now });
  await set({ busy: now });
  try {
    await keys();
    const T = today(), Y = addDays(T, -1), mins = riyadh().getUTCHours() * 60 + riyadh().getUTCMinutes();
    // 1.8.5: yesterday gets its final full read on the FIRST tick of the new day, whenever that is (not only 00:00–00:20).
    // Before, if Chrome/the Mac was off at midnight, the last 1–3 hours of every day (after the last read) were never stored.
    const days = s.finalDone !== Y || s.kzWin !== 'riyadh' ? [Y, T] : [T];
    let pushedAt = 0;
    for (const d of days) {
      const t0 = Date.now(); let got;
      try { got = await readDay(d); } catch (e) { await perfNote('kz', Date.now() - t0, 'fail', false); throw e; }
      const { rows, pages } = got;
      await perfNote('kz', Date.now() - t0, got.mode || 'cold');
      if (pushedAt) await sleep(Math.max(0, 31e3 - (Date.now() - pushedAt)));   // server: 1 push / 30 s
      const r = await api('/khzama/push', { date: d, complete: true, rows });
      pushedAt = Date.now();
      if (r.status === 429) continue;                                         // too soon — the next tick sends it
      if (!r.ok) throw new Error(r.error_ar || r.error_en || 'HTTP ' + r.status);
      if (d === Y) await set({ finalDone: Y });
      else await set({ last: { at: Date.now(), date: d, pages, stored: r.stored, deleted: r.deleted } });
    }
    if (days.includes(Y) && (await get('finalDone')).finalDone === Y) await set({ kzWin: 'riyadh' });
    await set({ fails: 0, nextTryAt: 0, paused: null, errorReported: false, loginReported: false, lastError: null });
  } catch (e) {
    if (e instanceof LoginNeeded) {
      await set({ paused: 'login', loginCheckAt: Date.now(), lastError: { at: Date.now(), msg: 'خزامى محتاج تسجيل دخول' } });
      if (!s.loginReported) { await api('/khzama/status', { state: 'login_required', detail: 'login page' }).catch(() => {}); await set({ loginReported: true }); }
    } else {
      const msg = String(e.message || e).slice(0, 250), soft = /tabs cannot be edited|dragging a tab/i.test(msg) || TAB_GONE.test(msg);   // 1.9.13: a vanished tab neither   // 1.9.12: a dragged tab is not a failure
      const fails = soft ? (s.fails || 0) : (s.fails || 0) + 1;
      await set({ fails, nextTryAt: Date.now() + Math.min(16, 2 ** fails - 2) * MIN, lastError: { at: Date.now(), msg } });   // 0, 2, 6, 14, 16 min
      if (fails >= 3 && !s.errorReported && !/مفيش مفتاح/.test(msg)) { await api('/khzama/status', { state: 'error', detail: msg }).catch(() => {}); await set({ errorReported: true }); }
    }
  } finally {
    // 1.9.0 (Dec 3 2026, his request): close the Khzama tab after every read (it was kept pinned between the 2-minute reads)
    try { const { tabId } = await get('tabId'); if (tabId != null) { try { await selfRemove(tabId); } catch { /* closed */ } await set({ tabId: null }); } } catch { /* */ }
    await chrome.storage.session.set({ running: 0 });
    await set({ busy: 0 });
    await pinSweep().catch(() => {});
    await badge();
  }
}

async function badge() {
  const s = await get(['enabled', 'paused', 'fails', 'liveSrc', 'liveOn']);
  const lv = s.liveOn === false ? [] : Object.values(s.liveSrc || {}).filter((x) => x && !x.off);
  const liveLogin = lv.some((x) => x.login), liveFail = lv.some((x) => (x.fails || 0) >= 2);
  const [text, color] = s.enabled === false && s.liveOn === false ? ['off', '#888'] : s.paused === 'login' || liveLogin ? ['دخول', '#d93025'] : s.fails || liveFail ? ['!', '#e37400'] : ['', '#188038'];
  await chrome.action.setBadgeText({ text });
  await chrome.action.setBadgeBackgroundColor({ color });
}

async function ensureAlarm() {
  if (!(await chrome.alarms.get(ALARM))) chrome.alarms.create(ALARM, { periodInMinutes: 2, delayInMinutes: 0.2 });
}

chrome.runtime.onInstalled.addListener(() => { warmOn().then((on) => on ? null : warmClose()).catch(() => {}); ensureAlarm(); liveAlarm(); pinLegacySweep().catch(() => {}); pinSweep().catch(() => {}); });
chrome.runtime.onStartup.addListener(() => { warmOn().then((on) => on ? null : warmClose()).catch(() => {}); ensureAlarm(); liveAlarm(); chrome.storage.session.set({ running: 0, liveRunning: 0 }).then(() => pinSweep()).catch(() => {}); });
chrome.alarms.onAlarm.addListener((a) => { pinSweep().catch(() => {}); if (a.name === ALARM) tick(); if (a.name === LIVE_ALARM) liveTick(false); });
chrome.runtime.onMessage.addListener((m, _s, reply) => {
  if (m?.cmd === 'run') { tick(true).then(() => reply({ ok: true })); return true; }
  if (m?.cmd === 'badge') { badge().then(() => reply({ ok: true })); return true; }
  if (m?.cmd === 'live-run') { liveTick(true).then(() => reply({ ok: true })); return true; }
  // 1.9.12: the warm-window test, through sitebridge.js (GADLYTICS site only)
  if (m?.cmd === 'warm-mode') { set({ warmMode: !!m.on }).then(() => (m.on ? null : warmClose())).then(() => reply({ warmMode: !!m.on })); return true; }
  if (m?.cmd === 'warm-perf') { get(['perf', 'warmMode', 'warmWinId', 'warmTabs']).then((x) => reply({ ...x, version: chrome.runtime.getManifest().version })); return true; }
  if (m?.cmd === 'warm-kz') { tick(true).then(() => get(['perf', 'last', 'lastError'])).then((x) => reply(x)); return true; }
  if (m?.cmd === 'warm-live') { liveTick(true).then(() => get(['perf', 'liveLast'])).then((x) => reply(x)); return true; }
  if (m?.cmd === 'live-site') { liveTick(false).then(() => reply({ ok: true })); return true; }   // sitebridge.js: «تحديث الأرقام» pressed on this Mac
});
ensureAlarm();
liveAlarm();
