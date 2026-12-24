// GADLYTICS · خزامى لحظي — every 2 minutes: load today's Khzama links (1.9.5: the SaaS dashboard's chart view by link, amounts + donations), read the rows the page
// already rendered (reader.js, world MAIN), and POST them to gad-api /khzama/push as a complete snapshot of the day.
// Never touches Khzama cookies or headers and never types anything into Khzama. 1.9.12: in the warm window (warm.js) the signed-in
// page asks Khzama's own links API with its own session — the token is read and used inside that page only, never sent anywhere else.
// links.js is the second job: it registers the affiliate links of campaign builds, one tab of its own per campaign.
// launchtool.js is the third: it runs the Tamkeen launch tool for campaign builds, one tab of its own per campaign.
// live.js is the fourth: «تحديث تلقائي» — TikTok Ads Manager (ديمان + ملبي) and the ديمان backend, read from the page (1.6.0).
importScripts('reader.js', 'warm.js', 'links.js', 'launchtool.js', 'live.js', 'ttc-core.js', 'ttc-shim.js', 'ttcomments.js');   // 1.9.15.3: + TikTok comments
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
// 1.8.4: «T00:00» = Riyadh midnight (a bare date = 03:00 Riyadh). R3: the day's END is D 23:59 (Khzama includes the end minute) — kzDayWindow.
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
// R3 (Dec 16 2026): never while a read of THIS worker is going (in-memory flags — the old «started < 6 min ago» test let it close
// the tabs of a run that was slow or had slept with the Mac → «No tab with id»); and an id leaves the list only once Chrome
// confirms the tab is gone (before, the list was cleared even when Chrome refused to close it → that tab was never closed).
async function pinSweep() {
  const ses = await chrome.storage.session.get(['running', 'liveRunning']);
  const busy = (x) => x && Date.now() - x < 3 * MIN;                         // heartbeats (Khzama lease, live beat), not start times
  const inFlight = () => (KZ_INFLIGHT && Date.now() - KZ_INFLIGHT < 10 * MIN) || (typeof LIVE_INFLIGHT !== 'undefined' && LIVE_INFLIGHT) || (typeof TTC_INFLIGHT !== 'undefined' && TTC_INFLIGHT);
  if (inFlight() || busy(ses.running) || busy(ses.liveRunning)) return;
  const { pinOwned } = await get('pinOwned'), gone = [];
  for (const id of pinOwned || []) {
    if (inFlight()) break;                                                   // 1.9.13: a read may have started since the first check
    try { await selfRemove(id); gone.push(id); }
    catch { try { await chrome.tabs.get(id); } catch { gone.push(id); } }
  }
  if (!gone.length) return;
  await pinEdit((st) => gone.forEach((id) => st.delete(id)));
  const { tabId, liveTabs } = await get(['tabId', 'liveTabs']), m = { ...(liveTabs || {}) };
  for (const [k, v] of Object.entries(m)) if (gone.includes(v && typeof v === 'object' ? v.id : v)) delete m[k];
  await set({ liveTabs: m, liveTabId: null, ...(gone.includes(tabId) ? { tabId: null } : {}) });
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

// ───────── 1.9.14 (Dec 15 2026) — the Khzama read, rebuilt after the «معدل التحويل» column broke it ─────────
// One data source: the links table, 1,000 per page, inside the Riyadh day (reader.js). Totals by column name, rows must add up to
// them exactly, otherwise nothing is pushed. Every failure carries a code (KzErr) + the page shape (no numbers, no titles).
// No chart fallback (100-record cap), no warm/API path (his rule: displayed data only, never Khzama's session or internal API).
class KzErr extends Error { constructor(code, msg, shape) { super(msg || code); this.code = code; this.shape = shape || null; } }
const KZ_CODE_AR = { login: 'محتاج تسجيل دخول', no_table: 'الجدول مظهرش', no_props: 'بيانات الجدول مش موجودة', loading: 'الصفحة لسه بتحمّل',
  no_totals: 'سطر «المجموع» شكله اتغير', cards_mismatch: 'الكروت اللي فوق مش مطابقة للمجموع', filter_mismatch: 'الصفحة مش على اليوم/الحجم المطلوب', sum_mismatch: 'الصفوف مش مطابقة للمجموع',
  tab_gone: 'تابة خزامى اتقفلت', moving: 'الأرقام اتغيرت وإحنا بنقرا الصفحات', stale: 'فيه قراية أحدث اتحفظت', busy: 'فيه حفظ تاني شغال', lease_lost: 'قراية تانية خدت الدور', rate_limited: 'السيرفر قال بدري', push_failed: 'الحفظ فشل', error: 'خطأ' };
// what leaves the Mac in a failure report: no numbers (totals, ids), no URLs/query strings, no emails/phones
const kzScrub = (m) => String(m || '').replace(/https?:\/\/\S+/g, '<url>').replace(/\S+@\S+/g, '<email>').replace(/[0-9٠-٩][0-9٠-٩,.]*/g, '#');
let KZ_INFLIGHT = 0;                                                        // R3: this worker's Khzama read (sync claim)
const LEASE_MS = 90e3;                                                      // a run that stops beating for 90 s is dead (was a fixed 4-min lock)
async function leaseBeat(id) {
  const { runId } = await chrome.storage.session.get('runId');
  if (runId !== id) throw new KzErr('lease_lost', 'قراية تانية خدت الدور');
  await chrome.storage.session.set({ running: Date.now() });
}

// R3: the day is [D 00:00, D+1 00:00) → Khzama D 00:00 → D 23:59 (both ends inclusive there). Built ONLY by kzDayWindow (reader.js).
const tableUrl = (d) => `${KZ2}?${kzQuery(kzDayWindow(d), 1000)}`;
async function readTable(tabId, d, runId) {
  const url = tableUrl(d), win = kzDayWindow(d), wait = loaded(tabId);
  const t = await chrome.tabs.get(tabId);
  if (t.url === url) await chrome.tabs.reload(tabId); else await chrome.tabs.update(tabId, { url });
  await wait;
  const got = new Map(); let page = 1, last = 'no_table', shape = null, prevFirst = null, firstTot = null;
  for (let i = 0; i < 45; i++) {
    await sleep(2000);
    await leaseBeat(runId);
    let r;
    try { [{ result: r }] = await chrome.scripting.executeScript({ target: { tabId }, world: 'MAIN', func: readKhzamaTable }); }
    catch (e) { const m = String(e.message || e); if (TAB_GONE.test(m)) throw new KzErr('tab_gone', m); last = 'error'; continue; }
    if (!r) continue;
    if (r.state === 'login') throw new LoginNeeded('login');
    if (r.state !== 'ok') { last = r.code || r.state; continue; }
    if (r.from !== win.from || r.to !== win.to || r.size !== '1000' || (r.pgSize != null && Number(r.pgSize) !== 1000)) { last = 'filter_mismatch'; continue; }
    if (page > 1 && r.first === prevFirst) continue;                                   // next page not shown yet
    const tot = kzTotals(r);
    if (!tot.ok) { last = tot.code; shape = tot.shape; continue; }                     // the footer may still be rendering
    if (!firstTot) firstTot = tot;
    // (ChatGPT review) the totals must be the SAME on every page BEFORE any match is accepted: a donation landing between page 1 and
    // page N moves the footer → «moving» → readDay starts again from page 1 (≤ 3 times, never forever). Rows of different moments
    // are never mixed into one saved snapshot.
    if (page > 1 && (tot.sumD !== firstTot.sumD || kzH(tot.sumA) !== kzH(firstTot.sumA) || tot.links !== firstTot.links)) throw new KzErr('moving', 'الأرقام اتغيرت أثناء قراية الصفحات');
    for (const [id, title, dn, am] of r.rows) got.set(id, { link_id: id, title, donations: dn, amount: am });
    const rows = [...got.values()];
    const sd = rows.reduce((a, x) => a + x.donations, 0), sh = rows.reduce((a, x) => a + kzH(x.amount), 0);   // halalas, exact integers
    const match = sd === tot.sumD ? kzAmtMatch(sh, tot.sumA, tot.aDec) : null;
    if (match) return { rows, pages: page, total: tot.links, how: tot.how, verify: tot.verify, match, readAt: Date.now() };
    const maxPage = Math.ceil(tot.links / 1000);
    if (page >= maxPage) throw new KzErr('sum_mismatch', `مجموع خزامى مش مطابق: ${sd}/${sh / 100} من ${tot.sumD}/${tot.sumA}`, kzShape(r));
    page++; prevFirst = r.first; last = 'loading';
    try {
      await chrome.scripting.executeScript({ target: { tabId }, world: 'MAIN', args: [page], func: (n) => {
        const b = [...document.querySelectorAll('button')].find((e) => (e.getAttribute('aria-label') || e.textContent).trim() === 'صفحة ' + n || e.textContent.trim() === String(n));
        if (b) b.click(); return !!b; } });
    } catch (e) { last = 'error'; }
  }
  throw new KzErr(last, 'جدول خزامى: ' + (KZ_CODE_AR[last] || last), shape);
}

// a whole day → {rows:[{link_id, title, donations, amount}], …}. The Khzama tab vanished mid-read → a fresh tab, up to 3 tries.
async function readDay(d, runId) {
  for (let a = 0; ; a++) {
    try { const tab = await kzTab(); return await readTable(tab.id, d, runId); }
    catch (e) {
      if (a >= 2 || !(e instanceof KzErr && (e.code === 'tab_gone' || e.code === 'moving'))) throw e;
      if (e.code === 'tab_gone') { await kzGoneNote(e); await set({ tabId: null }); }
      await sleep(1200);
    }
  }
}

// push one day; a 429 (one push per 30 s per key) waits once and tries again — it is never counted as a success
async function kzPush(d, got, runId, rid, rids) {
  for (let a = 0; a < 2; a++) {
    await leaseBeat(runId);                                                  // a run that lost its lease never writes
    const r = await api('/khzama/push', { date: d, complete: true, rows: got.rows, ext: chrome.runtime.getManifest().version, rid: rid || (rids && rids[0]) || null, how: got.how || null, verify: got.verify || null, match: got.match || null, read_at: got.readAt || null, rids: rids || [] });
    if (r.status === 429 && a === 0) { for (let k = 0; k < 4; k++) { await sleep(8e3); await leaseBeat(runId); } continue; }
    if (r.status === 429) throw new KzErr('rate_limited', 'السيرفر قال بدري (push واحد كل 30 ثانية)');
    if (r.status === 409 && r.code === 'busy' && a === 0) { await sleep(3e3); continue; }       // another save is mid-write: wait, once
    if (!r.ok) throw new KzErr(['guard', 'stale', 'busy', 'lease_lost'].includes(r.code) ? r.code : 'push_failed', r.error_ar || r.error_en || 'HTTP ' + r.status);
    return r;
  }
}

// a site request (sys/campreq) answered by THIS read → live-push /kzdone closes it with the result (same «at» only)
async function kzAnswer(req, res) {
  if (!req || !req.at) return;
  try { await liveApi('/kzdone', { req_at: req.at, ...res }); } catch { /* the site times the request out after 3 min anyway */ }
}

// ───────── the loop ─────────
// req = {at} of a site request (sys/campreq) that this run must answer. A request that arrives while a read is going waits in
// session kzReq: the running read answers it if its page was read after the request, otherwise one more read starts right after.
async function tick(manual = false, req = null) {
  const s = await get(null), now = Date.now();
  if (!manual && s.enabled === false) return;
  if (!manual && s.paused === 'login' && now - (s.loginCheckAt || 0) < 10 * MIN) return;
  if (!manual && s.nextTryAt && now < s.nextTryAt) return;
  const ses = await chrome.storage.session.get(['running', 'kzReq']);
  if (ses.running && now - ses.running < LEASE_MS) {
    if (req && req.at && !(ses.kzReq && ses.kzReq.at >= req.at)) await chrome.storage.session.set({ kzReq: req });
    return;
  }
  // 1.8.2: while a campaign is in the launch tool or its Khzama links are being added, the timer read waits (site requests do not)
  if (!manual) { const { ltRunning, linksRunning } = await chrome.storage.session.get(['ltRunning', 'linksRunning']);
    if ((ltRunning && now - ltRunning < 200e3) || (linksRunning && now - linksRunning < 150e3)) return; }
  // R3: claimed synchronously (alarm + site press at the same instant used to both pass the storage check → 2 Khzama tabs)
  if (KZ_INFLIGHT && Date.now() - KZ_INFLIGHT < 10 * MIN) { if (req && req.at) await chrome.storage.session.set({ kzReq: req }); return; }
  KZ_INFLIGHT = Date.now();                                                 // a time, so a stuck flag frees itself after 10 min
  const runId = (crypto.randomUUID && crypto.randomUUID()) || String(now) + Math.random();
  try { await chrome.storage.session.set({ running: now, runId }); } catch (e) { KZ_INFLIGHT = 0; throw e; }
  await set({ busy: now });
  if (!req && ses.kzReq) { req = ses.kzReq; await chrome.storage.session.set({ kzReq: null }); }
  const ver = chrome.runtime.getManifest().version;
  let res = null, readAt = 0, answering = req && req.at ? [req] : [];   // every request this run answers (explicit)
  try {
    await keys();
    const T = today(), Y = addDays(T, -1);
    // today FIRST (what the screen and the alerts need); yesterday's final full read after it, on the first run of the new day
    // (1.8.5) — a failed yesterday never blocks today.
    const t0 = Date.now(); let got;
    try { got = await readDay(T, runId); } catch (e) { await perfNote('kz', Date.now() - t0, 'fail', false); throw e; }
    await perfNote('kz', Date.now() - t0, 'table');
    readAt = got.readAt;
    // (ChatGPT review) the requests this read answers, explicitly: the one it was started for + any that came in while it ran AND
    // before the page was read. Their rids go into the save (gad-api answered[rid]) — that is the proof live-push /kzdone checks.
    const { kzReq: waiting } = await chrome.storage.session.get('kzReq');
    const answers = [req, waiting && waiting.at && waiting.at <= readAt && (!req || waiting.at !== req.at) ? waiting : null].filter((x) => x && x.at);
    if (answers.includes(waiting)) await chrome.storage.session.set({ kzReq: null });
    const rids = answers.map((x) => 'r' + x.at);
    answering = answers;                                                     // set first: a failed save answers them «failed» too
    const r = await kzPush(T, got, runId, rids[0] || null, rids);
    await set({ last: { at: Date.now(), readAt, date: T, pages: got.pages, how: got.how, verify: got.verify, match: got.match, stored: r.stored, deleted: r.deleted, unchanged: !!r.unchanged, rid: req && req.at ? 'r' + req.at : null } });
    res = { state: r.unchanged ? 'unchanged' : 'done', verify: got.verify, match: got.match, read_at: readAt, stored: r.stored || null, ext: ver };
    await set({ fails: 0, nextTryAt: 0, paused: null, errorReported: false, reportedCode: null, loginReported: false, lastError: null });
    if (s.finalDone !== Y || s.kzWin !== 'riyadh') {
      try {
        const gy = await readDay(Y, runId);
        await kzPush(Y, gy, runId, null);
        await set({ finalDone: Y, kzWin: 'riyadh', lastErrorY: null });
      } catch (e) { if (e instanceof LoginNeeded) throw e; await set({ lastErrorY: { at: Date.now(), code: e.code || 'error', msg: String(e.message || e).slice(0, 200) } }); }
    }
  } catch (e) {
    if (e instanceof LoginNeeded) {
      res = { state: 'failed', code: 'login', detail: 'خزامى محتاج تسجيل دخول', ext: ver };
      await set({ paused: 'login', loginCheckAt: Date.now(), lastError: { at: Date.now(), code: 'login', msg: 'خزامى محتاج تسجيل دخول' } });
      if (!s.loginReported) { await api('/khzama/status', { state: 'login_required', detail: 'login page · v' + ver }).catch(() => {}); await set({ loginReported: true }); }
    } else {
      const code = e.code || 'error', msg = String(e.message || e).slice(0, 200), shape = e.shape || null;
      res = { state: 'failed', code, detail: (KZ_CODE_AR[code] || '') + (msg && msg !== code ? ' — ' + kzScrub(msg) : ''), ext: ver };
      const soft = code === 'tab_gone' || code === 'lease_lost' || code === 'stale' || code === 'busy' || /tabs cannot be edited|dragging a tab/i.test(msg);   // not Khzama's fault
      const fails = soft ? (s.fails || 0) : (s.fails || 0) + 1;
      await set({ fails, nextTryAt: Date.now() + Math.min(16, 2 ** fails - 2) * MIN, lastError: { at: Date.now(), code, msg, shape } });   // 0, 2, 6, 14, 16 min
      // 1.9.14: reported on the 2nd failure in a row and again whenever the reason changes (before: once, after 3, then never again)
      if (!soft && fails >= 2 && s.reportedCode !== code && !/مفيش مفتاح/.test(msg)) {
        await api('/khzama/status', { state: 'error', detail: ('v' + ver + ' · ' + code + ' · ' + kzScrub(msg) + (shape ? ' · ' + shape : '')).slice(0, 300) }).catch(() => {});
        await set({ errorReported: true, reportedCode: code });
      }
    }
  } finally {
    // 1.9.0 (Dec 3 2026, his request): close the Khzama tab after every read
    try { const { tabId } = await get('tabId'); if (tabId != null) { try { await selfRemove(tabId); } catch { /* closed */ } await set({ tabId: null }); } } catch { /* */ }
    const { runId: cur } = await chrome.storage.session.get('runId');
    if (cur === runId) await chrome.storage.session.set({ running: 0, runId: null });
    KZ_INFLIGHT = 0;
    await set({ busy: 0 });
    await pinSweep().catch(() => {});
    await badge();
  }
  for (const a of answering) await kzAnswer(a, res);                       // its own request + the ones merged into this save (rid in it)
  // a request that came in AFTER the save (its rid is not in it) is never answered by this read: one more read starts for it
  const { kzReq } = await chrome.storage.session.get('kzReq');
  if (kzReq && kzReq.at) { await chrome.storage.session.set({ kzReq: null }); tick(true, kzReq).catch(() => {}); }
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

chrome.runtime.onInstalled.addListener(() => { ttcAlarm(); warmOn().then((on) => on ? null : warmClose()).catch(() => {}); ensureAlarm(); liveAlarm(); pinLegacySweep().catch(() => {}); pinSweep().catch(() => {}); });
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
