// GADLYTICS · «تحديث تلقائي» (1.6.0, Nov 18 2026; 1.7.0 Nov 29: parallel tabs, instant site trigger, 30 s check; 1.8.0: season mode = warm tabs, Khzama on press, 1-min runs) — the 4th job of the extension, next to Khzama / links / launch tool.
// Every N minutes (5 / 15 / 30 / 60, popup) AND within a minute of the site's «تحديث الأرقام» / «حدّث كل حاجة», it opens
// in ONE pinned tab of its own (never the user's tabs) and READS WHAT THE PAGE ALREADY RENDERED — no platform API, no cookies,
// no storage, no headers, no request hooks — then sends it to the edge function live-push, which merges + rebuilds the numbers:
//   1. TikTok Ads Manager «Ad» tab (/i18n/manage/creative) — ديمان 7267941711098494977 + ملبي 7338783723795595266, today + yesterday:
//      the table's own React props (one row per ad group for Smart+) + the footer total, which must match the rows (else nothing is sent).
//   2. ديمان backend dashboard.dimaan.sa/admin/marketing/statistics — clicks the 4 day tabs (today + 3 back) and reads
//      «الطلبات» (عدد / إجمالي) and «العملاء الجدد» (عملاء جدد / إجمالي طلباتهم). Clicking a day tab only changes what is shown.
// Nothing is typed, nothing is saved on any platform. A login page → that source pauses, badge «دخول», one notification.
//   *. 1.9.3 (Dec 6 2026): Salla read only counts when every order date on the page = the day read (no month totals as today)
//   3. 1.8.6 (Dec 2 2026): ديمان Salla merchant home s.salla.sa — the «ملخص» widget's daily chart (this month): net sales + orders
//      per day, read from the chart's own React props (the Reports pages are closed to this user, the home widget is not).
//   4. 1.9.0 (Dec 3 2026): ديمان Apple Ads «Campaigns» report (Asia/Riyadh, today + yesterday) and TikTok campaign/ad group
//      statuses + budgets from the TikTok rows. Every tab is closed when a run ends.
// AppsFlyer is NOT read here: its widgets only load while the tab is visible.

const LIVE_API = 'https://ibpwudzjwjraqhfdmzet.supabase.co/functions/v1/live-push';
const LIVE_ALARM = 'live-tick';
const LIVE_SOURCES = [
  { id: 'tiktok_dm1n4an', ar: 'تيك توك ديمان', kind: 'tiktok', acc: '7267941711098494977' },
  { id: 'tiktok_3sa3k1k', ar: 'تيك توك ملبي', kind: 'tiktok', acc: '7338783723795595266' },
  { id: 'backend_dm1n4an', ar: 'الباك إند (ديمان)', kind: 'backend' },
  { id: 'salla_dm1n4an', ar: 'سلة (ديمان)', kind: 'salla' },
  { id: 'asa_dm1n4an', ar: 'Apple Ads (ديمان)', kind: 'asa' },
];
const ASA_URL = 'https://app-ads.apple.com/cm/app/19271690/report';
const TT_URL = (acc, d) => `https://ads.tiktok.com/i18n/manage/creative?aadvid=${acc}&st=${d}&et=${d}`;
const TT_CAMP_URL = (acc, d) => `https://ads.tiktok.com/i18n/manage/campaign?aadvid=${acc}&st=${d}&et=${d}`;
const BK_URL = 'https://dashboard.dimaan.sa/admin/marketing/statistics';
const SL_URL = 'https://s.salla.sa/reports';

async function liveApi(path, body) {
  const { apiKey, anonKey } = await keys();
  const r = await fetch(LIVE_API + path, { method: 'POST', body: JSON.stringify(body || {}),
    headers: { 'content-type': 'application/json', Authorization: 'Bearer ' + anonKey, apikey: anonKey, 'x-api-key': apiKey } });
  let j = {}; try { j = await r.json(); } catch { /* */ }
  return { status: r.status, ...j };
}

