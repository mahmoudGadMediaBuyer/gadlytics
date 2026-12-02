// GADLYTICS · «تحديث تلقائي» (1.6.0, Nov 18 2026; 1.7.0 Nov 29: parallel tabs, instant site trigger, 30 s check; 1.8.0: season mode = warm tabs, Khzama on press, 1-min runs) — the 4th job of the extension, next to Khzama / links / launch tool.
// Every N minutes (5 / 15 / 30 / 60, popup) AND within a minute of the site's «تحديث الأرقام» / «حدّث كل حاجة», it opens
// in ONE pinned tab of its own (never the user's tabs) and READS WHAT THE PAGE ALREADY RENDERED — no platform API, no cookies,
// no storage, no headers, no request hooks — then sends it to the edge function live-push, which merges + rebuilds the numbers:
//   1. TikTok Ads Manager «Ad» tab (/i18n/manage/creative) — ديمان 7267941711098494977 + ملبي 7338783723795595266, today + yesterday:
//      the table's own React props (one row per ad group for Smart+) + the footer total, which must match the rows (else nothing is sent).
//   2. ديمان backend dashboard.dimaan.sa/admin/marketing/statistics — clicks the 4 day tabs (today + 3 back) and reads
//      «الطلبات» (عدد / إجمالي) and «العملاء الجدد» (عملاء جدد / إجمالي طلباتهم). Clicking a day tab only changes what is shown.
// Nothing is typed, nothing is saved on any platform. A login page → that source pauses, badge «دخول», one notification.
//   3. 1.8.6 (Dec 2 2026): ديمان Salla merchant home s.salla.sa — the «ملخص» widget's daily chart (this month): net sales + orders
//      per day, read from the chart's own React props (the Reports pages are closed to this user, the home widget is not).
// AppsFlyer is NOT read here: its widgets only load while the tab is visible.

const LIVE_API = 'https://ibpwudzjwjraqhfdmzet.supabase.co/functions/v1/live-push';
const LIVE_ALARM = 'live-tick';
const LIVE_SOURCES = [
  { id: 'tiktok_dm1n4an', ar: 'تيك توك ديمان', kind: 'tiktok', acc: '7267941711098494977' },
  { id: 'tiktok_3sa3k1k', ar: 'تيك توك ملبي', kind: 'tiktok', acc: '7338783723795595266' },
  { id: 'backend_dm1n4an', ar: 'الباك إند (ديمان)', kind: 'backend' },
  { id: 'salla_dm1n4an', ar: 'سلة (ديمان)', kind: 'salla' },
];
const TT_URL = (acc, d) => `https://ads.tiktok.com/i18n/manage/creative?aadvid=${acc}&st=${d}&et=${d}`;
const BK_URL = 'https://dashboard.dimaan.sa/admin/marketing/statistics';
const SL_URL = 'https://s.salla.sa/';

async function liveApi(path, body) {
  const { apiKey, anonKey } = await keys();
  const r = await fetch(LIVE_API + path, { method: 'POST', body: JSON.stringify(body || {}),
    headers: { 'content-type': 'application/json', Authorization: 'Bearer ' + anonKey, apikey: anonKey, 'x-api-key': apiKey } });
  let j = {}; try { j = await r.json(); } catch { /* */ }
  return { status: r.status, ...j };
}

