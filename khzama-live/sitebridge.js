// GADLYTICS · 1.7.0 — runs on the GADLYTICS site only. When «تحديث الأرقام» is pressed in this Chrome, the site posts
// {gadlytics:'live-req'}; this forwards it to the extension so TikTok/backend start at once instead of at the next check.
// It reads nothing from the page and sends nothing anywhere except that one message to its own extension.
window.addEventListener('message', (e) => {
  if (e.source !== window || e.origin !== location.origin) return;
  if (!e.data || e.data.gadlytics !== 'live-req') return;
  // the site writes sys/campreq first; give the server a second so /req already sees it
  setTimeout(() => { try { chrome.runtime.sendMessage({ cmd: 'live-site' }); } catch { /* extension reloaded */ } }, 1200);
});
