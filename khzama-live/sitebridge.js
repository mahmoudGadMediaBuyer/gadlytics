// GADLYTICS · 1.7.0 — runs on the GADLYTICS site only. When «تحديث الأرقام» is pressed in this Chrome, the site posts
// {gadlytics:'live-req'}; this forwards it to the extension so TikTok/backend start at once instead of at the next check.
// It reads nothing from the page and sends nothing anywhere except that one message to its own extension.
window.addEventListener('message', (e) => {
  if (e.source !== window || e.origin !== location.origin) return;
  if (!e.data || e.data.gadlytics !== 'live-req') return;
  // the site writes sys/campreq first; give the server a second so /req already sees it
  setTimeout(() => { try { chrome.runtime.sendMessage({ cmd: 'live-site' }); } catch { /* extension reloaded */ } }, 1200);
});
// 1.9.12 (Dec 12 2026): the warm-window test — the site (only this origin) can switch warm/old mode, start a Khzama or live read,
// and read back the read times. Nothing else; the reply goes to this same page only.
window.addEventListener('message', (e) => {
  if (e.source !== window || e.origin !== location.origin || !e.data) return;
  const g = e.data.gadlytics, ok = { 'warm-mode': 1, 'warm-perf': 1, 'warm-kz': 1, 'warm-live': 1 };
  if (!ok[g]) return;
  try { chrome.runtime.sendMessage({ cmd: g, on: e.data.on }, (r) => window.postMessage({ gadlytics: g + '-res', r: r || null }, location.origin)); } catch { /* extension reloaded */ }
});

// 1.9.15.3: «حدّث التعليقات» / «إخفاء» pressed on this Mac — the site already wrote the request to Supabase;
// this only wakes the comments job now instead of at its next 1-minute check. It reads nothing from the page.
window.addEventListener('message', (e) => {
  if (e.source !== window || e.origin !== location.origin || !e.data || e.data.gadlytics !== 'ttc-req') return;
  setTimeout(() => { try { chrome.runtime.sendMessage({ cmd: 'ttc-site' }); } catch { /* extension reloaded */ } }, 1200);
});