// ───────── page readers (chrome.scripting.executeScript, world MAIN) — they only read what is on screen ─────────
// 1.9.10 (Dec 11 2026): the creative list's footer no longer shows the day's spend («Total of 889 creatives - -») and the table
// lost its shadow-root scroller, so every TikTok read was «partial (scroller)» since Dec 10 16:57. The CAMPAIGN list still shows
// the account's spend in its footer («Total of 351 campaigns - 1,000.58 SAR»): read that first, then the creative list must add up to it.
async function readTikTokTotal(acc, day) {
  if (/login|passport|signin/i.test(location.pathname) || document.querySelector('input[type=password]')) return { state: 'login' };
  const q = new URLSearchParams(location.search);
  if (!/\/manage\/campaign/.test(location.pathname)) return { state: 'wrong-page', path: location.pathname };
  if (q.get('aadvid') !== acc || q.get('st') !== day || q.get('et') !== day) return { state: 'wrong-page', path: 'params' };
  const root = document.querySelector('[data-testid=campaign-list-main-table]');
  if (!root) return { state: 'not-ready' };
  let f = root[Object.keys(root).find((x) => x.startsWith('__reactFiber'))], p = null;
  for (let j = 0; j < 60 && f; j++, f = f.return) { const mp = f.memoizedProps; if (mp && Array.isArray(mp.dataSource) && Array.isArray(mp.columns)) { p = mp; break; } }
  if (!p || p.loading) return { state: 'not-ready' };
  const t = document.body.innerText.replace(/\s+/g, ' ');
  const m = /Total of [\d,]+ campaigns?\s*(?:-\s*)?([\d,]+\.\d+) ([A-Z]{3})/.exec(t);
  if (!m) { if (/Total of [\d,]+ campaigns?\s*-\s*-/.test(t)) return { state: 'ok', v: 0, cur: null }; return { state: 'not-ready', path: 'total' }; }
  return { state: 'ok', v: Number(m[1].replace(/,/g, '')), cur: m[2] };
}

