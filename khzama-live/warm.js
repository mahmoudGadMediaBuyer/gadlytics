// GADLYTICS · 1.9.12 (Dec 12 2026, his request «خلي التابات مفتوحة في جروب ومتتقفلش وتعمل ريفريش»): the WARM WINDOW.
// One Chrome window of the extension's own, opened minimized and never focused, keeps one tab per reader page (Khzama, TikTok
// campaigns + ads per client, Apple Ads, Salla, ديمان backend). A run only reloads its tab (or, for Khzama, asks Khzama's own API
// from inside the signed-in page — no reload at all) instead of opening a tab, waiting for a cold load and closing it.
// The window is not the user's: closing it is fine — the next run opens it again. Turned off with storage warmMode=false
// (the old open/read/close path then runs unchanged; it is also the fallback whenever a warm read fails).
// Dec 12 2026, after the test: he chose the OLD open/read/close path (no RAM held by a hidden window) → OFF unless warmMode === true
const warmOn = async () => (await get('warmMode')).warmMode === true;
async function warmClose() {                                                        // off → the warm window (if any) is closed
  const { warmWinId } = await get('warmWinId');
  if (warmWinId != null) { try { await chrome.windows.remove(warmWinId); } catch { /* closed already */ } await set({ warmWinId: null, warmTabs: {}, warmBlank: null }); }
}
let warmQ = Promise.resolve();
function warmSerial(fn) { const r = warmQ.then(fn); warmQ = r.catch(() => {}); return r; }
const warmSoft = (e) => /cannot be edited|dragging|no window with id|no tab with id/i.test(String(e && e.message || e));

async function warmWindow() {
  const { warmWinId } = await get('warmWinId');
  if (warmWinId != null) { try { const w = await chrome.windows.get(warmWinId); if (w) return w.id; } catch { /* closed */ } }
  let w = null, last = null;
  for (let k = 0; k < 6 && !w; k++) {
    if (k) await sleep(1000 * k);
    try { w = await chrome.windows.create({ url: 'about:blank', focused: false, state: 'minimized', type: 'normal' }); } catch (e) { last = e; if (!warmSoft(e)) break; }
  }
  if (!w) throw last || new Error('شباك التحديث مفتحش');
  await set({ warmWinId: w.id, warmTabs: {}, warmBlank: w.tabs && w.tabs[0] ? w.tabs[0].id : null });
  return w.id;
}

// the warm tab for `key`, created on `url` if missing. → the tab, with .fresh = true when it was just created and loaded with url
function warmTab(key, url) {
  return warmSerial(async () => {
    const winId = await warmWindow();
    const { warmTabs, warmBlank } = await get(['warmTabs', 'warmBlank']), m = { ...(warmTabs || {}) };
    if (m[key] != null) { try { const t = await chrome.tabs.get(m[key]); if (t.windowId === winId) return t; } catch { /* closed */ } }
    let t = null;
    for (let k = 0; k < 6 && !t; k++) {
      if (k) await sleep(800 * k);
      try {
        let reuse = null;
        if (warmBlank != null) { try { const b = await chrome.tabs.get(warmBlank); if (b.windowId === winId && (b.url || 'about:blank') === 'about:blank') reuse = b.id; } catch { /* */ } }
        const wait = reuse != null ? loaded(reuse) : null;
        if (reuse != null) { t = await chrome.tabs.update(reuse, { url }); await set({ warmBlank: null }); await wait; }
        else { t = await chrome.tabs.create({ windowId: winId, url, active: false }); await loadedNew(t.id); }
      } catch (e) { if (!warmSoft(e)) throw e; t = null; }
    }
    if (!t) throw new Error('تاب التحديث مفتحش');
    try { await chrome.tabs.update(t.id, { autoDiscardable: false }); } catch { /* */ }
    m[key] = t.id; await set({ warmTabs: m });
    t.fresh = true;
    return t;
  });
}
async function warmForget(key) { const { warmTabs } = await get('warmTabs'); const m = { ...(warmTabs || {}) }; delete m[key]; await set({ warmTabs: m }); }

