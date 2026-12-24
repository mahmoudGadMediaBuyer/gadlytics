// GADLYTICS · TikTok comments on top of 1.9.15.2 (Dec 17 2026): the comments job was written against 1.9.16-dev helpers.
// These shims give it the same behaviour on 1.9.15.2 WITHOUT changing any 1.9.15.2 job. Loaded before ttcomments.js.
if (typeof att === 'undefined') globalThis.att = async () => {};                                   // 1.9.16 attempt log — not in 1.9.15.2
if (typeof liveAutoIds === 'undefined') globalThis.liveAutoIds = async () => ['3sa3k1k'];          // follow-up runs: ملبي only, never «all»
if (typeof readerTabCreate === 'undefined') globalThis.readerTabCreate = async () => {             // same tab rule as 1.9.15.2 live.js: pinned, background
  let t = null, last = null;
  for (let k = 0; k < 6 && !t; k++) { if (k) await new Promise((r) => setTimeout(r, 1000 * k));
    try { t = await chrome.tabs.create({ url: 'about:blank', pinned: true, active: false }); } catch (e) { last = e; if (!/cannot be edited|dragging/i.test(String(e && e.message || e))) throw e; } }
  if (!t) throw last; return t; };