async function readTikTokPage(acc, day, expect) {
  // 1.9.0: campaign + ad group status / daily budget / bid from the same rows (opt_status "0" = on, "1" = off) → camp_struct
  const ttStruct = (list) => {
    const out = [], seen = new Set(), nb = (v) => { const x = Number(String(v ?? '').replace(/,/g, '')); return isFinite(x) && x > 0 ? x : null; };
    for (const x of list) {
      if (!x || !x.ad_id || !x.campaign_id) continue;
      const cOn = String(x.campaign_opt_status) === '0', aOn = String(x.ad_opt_status) === '0';
      if (x.campaign_opt_status == null || x.ad_opt_status == null) continue;
      if (!seen.has('c' + x.campaign_id)) { seen.add('c' + x.campaign_id); out.push({ level: 'campaign', id: String(x.campaign_id), name: x.campaign_name ?? null, status: cOn ? 'active' : 'paused', daily_budget: nb(x.campaign_budget) }); }
      if (seen.has('a' + x.ad_id)) continue; seen.add('a' + x.ad_id);
      out.push({ level: 'adset', id: String(x.ad_id), parent_id: String(x.campaign_id), name: x.ad_name ?? null, status: cOn && aOn ? 'active' : 'paused',
        daily_budget: nb(x.ad_budget ?? x.budget), bid: nb(x.cpa_bid) ?? nb(x.roas_bid) });
    }
    return out;
  };
  // 1.9.2: one row per ad group (the list can hold several creatives of the same ad group → the server refuses duplicates)
  const byAg = (rs) => { const m = new Map(); for (const r of rs) { const o = m.get(r.adgroup_id); if (!o) m.set(r.adgroup_id, { ...r }); else { o.spend = +(o.spend + r.spend).toFixed(2); o.impressions += r.impressions; o.clicks += r.clicks; } } return [...m.values()]; };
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
  // 1.9.2 (Dec 3 2026): the table only loads ~20 rows at a time (ديمان: 49 ads → 20 in hand, so every read was «partial»).
  // Scroll the table's own scroller (inside its shadow root) until the row count stops growing; works for 500+ ad groups.
  // estimatedCount stays at «first chunk + 1» after more rows load, so a list longer than it counts only once this loop has
  // verified it complete (window.__gadTtOk) — a later call can never accept a list that stopped half way.
  // 1.9.7 (Dec 10 2026): TikTok now lists EVERY creative of the account (ملبي: «Total of 888»), only 20 load at a time and the first
  // row is a «You have N draft ads» line → every read was «partial» since Dec 7/9 and GADLYTICS kept the 11:00 number.
  // The table footer holds the account total spend for the day; when the loaded ads already add up to it, the rest have no
  // spend and the read is complete without scrolling 888 rows.
  const n0 = (s) => Number(String(s ?? '').replace(/,/g, '')) || 0;
  const foot = (() => { const t = document.body.innerText.replace(/\s+/g, ' '), i = t.search(/Total of [\d,]+ /); if (i < 0) return null;
    const m = /^Total of [\d,]+ \S+\s*(?:-\s*)?([\d,]+\.\d+) ([A-Z]{3})/.exec(t.slice(i, i + 300)); return m ? { v: n0(m[1]), cur: m[2] } : null; })()
    || (expect && typeof expect.v === 'number' ? { v: expect.v, cur: expect.cur, ext: true } : null);                 // 1.9.10: total from the campaign list
  const covered = (q) => { if (!q || q.loading || !foot) return false;
    const ads = q.dataSource.filter((x) => x && x.ad_id && x.campaign_id);
    if (ads.some((x) => x.stat_cost === undefined)) return false;
    const s = ads.reduce((a, x) => a + n0(x.stat_cost), 0);
    // the campaign total was read a few seconds earlier and spend only grows → from it, accept a sum at or a little above it
    if (foot.ext) return s >= foot.v - 0.05 - foot.v * 0.001 && s <= foot.v * 1.03 + 1;
    return Math.abs(s - foot.v) <= 0.05 + foot.v * 0.001; };
  const totN = (() => { const lf = [...document.querySelectorAll('*')].find((e) => e.children.length === 0 && /^Total of \d/.test(e.textContent.trim()));
    return lf ? n0((/^Total of ([\d,]+)/.exec(lf.textContent.trim()) || [])[1]) : 0; })();
  const needLoad = (q) => q && !q.loading && !covered(q) && ((typeof q.estimatedCount === 'number' && (q.estimatedCount > q.dataSource.length || (q.dataSource.length > q.estimatedCount && window.__gadTtOk !== location.search + '|' + q.dataSource.length)))
    || (totN && q.dataSource.filter((x) => x && x.ad_id).length < totN));
  if (needLoad(p)) {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const findP = () => { let f = root[Object.keys(root).find((x) => x.startsWith('__reactFiber'))];
      for (let j = 0; j < 60 && f; j++, f = f.return) { const mp = f.memoizedProps; if (mp && Array.isArray(mp.dataSource) && Array.isArray(mp.columns)) return mp; } return null; };
    const w = root.shadowRoot && root.shadowRoot.querySelector('.table__wrapper');
    if (!w) {                                                                         // 1.9.10: no scroller any more → ask the table for the next chunk itself
      for (let i = 0; i < 15; i++) {
        const q = findP(); if (!q) return { state: 'not-ready', path: 'table' };
        p = q; if (covered(p)) break;
        if (!p.loading && typeof p.onHitBottom === 'function') p.onHitBottom();
        await sleep(1200);
      }
      p = findP() || p;
      if (!covered(p)) return { state: 'partial', path: foot ? 'sum' : 'no-total' };
    } else {
    let last = p.dataSource.length, same = 0;
    for (let i = 0; i < 200; i++) {
      // nudge up then back to the bottom — scrolling to the same bottom twice does not ask for the next chunk (tested Dec 3: 20 → 40 → 49)
      w.scrollTop = Math.max(0, w.scrollHeight - w.clientHeight - 400); w.dispatchEvent(new Event('scroll')); await sleep(200);
      w.scrollTop = w.scrollHeight; w.dispatchEvent(new Event('scroll')); await sleep(1000);
      const q = findP(); if (!q) return { state: 'not-ready', path: 'table' };
      p = q;
      if (p.loading) { same = 0; continue; }
      if (covered(p)) break;
      if (p.dataSource.length !== last) { last = p.dataSource.length; same = 0; continue; }
      if (++same >= 5) break;
    }
    // finished only when the page's «Total of N» is reached, or (hidden tab, no footer) the last chunk came back short of 20
    const lf = [...document.querySelectorAll('*')].find((e) => e.children.length === 0 && /^Total of \d/.test(e.textContent.trim()));
    const tot = lf ? Number((/^Total of ([\d,]+)/.exec(lf.textContent.trim()) || [])[1].replace(/,/g, '')) : 0;
    if (!covered(p) && (tot ? p.dataSource.length < tot : p.dataSource.length % 20 === 0)) return { state: 'partial', path: p.dataSource.length + (tot ? ' من ' + tot : '') + ' صف' };
    window.__gadTtOk = location.search + '|' + p.dataSource.length;
    }
  }
  if (needLoad(p)) return { state: 'partial', path: 'list' };
  if (!p || p.loading) return { state: 'not-ready' };
  const n = (s) => Number(String(s ?? '').replace(/,/g, '')) || 0;
  const all = p.dataSource.filter((x) => x && x.ad_id && x.campaign_id);
  if (!all.length) {
    if (/no data|no ads|لا توجد/i.test(document.body.innerText)) return { state: 'ok', rows: [], total: { spend: 0 }, currency: null };
    return { state: 'not-ready' };
  }
  if (all.some((x) => x.stat_cost === undefined)) return { state: 'not-ready', path: 'stats' };            // stats still loading
  if (!covered(p) && typeof p.estimatedCount === 'number' && p.estimatedCount > p.dataSource.length) return { state: 'partial', path: p.dataSource.length + ' من ' + p.estimatedCount + ' صف' };   // (est stays at chunk+1 after a full load)
  const leaf = [...document.querySelectorAll('*')].find((e) => e.children.length === 0 && /^Total of \d/.test(e.textContent.trim()));
  const tn = leaf ? n((/^Total of ([\d,]+)/.exec(leaf.textContent.trim()) || [])[1]) : 0;
  if (!covered(p) && tn && p.dataSource.length < tn) return { state: 'partial', path: p.dataSource.length + ' من ' + tn + ' صف' };
  const rows = byAg(all.filter((x) => n(x.stat_cost) > 0 || n(x.show_cnt) > 0).map((x) => ({
    adgroup_id: String(x.ad_id), adgroup_name: x.ad_name ?? null, ad_name: x.creative_name ?? null,
    campaign_id: String(x.campaign_id), campaign_name: x.campaign_name ?? null,
    spend: n(x.stat_cost), impressions: n(x.show_cnt), clicks: n(x.click_cnt) })));
  const total = rows.reduce((a, r) => ({ spend: +(a.spend + r.spend).toFixed(2), impressions: a.impressions + r.impressions, clicks: a.clicks + r.clicks }), { spend: 0, impressions: 0, clicks: 0 });
  let box = leaf; for (let i = 0; i < 15 && box && !/Spend\s+[\d,.]+\s+[A-Z]{3}/.test(box.innerText); i++) box = box.parentElement;
  const sm = box && /Spend ([\d,.]+) ([A-Z]{3})/.exec(box.innerText.replace(/\s+/g, ' '));
  if (sm && Math.abs(n(sm[1]) - total.spend) > 0.05 + n(sm[1]) * 0.001) return { state: 'partial', path: total.spend.toFixed(2) + ' من ' + n(sm[1]).toFixed(2) };
  const cur = sm ? sm[2] : foot ? foot.cur : ((all.find((x) => x.currency) || {}).currency || 'SAR');
  return { state: 'ok', currency: cur, total, rows, count: all.length, hidden: document.visibilityState === 'hidden', struct: ttStruct(all) };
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

// 1.9.2 (Dec 3 2026): Salla removed the home «ملخص» chart → read s.salla.sa/reports («ملخص عرض المبيعات»). `want` = 'اليوم' | 'بالأمس':
// the page's own date-range presets are clicked (only changes what is shown). A read counts when the range label shows that day
// and two reads 1.5 s apart agree. Revenue = «إجمالي المبيعات (شامل التخفيضات)» (same figure as the old chart: Dec 1 = 305).
async function readSallaPage(want, date) {
  if (/accounts\.salla|\/login/i.test(location.host + location.pathname) || document.querySelector('input[type=password]')) return { state: 'login' };
  if (location.host !== 's.salla.sa' || !/^\/reports/.test(location.pathname)) return { state: 'wrong-page', path: location.host + location.pathname };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), $ = window.jQuery;
  const btn = document.getElementById('report_range'), dp = $ && btn && $(btn).data('daterangepicker');
  if (!dp) return { state: 'not-ready', path: 'range' };
  const M = ['January','February','March','April','May','June','July','August','September','October','November','December'];
  const [y, m, d] = date.split('-').map(Number), lbl = M[m - 1] + ' ' + d + ', ' + y;
  const label = () => btn.textContent.replace(/\s+/g, ' ').trim();
  if (label().indexOf(lbl + ' - ' + lbl) < 0) {
    btn.click(); await sleep(400);
    const li = [...dp.container[0].querySelectorAll('.ranges li')].find((l) => l.dataset.rangeKey === want);
    if (!li) return { state: 'not-ready', path: 'preset' };
    li.click(); window.__gadSlSw = Date.now();
    return { state: 'not-ready', path: 'switch ' + label() };
  }
  if (window.__gadSlSw && Date.now() - window.__gadSlSw < 3000) return { state: 'not-ready', path: 'settling' };
  const grab = () => {
    const t = document.body.innerText.replace(/\s+/g, ' '), k = t.indexOf('(شامل التخفيضات)');
    if (k < 0 || t.indexOf('ملخص عرض المبيعات') < 0) return null;
    const sm = /^ ?(\d[\d,]*(?:\.\d+)?|—)/.exec(t.slice(k + 16));
    const om = /الطلبات (?:آخر تحديث: [^0-9—]*?)?(\d[\d,]*) طلب/.exec(t), none = /الطلبات لا توجد بيانات/.test(t);
    if (!sm) return null;
    const revenue = sm[1] === '—' ? 0 : Number(sm[1].replace(/,/g, ''));
    const orders = om ? Number(om[1].replace(/,/g, '')) : (none && revenue === 0 ? 0 : null);
    if (orders == null || !isFinite(revenue)) return null;
    // 1.9.3 (Dec 6 2026): the page opens on «هذا الشهر» and a background tab redraws late — the label already says the day while the
    // cards still show the month (Dec 6 was stored as 815 = Dec 1–6). The orders card lists each order's date: every date must be `date`.
    const oi = t.indexOf('الطلبات آخر تحديث'), seg0 = oi >= 0 ? t.slice(oi, oi + 600) : '', ek = seg0.indexOf('معدل'), seg = ek > 0 ? seg0.slice(0, ek) : seg0;
    const ds = seg.match(/20\d\d-\d\d-\d\d/g) || [];
    if (ds.some((x) => x !== date) || (orders > 0 && !ds.length)) return null;
    return { orders, revenue };
  };
  const a = grab(); await sleep(1500); const b = grab();
  if (!a || !b || a.orders !== b.orders || a.revenue !== b.revenue || label().indexOf(lbl + ' - ' + lbl) < 0) return { state: 'not-ready', path: 'numbers' };
  return { state: 'ok', date, ...a };
}