// ───────── page readers (chrome.scripting.executeScript, world MAIN) — they only read what is on screen ─────────
function readTikTokPage(acc, day) {
  if (/login|passport|signin/i.test(location.pathname) || document.querySelector('input[type=password]')) return { state: 'login' };
  const q = new URLSearchParams(location.search);
  if (!/\/manage\/creative/.test(location.pathname)) return { state: 'wrong-page', path: location.pathname };
  if (q.get('aadvid') !== acc || q.get('st') !== day || q.get('et') !== day) return { state: 'wrong-page', path: 'params' };
  // the table component: walk up from a rendered name cell to the props that hold dataSource + columns
  let p = null;
  const root = document.querySelector('[data-testid=campaign-list-main-table]');
  if (!root) return { state: 'not-ready' };
  // the table's own element carries the fiber (works in a hidden tab too, where no row cells are rendered)
  const cells = [root, ...[...root.querySelectorAll('*')].filter((e) => e.children.length === 0 && /\S/.test(e.textContent)).slice(0, 300)];
  for (const el of cells) {
    let n = el; while (n && !Object.keys(n).some((x) => x.startsWith('__reactFiber'))) n = n.parentElement;
    if (!n) continue;
    let f = n[Object.keys(n).find((x) => x.startsWith('__reactFiber'))];
    for (let j = 0; j < 60 && f; j++, f = f.return) { const mp = f.memoizedProps; if (mp && Array.isArray(mp.dataSource) && Array.isArray(mp.columns)) { p = mp; break; } }
    if (p) break;
  }
  // the footer «Total of N …  Spend 774.75 SAR … Impressions 62,693 … Clicks (destination) 337»
  const leaf = [...document.querySelectorAll('*')].find((e) => e.children.length === 0 && /^Total of \d/.test(e.textContent.trim()));
  if (!leaf) {
    if (/no data|no ads|لا توجد/i.test(document.body.innerText) && p && !p.dataSource.some((x) => x.ad_id)) return { state: 'ok', rows: [], total: { spend: 0 }, currency: null };
    // background (hidden) tab: TikTok renders no rows and no footer, but the table props hold the data.
    // Accept only when every row is loaded (estimatedCount == rows in hand) and every stat has arrived.
    if (p && !p.loading && document.visibilityState === 'hidden') {
      const n0 = (s) => Number(String(s ?? '').replace(/,/g, '')) || 0;
      const all0 = p.dataSource.filter((x) => x && x.ad_id && x.campaign_id);
      if (!all0.length || all0.some((x) => x.stat_cost === undefined)) return { state: 'not-ready' };
      if (typeof p.estimatedCount === 'number' && p.estimatedCount > p.dataSource.length) return { state: 'partial', path: p.dataSource.length + ' من ' + p.estimatedCount + ' صف' };
      // estimatedCount is only the loaded chunk (ملبي: 21 with 874 ads). When the chunk is full (≥ 20 ads), accept only if
      // its last 5 ads delivered nothing — the list puts delivering ads first, so a delivering tail means more may be below.
      if (all0.length >= 20 && all0.slice(-5).some((x) => n0(x.stat_cost) > 0 || n0(x.show_cnt) > 0)) return { state: 'partial', path: 'آخر الصفوف المحمّلة فيها صرف' };
      const rows0 = all0.filter((x) => n0(x.stat_cost) > 0 || n0(x.show_cnt) > 0).map((x) => ({
        adgroup_id: String(x.ad_id), adgroup_name: x.ad_name ?? null, ad_name: x.creative_name ?? null,
        campaign_id: String(x.campaign_id), campaign_name: x.campaign_name ?? null,
        spend: n0(x.stat_cost), impressions: n0(x.show_cnt), clicks: n0(x.click_cnt) }));
      const t0 = rows0.reduce((a, r) => ({ spend: +(a.spend + r.spend).toFixed(2), impressions: a.impressions + r.impressions, clicks: a.clicks + r.clicks }), { spend: 0, impressions: 0, clicks: 0 });
      const cur = (all0.find((x) => x.currency) || {}).currency || 'SAR';
      return { state: 'ok', currency: cur, total: t0, rows: rows0, count: all0.length, hidden: true };
    }
    return { state: 'not-ready' };
  }
  let box = leaf; for (let i = 0; i < 15 && box && !/Spend\s+[\d,.]+\s+[A-Z]{3}/.test(box.innerText); i++) box = box.parentElement;
  if (!box) return { state: 'not-ready' };
  const ft = box.innerText.replace(/\s+/g, ' ');
  const sm = /Spend ([\d,.]+) ([A-Z]{3})/.exec(ft), im = /Impressions ([\d,.]+)/.exec(ft), cm = /Clicks(?: \(destination\))? ([\d,.]+)/.exec(ft);
  if (!sm || !p || p.loading) return { state: 'not-ready' };
  const n = (s) => Number(String(s ?? '').replace(/,/g, '')) || 0;
  const all = p.dataSource.filter((x) => x && x.ad_id && x.campaign_id);
  if (all.some((x) => x.stat_cost === undefined)) return { state: 'not-ready' };       // stats still loading
  const rows = all.filter((x) => n(x.stat_cost) > 0 || n(x.show_cnt) > 0).map((x) => ({
    adgroup_id: String(x.ad_id), adgroup_name: x.ad_name ?? null, ad_name: x.creative_name ?? null,
    campaign_id: String(x.campaign_id), campaign_name: x.campaign_name ?? null,
    spend: n(x.stat_cost), impressions: n(x.show_cnt), clicks: n(x.click_cnt) }));
  const total = { spend: n(sm[1]), impressions: n(im && im[1]), clicks: n(cm && cm[1]) }, sum = rows.reduce((a, r) => a + r.spend, 0);
  // the table loads its rows in chunks: when the spending ads are not all in the loaded chunk, the footer total is bigger → don't send
  if (Math.abs(total.spend - sum) > 0.05 + total.spend * 0.001) return { state: 'partial', path: sum.toFixed(2) + ' من ' + total.spend.toFixed(2) };
  return { state: 'ok', currency: sm[2], total, rows, count: all.length };
}