// ring buffer of read times per source, for the before/after comparison (popup + options page read it)
async function perfNote(key, ms, mode, ok) {
  const { perf } = await get('perf'), p = { ...(perf || {}) }, a = (p[key] || []).slice(-29);
  a.push({ at: Date.now(), ms: Math.round(ms), mode, ok: ok !== false }); p[key] = a; await set({ perf: p });
}

// ───────── Khzama through its own API, inside the signed-in warm tab (world MAIN) ─────────
// The page itself calls POST api.molabi.sa/api/AdminAffiliateLink/search with the session the admin is signed in with; we make
// the same call from the same page (the token never leaves the page). Every page of links is read in parallel and must add up
// to the server's totalCount with no duplicate ids, otherwise the old page reader runs.
async function kzApiDay(d, d2) {
  if (document.querySelector('input[type=password]') || /login|signin/i.test(location.pathname)) return { state: 'login' };
  let tok = null; try { tok = JSON.parse(localStorage['khzama-admin-auth'] || 'null')?.state?.accessToken; } catch { /* */ }
  if (!tok) return { state: 'no-token' };
  const H = { Accept: 'application/json', 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok };
  const one = async (p) => {
    const r = await fetch('https://api.molabi.sa/api/AdminAffiliateLink/search', { method: 'POST', headers: H, body: JSON.stringify({ fromDate: d + 'T00:00', toDate: d2 + 'T00:00', page: p, pageSize: 1000 }) });
    if (r.status === 401 || r.status === 403) { const e = new Error('auth ' + r.status); e.auth = 1; throw e; }
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const j = await r.json(); if (!j || !j.data || !Array.isArray(j.data.data)) throw new Error('شكل الرد اتغير');
    return j.data;
  };
  try {
    const first = await one(1), total = Number(first.totalCount), pages = Math.max(1, Math.ceil(total / 1000));
    const rest = await Promise.all(Array.from({ length: pages - 1 }, (_, i) => one(i + 2)));
    const all = [first, ...rest].flatMap((x) => x.data);
    if (all.length !== total || new Set(all.map((x) => x.id)).size !== total) return { state: 'partial', n: all.length, total };
    const rows = all.filter((r) => Number(r.numberOfDonations) > 0 || Number(r.totalDonationAmount) > 0)
      .map((r) => [String(r.id), String(r.title), Number(r.numberOfDonations) || 0, Number(r.totalDonationAmount) || 0]);
    if (rows.some((r) => !Number.isInteger(r[2]) || !(r[3] >= 0))) return { state: 'error', msg: 'أرقام غريبة' };
    return { state: 'ok', rows, pages, links: total };
  } catch (e) { return { state: e.auth ? 'auth' : 'error', msg: String(e.message || e).slice(0, 160) }; }
}
async function kzWarmRead(d) {
  const t = await warmTab('kz', KZ2);
  for (let a = 0; a < 2; a++) {
    let r = null;
    try { [{ result: r }] = await chrome.scripting.executeScript({ target: { tabId: t.id }, world: 'MAIN', func: kzApiDay, args: [d, addDays(d, 1)] }); }
    catch (e) { if (/no tab with id/i.test(String(e.message || e))) { await warmForget('kz'); throw e; } r = { state: 'error', msg: String(e.message || e) }; }
    if (r && r.state === 'ok') return { rows: r.rows.map(([link_id, title, donations, amount]) => ({ link_id, title, donations, amount })), pages: r.pages, total: r.links, mode: 'warm' };
    if (r && r.state === 'login') throw new LoginNeeded('login');
    if (a === 0) { const w = loaded(t.id); await chrome.tabs.reload(t.id); await w; await sleep(1500); continue; }   // session expired / page half-loaded → the page refreshes itself once
    throw new Error('warm: ' + (r ? r.state + ' ' + (r.msg || '') : 'no result'));
  }
}