// 1.9.0 (Dec 3 2026): ديمان Apple Ads — the «Campaigns» report (Angular web components, cells are the grid's light-DOM children,
// column titles live in its shadow root). `want` = 'Today' | 'Yesterday'. The page itself is set to: reporting time zone
// Asia/Riyadh (clicked once if it shows UTC) and the date preset `want`. A read counts only when it is the same twice 1 s apart,
// at least 3 s after a switch, and the campaign rows add up to the TOTALS row. Spend is USD (the server × 3.75).
async function readAsaPage(want) {
  if (/idmsa\.apple|appleid\.apple|signin|login/i.test(location.host + location.pathname) || document.querySelector('input[type=password]')) return { state: 'login' };
  if (location.host !== 'app-ads.apple.com') return { state: 'wrong-page', path: location.host };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), W = window;
  const leaf = (t) => [...document.querySelectorAll('*')].find((e) => e.children.length === 0 && e.textContent.trim() === t);
  // 1.9.1: textContent, not innerText — in the extension's background tab innerText leaves this line out (1.9.0 failed «not-ready tz»)
  const body = document.body.textContent || '';
  if (!/Reporting time zone is/.test(body)) return { state: 'not-ready', path: 'tz ' + document.visibilityState + ' grid=' + !!document.querySelector('apui-wc-grid') + ' len=' + body.length };
  if (!/Reporting time zone is:?\s*Asia\/Riyadh/.test(body)) {
    const tzm = [/Reporting time zone is:?\s*(UTC|[A-Za-z_]+\/[A-Za-z_]+?)(?=icon|\s|$)/.exec(body)];
    const b = [...document.querySelectorAll('button')].find((x) => /^UTC/.test(x.textContent.trim()));
    if (b) { b.click(); await sleep(500); const o = leaf('Asia/Riyadh'); if (o) o.click(); W.__gadAsaSw = Date.now(); }
    return { state: 'not-ready', path: 'tz ' + ((tzm[0] || [])[1] || '?') };
  }
  const inp = [...document.querySelectorAll('input')].find((i) => /^(Today|Yesterday|Last .*|This .*|Custom|\w{3} \d)/.test(i.value || ''));
  if (!inp) return { state: 'not-ready', path: 'date box' };
  if (inp.value !== want) {
    inp.click(); await sleep(600);
    const o = [...document.querySelectorAll('li, [role=option], a, span, div')].find((e) => e.children.length === 0 && e.textContent.trim() === want);
    if (o) o.click(); W.__gadAsaSw = Date.now();
    return { state: 'not-ready', path: 'date ' + inp.value };
  }
  if (W.__gadAsaSw && Date.now() - W.__gadAsaSw < 3000) return { state: 'not-ready', path: 'settling' };
  const grab = () => {
    const g = document.querySelector('apui-wc-grid.campaigns-grid');
    if (!g || !g.shadowRoot) return null;
    const KNOWN = ['Campaign Name', 'Status', 'Campaign ID', 'Country or Region', 'Daily Budget', 'Ad Placement', 'Spend', 'Avg CPA (Total)', 'Avg CPT', 'Avg CPM',
      'Impressions', 'Taps', 'Installs (Total)', 'TTR', 'CR (Total)', 'CR (Tap-Through)', 'Installs (Tap-Through)', 'Avg CPA (Tap-Through)', 'Installs (View-Through)',
      'New Downloads (Total)', 'Redownloads (Total)', 'Avg CPA', 'Installs', 'Conversion Rate'];
    const hd = [];
    for (const e of g.shadowRoot.querySelectorAll('*')) { const t = e.children.length === 0 ? e.textContent.trim() : ''; if (t && KNOWN.includes(t) && !hd.includes(t)) hd.push(t); }
    const n = hd.length, cells = [...g.children];
    const ix = (h) => hd.indexOf(h), need = ['Campaign Name', 'Campaign ID', 'Spend', 'Impressions', 'Taps', 'Installs (Total)'];
    if (n < 8 || need.some((h) => ix(h) < 0) || !cells.length || cells.length % n) return null;
    const v = (t) => Number(String(t).replace(/[$,\s]/g, ''));
    const rows = [], tot = {};
    for (let i = 0; i < cells.length; i += n) {
      const c = cells.slice(i, i + n).map((e) => e.textContent.replace(/\s+/g, ' ').trim());
      if (cells[i].tagName === 'NEO-TOTALS-CELL' || c[0] === 'TOTALS') { tot.spend = v(c[ix('Spend')]); continue; }
      rows.push({ name: c[ix('Campaign Name')], campaign_id: c[ix('Campaign ID')], spend: v(c[ix('Spend')]), impressions: v(c[ix('Impressions')]), taps: v(c[ix('Taps')]), installs: v(c[ix('Installs (Total)')]) });
    }
    if (!rows.length || !isFinite(tot.spend) || rows.some((r) => ![r.spend, r.impressions, r.taps, r.installs].every(isFinite))) return null;
    return { rows, total: tot };
  };
  const a = grab(); await sleep(1000); const b = grab();
  if (!a || !b || JSON.stringify(a) !== JSON.stringify(b)) return { state: 'not-ready', path: 'grid' };
  const sum = Math.round(a.rows.reduce((x, r) => x + r.spend, 0) * 100) / 100;
  if (Math.abs(sum - a.total.spend) > 0.02) return { state: 'partial', path: sum + '$ من ' + a.total.spend + '$' };
  return { state: 'ok', tz: 'Asia/Riyadh', currency: 'USD', ...a };
}

