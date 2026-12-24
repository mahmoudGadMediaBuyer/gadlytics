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

// R3 (Dec 16 2026): kzApiDay / kzWarmRead removed — they read Khzama's session token from localStorage and called its internal API.
// That path was already off (never called since 1.9.14); removed so no code in the extension can touch Khzama's session.