// clicks each day tab (today + 3 back) and reads the two cards; a value is accepted only when two reads 700 ms apart agree
async function readBackendPage() {
  if (/login|signin/i.test(location.pathname) || document.querySelector('input[type=password]')) return { state: 'login' };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const tabs = () => [...document.querySelectorAll('[role=tab]')].filter((e) => /\d{1,2}\/\d{1,2}/.test(e.innerText));
  if (tabs().length < 1) return { state: 'not-ready' };
  const num = (s) => Number(String(s).replace(/[,\s]/g, '').replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
  const grab = () => {
    const t = (document.querySelector('main') || document.body).innerText;
    const pick = (re) => { const m = re.exec(t); return m ? num(m[1]) : NaN; };
    return { orders: pick(/عدد الطلبات\s*\n\s*([\d,٠-٩]+)/), revenue: pick(/إجمالي الطلبات\s*\n\s*([\d,.٠-٩]+)/),
      new_customers: pick(/عملاء جدد\s*\n\s*([\d,٠-٩]+)/), new_customer_revenue: pick(/إجمالي طلباتهم\s*\n\s*([\d,.٠-٩]+)/) };
  };
  const out = [];
  const year = new Date(Date.now() + 3 * 3600e3).getUTCFullYear(), month = new Date(Date.now() + 3 * 3600e3).getUTCMonth() + 1;
  for (let i = 0; i < Math.min(4, tabs().length); i++) {
    const b = tabs()[i], m = /(\d{1,2})\/(\d{1,2})/.exec(b.innerText);
    const dd = +m[1], mm = +m[2], yy = mm > month ? year - 1 : year;                    // 31/12 seen on 2 Jan → last year
    const date = `${yy}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
    if (b.getAttribute('aria-selected') !== 'true') b.click();
    let ok = null;
    for (let k = 0; k < 20 && !ok; k++) {
      await sleep(500);
      if (tabs()[i].getAttribute('aria-selected') !== 'true') continue;
      const a = grab(); await sleep(700); const c = grab();
      if (Object.values(a).every((v) => isFinite(v)) && JSON.stringify(a) === JSON.stringify(c)) ok = a;
    }
    if (!ok) return { state: 'not-ready', at: date };
    out.push({ date, ...ok });
  }
  if (tabs()[0].getAttribute('aria-selected') !== 'true') tabs()[0].click();          // leave it on «اليوم»
  return { state: 'ok', days: out };
}

// Salla merchant home: the «ملخص <الشهر>» widget (data-testid home-widget-summary) draws a Highcharts column per day of this
// month; its React props hold {x: UTC-midnight ms, originalPrimary: net sales, originalSecondary: orders, isCurrentPeriod}.
// Returns today + up to 3 days back that are in this month (earlier days were read on their own days).
function readSallaPage() {
  if (/accounts\.salla|\/login/i.test(location.host + location.pathname) || document.querySelector('input[type=password]')) return { state: 'login' };
  if (location.host !== 's.salla.sa') return { state: 'wrong-page', path: location.host };
  const w = document.querySelector('[data-testid="home-widget-summary"]');
  const svg = w && w.querySelector('svg.highcharts-root');
  if (!svg) return { state: 'not-ready' };
  let n = svg; const fk = (x) => Object.keys(x).find((k) => k.startsWith('__reactFiber'));
  while (n && !fk(n)) n = n.parentElement;
  if (!n) return { state: 'not-ready' };
  let f = n[fk(n)], opt = null;
  for (let i = 0; i < 30 && f && !opt; i++, f = f.return) { const p = f.memoizedProps; if (p && p.options && Array.isArray(p.options.series)) opt = p.options; }
  const pts = opt && opt.series[0] && Array.isArray(opt.series[0].data) ? opt.series[0].data : null;
  if (!pts || !pts.length) return { state: 'not-ready' };
  const xs = pts.map((p) => p.x).sort((a, b) => a - b);
  if (xs.length > 1 && xs.some((x, i) => i && x - xs[i - 1] !== 864e5)) {                 // «شهري» is showing → switch to «يومي»
    const d = [...w.querySelectorAll('*')].find((e) => e.children.length === 0 && e.textContent.trim() === 'يومي'); if (d) d.click();
    return { state: 'not-ready', path: 'daily' };
  }
  const T = new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);
  const all = pts.map((p) => ({ date: new Date(p.x).toISOString().slice(0, 10), orders: Number(p.originalSecondary), revenue: Number(p.originalPrimary), cur: !!p.isCurrentPeriod }));
  if (all.some((d) => !isFinite(d.orders) || !isFinite(d.revenue) || d.orders < 0 || d.revenue < 0)) return { state: 'not-ready', path: 'numbers' };
  const cur = all.find((d) => d.cur);
  if (!cur || cur.date !== T) return { state: 'not-ready', path: 'today ' + (cur && cur.date) };
  const back = new Date(Date.parse(T + 'T00:00:00Z') - 3 * 864e5).toISOString().slice(0, 10);
  const days = all.filter((d) => d.date <= T && d.date >= back).sort((a, b) => (a.date < b.date ? 1 : -1)).map(({ date, orders, revenue }) => ({ date, orders, revenue }));
  return { state: 'ok', days };
}

// ───────── the tab + the loop ─────────
// 1.7.0 (Nov 29 2026): one pinned tab PER SOURCE so the three sources are read at the same time (was one tab, one after the other)
async function liveTab(key) {
  const { liveTabs } = await get('liveTabs'), m = { ...(liveTabs || {}) };
  if (m[key] != null) {
    try { const t = await chrome.tabs.get(m[key]); if (t.pinned) return t; } catch { /* closed */ }
  }
  const t = await chrome.tabs.create({ url: 'about:blank', pinned: true, active: false });
  try { await chrome.tabs.update(t.id, { autoDiscardable: false }); } catch { /* */ }
  const now = (await get('liveTabs')).liveTabs || {};
  await set({ liveTabs: { ...now, [key]: t.id } });
  return t;
}
async function liveOpen(url, key) {
  const t = await liveTab(key), wait = loaded(t.id);
  // season mode (1.8.0): the tab stays on its page between runs — same page → reload (cached app, no blank start); else navigate
  if (t.url && t.url.startsWith(url) && (await get('liveSeason')).liveSeason) await chrome.tabs.reload(t.id);
  // a tab parked by a tab suspender (Tiny Suspender etc.) or discarded by Chrome is simply loaded again with our URL
  else await chrome.tabs.update(t.id, { url });
  await wait;
  return t.id;
}
async function liveRead(tabId, func, args, tries = 25) {
  let last = 'not-ready';
  for (let i = 0; i < tries * 2; i++) {
    await sleep(1000);                                                                // 1.7.0: checks every second (was every 2)
    let r;
    try { [{ result: r }] = await chrome.scripting.executeScript({ target: { tabId }, world: 'MAIN', func, args: args || [] }); } catch (e) { last = String(e.message || e); continue; }
    if (!r) continue;
    if (r.state === 'login') throw new LoginNeeded('login');
    if (r.state === 'ok') return r;
    last = r.state + (r.path ? ' ' + r.path : '');
  }
  if (/^partial/.test(last)) throw new Error('الإعلانات اللي بتصرف مش كلها ظاهرة في أول جزء من الجدول (' + last.replace('partial ', '') + ') — مفيش حاجة اتبعتت');
  throw new Error('الصفحة محمّلتش (' + last + ')');
}

async function liveSource(src, T, Y, days) {
  if (src.kind === 'tiktok') {
    const out = [];
    for (const d of days || [T, Y]) {
      const tabId = await liveOpen(TT_URL(src.acc, d), src.id);
      const r = await liveRead(tabId, readTikTokPage, [src.acc, d]);
      const res = await liveApi('/tiktok', { account_id: src.acc, date: d, currency: r.currency, total: r.total, rows: r.rows });
      if (res.status === 429) { out.push(d + ': بدري'); continue; }
      if (!res.ok) throw new Error((res.error_ar || 'HTTP ' + res.status) + ' (' + d + ')');
      out.push({ date: d, spend: r.total.spend });
    }
    return out;
  }
  if (src.kind === 'salla') {
    const tabId = await liveOpen(SL_URL, src.id);
    const r = await liveRead(tabId, readSallaPage, [], 25);
    const res = await liveApi('/salla', { days: r.days });
    if (res.status === 429) return ['بدري'];
    if (!res.ok) throw new Error(res.error_ar || 'HTTP ' + res.status);
    return r.days;
  }
  const tabId = await liveOpen(BK_URL, src.id);
  const r = await liveRead(tabId, readBackendPage, [], 20);
  const res = await liveApi('/backend', { days: r.days });
  if (res.status === 429) return ['بدري'];
  if (!res.ok) throw new Error(res.error_ar || 'HTTP ' + res.status);
  return r.days;
}

async function liveRun(reason, reqAt) {
  const { liveRunning } = await chrome.storage.session.get('liveRunning');
  if (liveRunning && Date.now() - liveRunning < 6 * MIN) {                          // a run is going: run again right after it (site request)
    if (reason === 'site') await chrome.storage.session.set({ liveAgain: reqAt || 1 });
    return;
  }
  await chrome.storage.session.set({ liveRunning: Date.now() });
  const s = await get(['liveSrc', 'liveInterval', 'liveOn']);
  const st = { ...(s.liveSrc || {}) }, T = today(), Y = addDays(T, -1), summary = {};
  await set({ liveBusy: Date.now() });
  try {
    await keys();
    { // open the per-source tabs one by one first (parallel creation would race on storage); the old single tab becomes the first one
      const { liveTabs, liveTabId } = await get(['liveTabs', 'liveTabId']);
      if (liveTabId != null && !(liveTabs || {})[LIVE_SOURCES[0].id]) await set({ liveTabs: { ...(liveTabs || {}), [LIVE_SOURCES[0].id]: liveTabId }, liveTabId: null });
      for (const src of LIVE_SOURCES) if (!(st[src.id] || {}).off) await liveTab(src.id);
    }
    const inSeason = !!(await get('liveSeason')).liveSeason;
    await Promise.all(LIVE_SOURCES.map(async (src) => {                            // 1.7.0: all sources at once, each in its own tab
      const cur = st[src.id] || {};
      if (cur.off) return;                                                            // turned off in the popup
      if (cur.login && reason === 'timer' && Date.now() - (cur.loginAt || 0) < 15 * MIN) return;
      if ((cur.fails || 0) >= 5 && reason === 'timer' && Date.now() - (cur.errAt || 0) < 60 * MIN) return;   // keeps failing → once an hour
      // a site press needs TODAY fast; yesterday is re-read only if it is older than 30 min (timer runs always read both)
      const skipY = (reason === 'site' || inSeason) && cur.yAt && Date.now() - cur.yAt < 30 * MIN;   // season runs every minute: yesterday every 30 min is enough
      try {
        const r = await liveSource(src, T, Y, skipY ? [T] : [T, Y]);
        st[src.id] = { ...cur, okAt: Date.now(), err: null, login: false, fails: 0, last: r, yAt: skipY ? cur.yAt : Date.now() };
        summary[src.id] = 'ok';
        if (cur.login || (cur.fails || 0) >= 3) await liveApi('/status', { source: src.id, state: 'ok' }).catch(() => {});
      } catch (e) {
        if (e instanceof LoginNeeded) {
          st[src.id] = { ...cur, login: true, loginAt: Date.now(), err: 'محتاج تسجيل دخول' };
          summary[src.id] = 'login';
          if (!cur.login) await liveApi('/status', { source: src.id, state: 'login_required', detail: 'login page' }).catch(() => {});
        } else {
          const fails = (cur.fails || 0) + 1, msg = String(e.message || e).slice(0, 220);
          st[src.id] = { ...cur, fails, err: msg, errAt: Date.now() };
          summary[src.id] = 'error';
          if (fails === 3) await liveApi('/status', { source: src.id, state: 'error', detail: msg }).catch(() => {});
        }
      }
      await set({ liveSrc: st });
    }));
    await liveApi('/done', { req_at: reqAt || 0, summary, interval_min: s.liveInterval || 5, enabled: s.liveOn !== false }).catch(() => {});
    await set({ liveLast: { at: Date.now(), reason, summary } });
  } catch (e) {
    await set({ liveLast: { at: Date.now(), reason, error: String(e.message || e).slice(0, 200) } });
  } finally {
    // park the tab on a blank page so it uses no memory between runs — except in season mode (tabs stay warm)
    if (!(await get('liveSeason')).liveSeason) try { const { liveTabs, liveTabId } = await get(['liveTabs', 'liveTabId']);
      for (const id of [...Object.values(liveTabs || {}), liveTabId].filter((x) => x != null)) { try { await chrome.tabs.update(id, { url: 'about:blank' }); } catch { /* closed */ } } } catch { /* */ }
    await chrome.storage.session.set({ liveRunning: 0 });
    await set({ liveBusy: 0 });
    await badge();
    const { liveAgain } = await chrome.storage.session.get('liveAgain');
    if (liveAgain) { await chrome.storage.session.set({ liveAgain: 0 }); liveRun('site', liveAgain > 1 ? liveAgain : 0); }
  }
}

// every minute: is a run due (interval) or did the site ask for one (sys/campreq / sys/pullreq newer than what we saw)?
async function liveTick(force) {
  const s = await get(['liveOn', 'liveInterval', 'liveLast', 'liveReqSeen', 'apiKey']);
  if (!s.apiKey) return;
  // 1.8.2 (Nov 30 2026): campaigns first. While the launch tool or the Khzama-links worker is running a campaign, the heavy
  // TikTok Ads Manager / backend pages are NOT loaded (since 1.6.0 they loaded every 5 min, since 1.7.0 three at once, and the
  // launch tool's form started timing out). A site request is not marked seen, so it runs right after the campaign step.
  if (!force) { const { ltRunning, linksRunning } = await chrome.storage.session.get(['ltRunning', 'linksRunning']), n = Date.now();
    if ((ltRunning && n - ltRunning < 200e3) || (linksRunning && n - linksRunning < 150e3)) return; }
  let req = null;
  try { req = await liveApi('/req'); } catch { /* offline: the timer still decides */ }
  // 1.8.0 season mode (docs config/season via /req): warm tabs, Khzama on every site press, a run every minute
  const season = !!(req && req.ok && req.season);
  if (req && req.ok && season !== !!(await get('liveSeason')).liveSeason) await set({ liveSeason: season });
  const seen = s.liveReqSeen || 0;
  const asked = req && req.ok ? [req.campreq, req.pullreq].filter((x) => x && x.at > seen && Date.now() - x.at < 30 * MIN) : [];
  if (asked.length) {
    const newest = Math.max(...asked.map((x) => x.at));
    await set({ liveReqSeen: newest });
    const camp = req.campreq && req.campreq.at === newest && req.campreq.status === 'pending' ? req.campreq.at : 0;
    if (season) tick(true).catch(() => {});                                       // season: Khzama donations now too, not at its next 2-min tick
    if (s.liveOn !== false || force) return liveRun('site', camp);
  }
  if (s.liveOn === false && !force) return;
  const every = (season ? 1 : (s.liveInterval || 5)) * MIN;                       // season: every minute
  if (force || !s.liveLast || Date.now() - s.liveLast.at >= every - 20e3) return liveRun(force ? 'manual' : 'timer', 0);
}

async function liveAlarm() {
  // 1.7.0: every 30 s (Chrome's minimum) so a press from the phone is picked up within half a minute; a press on this Mac is instant (sitebridge.js)
  const a = await chrome.alarms.get(LIVE_ALARM);
  if (!a || a.periodInMinutes !== 0.5) chrome.alarms.create(LIVE_ALARM, { periodInMinutes: 0.5, delayInMinutes: 0.1 });
}