// ───────── the tab + the loop ─────────
// 1.7.0 (Nov 29 2026): one pinned tab PER SOURCE so the three sources are read at the same time (was one tab, one after the other)
let liveTabQ = Promise.resolve();
async function liveTab(key) {
  const { liveTabs } = await get('liveTabs'), m = { ...(liveTabs || {}) };
  if (m[key] != null) {
    try { const t = await chrome.tabs.get(m[key]); if (t.pinned) return t; } catch { /* closed */ }
  }
  let t = null, last = null;                                                        // 1.9.12: retry while a tab is being dragged
  for (let k = 0; k < 6 && !t; k++) {
    if (k) await new Promise((r) => setTimeout(r, 1000 * k));
    try { t = await chrome.tabs.create({ url: 'about:blank', pinned: true, active: false }); } catch (e) { last = e; if (!/cannot be edited|dragging/i.test(String(e && e.message || e))) throw e; }
  }
  if (!t) throw last;
  await pinAdd(t.id);                                                               // 1.9.4: the id can no longer be lost
  try { await chrome.tabs.update(t.id, { autoDiscardable: false }); } catch { /* */ }
  liveTabQ = liveTabQ.catch(() => {}).then(async () => { const now = (await get('liveTabs')).liveTabs || {}; await set({ liveTabs: { ...now, [key]: t.id } }); });
  await liveTabQ;
  return t;
}
async function liveOpen(url, key) {
  if (await warmOn()) {                                                             // 1.9.12: the warm window — reload, never open/close
    const t = await warmTab(key, url);
    if (t.fresh) return t.id;
    const wait = loaded(t.id);
    if (t.url && t.url.startsWith(url)) await chrome.tabs.reload(t.id); else await chrome.tabs.update(t.id, { url });
    await wait;
    return t.id;
  }
  const t = await liveTab(key), wait = loaded(t.id);
  // season mode (1.8.0): the tab stays on its page between runs — same page → reload (cached app, no blank start); else navigate
  if (t.url && t.url.startsWith(url)) await chrome.tabs.reload(t.id);
  // a tab parked by a tab suspender (Tiny Suspender etc.) or discarded by Chrome is simply loaded again with our URL
  else await chrome.tabs.update(t.id, { url });
  await wait;
  return t.id;
}
async function liveRead(tabId, func, args, tries = 25) {
  let last = 'not-ready', loginHits = 0;                                              // 1.9.11: a login page must persist ~8 s before we believe it
  for (let i = 0; i < tries * 2; i++) {
    await sleep(1000);                                                                // 1.7.0: checks every second (was every 2)
    let r;
    try { [{ result: r }] = await chrome.scripting.executeScript({ target: { tabId }, world: 'MAIN', func, args: args || [] }); } catch (e) { last = String(e.message || e); if (/no tab with id/i.test(last)) break; continue; }   // 1.9.9: tab gone → stop waiting, the caller reopens
    if (!r) continue;
    if (r.state === 'login') { if (++loginHits >= 8) throw new LoginNeeded('login'); last = 'login?'; continue; }
    loginHits = 0;
    if (r.state === 'ok') return r;
    last = r.state + (r.path ? ' ' + r.path : '');
  }
  if (/^partial/.test(last)) throw new Error('الإعلانات اللي بتصرف مش كلها ظاهرة في أول جزء من الجدول (' + last.replace('partial ', '') + ') — مفيش حاجة اتبعتت');
  throw new Error('الصفحة محمّلتش (' + last + ')');
}

// 1.9.9 (Dec 11 2026): the reader tabs were disappearing mid-read («No tab with id») and every Chrome source (TikTok both clients,
// Salla, Apple Ads) failed for days while only the backend (no tab) kept working. Now a vanished tab is reopened and the read
// retried, up to 3 times, instead of failing the whole source.
async function openRead(url, key, func, args, tries) {
  for (let a = 0; ; a++) {
    const tabId = await liveOpen(url, key);
    try { return { tabId, r: await liveRead(tabId, func, args, tries) }; }
    catch (e) {
      if (a >= 2 || !/no tab with id/i.test(String(e.message || e))) throw e;
      const { liveTabs } = await get('liveTabs'), m = { ...(liveTabs || {}) }; delete m[key]; await set({ liveTabs: m }); await warmForget(key);
      await sleep(1500);
    }
  }
}

async function liveSource(src, T, Y, days) {
  const days0 = days;
  if (src.kind === 'tiktok') {
    const out = [];
    for (const d of days || [T, Y]) {
      const { r: tt } = await openRead(TT_CAMP_URL(src.acc, d), src.id + ':camp', readTikTokTotal, [src.acc, d]);   // 1.9.10
      const { r } = await openRead(TT_URL(src.acc, d), src.id, readTikTokPage, [src.acc, d, { v: tt.v, cur: tt.cur }]);
      const res = await liveApi('/tiktok', { account_id: src.acc, date: d, currency: r.currency, total: r.total, rows: r.rows, struct: r.struct || [] });
      if (res.status === 429) { out.push(d + ': بدري'); continue; }
      if (!res.ok) throw new Error((res.error_ar || 'HTTP ' + res.status) + ' (' + d + ')');
      out.push({ date: d, spend: r.total.spend });
    }
    return out;
  }
  if (src.kind === 'asa') {                                                         // 1.9.0: today, then yesterday, in the same tab
    const out = [];
    for (const d of days || [T, Y]) {
      const { r } = await openRead(ASA_URL, src.id, readAsaPage, [d === T ? 'Today' : 'Yesterday'], 30);
      const res = await liveApi('/asa', { date: d, tz: r.tz, currency: r.currency, total: r.total, rows: r.rows });
      if (res.status === 429) { out.push(d + ': بدري'); continue; }
      if (!res.ok) throw new Error((res.error_ar || 'HTTP ' + res.status) + ' (' + d + ')');
      out.push({ date: d, spend_usd: r.total.spend });
    }
    return out;
  }
  if (src.kind === 'salla') {                                                       // 1.9.2: reports page, today (+ yesterday) in one tab
    const days = [];
    for (const d of days0 || [T, Y]) { const { r } = await openRead(SL_URL, src.id, readSallaPage, [d === T ? 'اليوم' : 'بالأمس', d], 25); days.push({ date: d, orders: r.orders, revenue: r.revenue }); }
    const res = await liveApi('/salla', { days });
    if (res.status === 429) return ['بدري'];
    if (!res.ok) throw new Error(res.error_ar || 'HTTP ' + res.status);
    return days;
  }
  const { r } = await openRead(BK_URL, src.id, readBackendPage, [], 20);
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
  const st = { ...(s.liveSrc || {}) }, T = today(), Y = addDays(T, -1), summary = {}, errs = {};
  await set({ liveBusy: Date.now() });
  try {
    await keys();
    { // open the per-source tabs one by one first (parallel creation would race on storage); the old single tab becomes the first one
      const { liveTabs, liveTabId } = await get(['liveTabs', 'liveTabId']);
      if (liveTabId != null && !(liveTabs || {})[LIVE_SOURCES[0].id]) await set({ liveTabs: { ...(liveTabs || {}), [LIVE_SOURCES[0].id]: liveTabId }, liveTabId: null });
      if (!(await warmOn())) for (const src of LIVE_SOURCES) if (!(st[src.id] || {}).off) await liveTab(src.id);
    }
    const inSeason = !!(await get('liveSeason')).liveSeason;
    await Promise.all(LIVE_SOURCES.map(async (src) => {                            // 1.7.0: all sources at once, each in its own tab
      const cur = st[src.id] || {};
      if (cur.off) return;                                                            // turned off in the popup
      if (cur.login && reason === 'timer' && Date.now() - (cur.loginAt || 0) < 15 * MIN) return;
      if ((cur.fails || 0) >= 5 && reason === 'timer' && Date.now() - (cur.errAt || 0) < 60 * MIN) return;   // keeps failing → once an hour
      // a site press needs TODAY fast; yesterday is re-read only if it is older than 30 min (timer runs always read both)
      const skipY = (reason === 'site' || inSeason) && cur.yAt && Date.now() - cur.yAt < 30 * MIN;   // season runs every minute: yesterday every 30 min is enough
      const t0 = Date.now(), mode = (await warmOn()) ? 'warm' : 'cold';
      try {
        const r = await liveSource(src, T, Y, skipY ? [T] : [T, Y]);
        await perfNote(src.id, Date.now() - t0, mode + (skipY ? '' : '+y'));
        st[src.id] = { ...cur, okAt: Date.now(), err: null, login: false, fails: 0, last: r, yAt: skipY ? cur.yAt : Date.now() };
        summary[src.id] = 'ok';
        if (cur.login || (cur.fails || 0) >= 3) await liveApi('/status', { source: src.id, state: 'ok' }).catch(() => {});
      } catch (e) {
        if (e instanceof LoginNeeded) {
          st[src.id] = { ...cur, login: true, loginAt: Date.now(), err: 'محتاج تسجيل دخول', errAt: Date.now() };
          summary[src.id] = 'login';
          if (!cur.login) await liveApi('/status', { source: src.id, state: 'login_required', detail: 'login page' }).catch(() => {});
        } else {
          await perfNote(src.id, Date.now() - t0, mode, false);
          const fails = (cur.fails || 0) + 1, msg = String(e.message || e).slice(0, 220);
          st[src.id] = { ...cur, fails, err: msg, errAt: Date.now() };
          summary[src.id] = 'error: ' + msg; errs[src.id] = msg;            // 1.9.2: the reason travels with the run summary (sys/live_sync run.summary)
          if (fails === 3) await liveApi('/status', { source: src.id, state: 'error', detail: msg }).catch(() => {});
        }
      }
      await set({ liveSrc: st });
    }));
    { const { perf } = await get('perf');                                          // 1.9.12: read times (w=warm, c=cold, !=failed) travel to sys/live_sync for the comparison
      summary._perf = Object.fromEntries(Object.entries(perf || {}).map(([k, a]) => [k, a.slice(-15).map((x) => x.mode[0] + (x.mode.endsWith('+y') ? 'y' : '') + (x.ok ? '' : '!') + x.ms + '@' + new Date(x.at + 3 * 3600e3).toISOString().slice(11, 16))])); }
    await liveApi('/done', { req_at: reqAt || 0, summary, errs, interval_min: s.liveInterval || 5, enabled: s.liveOn !== false }).catch(() => {});
    await set({ liveLast: { at: Date.now(), reason, summary } });
  } catch (e) {
    await set({ liveLast: { at: Date.now(), reason, error: String(e.message || e).slice(0, 200) } });
  } finally {
    // 1.9.0 (Dec 3 2026, his request): every source tab is CLOSED when the run ends — season mode too (was: parked on about:blank / kept warm)
    try { const { liveTabs, liveTabId } = await get(['liveTabs', 'liveTabId']);
      for (const id of [...Object.values(liveTabs || {}), liveTabId].filter((x) => x != null)) { try { await chrome.tabs.remove(id); } catch { /* closed */ } }
      await set({ liveTabs: {}, liveTabId: null }); } catch { /* */ }
    await chrome.storage.session.set({ liveRunning: 0 });
    await set({ liveBusy: 0 });
    await pinSweep().catch(() => {});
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
  // 1.9.12 (Dec 12 2026): in season the Khzama donations are read every minute too (its own alarm stays 2 min outside season)
  if (season) { const k = await get(['last', 'busy']); if (!(k.busy && Date.now() - k.busy < 4 * MIN) && (!k.last || Date.now() - k.last.at >= 55e3)) tick(false).catch(() => {}); }
  if (s.liveOn === false && !force) return;
  const every = (season ? 1 : (s.liveInterval || 5)) * MIN;                       // season: every minute
  if (force || !s.liveLast || Date.now() - s.liveLast.at >= every - 20e3) return liveRun(force ? 'manual' : 'timer', 0);
}

async function liveAlarm() {
  // 1.7.0: every 30 s (Chrome's minimum) so a press from the phone is picked up within half a minute; a press on this Mac is instant (sitebridge.js)
  const a = await chrome.alarms.get(LIVE_ALARM);
  if (!a || a.periodInMinutes !== 0.5) chrome.alarms.create(LIVE_ALARM, { periodInMinutes: 0.5, delayInMinutes: 0.1 });
}
