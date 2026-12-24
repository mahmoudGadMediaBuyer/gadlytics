// GADLYTICS · «تعليقات تيك توك» (F-tt-comments, Dec 17 2026 — DEV ONLY, never loaded into Chrome yet).
// The TikTok API cannot list or hide comments of Upgraded Smart+ ads (comment_list_get returns nothing, comment_task_create refuses
// Smart+), so — like live.js — this READS WHAT THE ADS MANAGER PAGE ALREADY RENDERED:
//   https://ads.tiktok.com/i18n/material/comment/list?aadvid=<advertiser>   («TikTok Comments», 20 rows a page, `.btn-next`)
// Job 1 (read): ملبي every 15 min (+ on a press from the site); ديمان only on a press. Opens ONE background tab inside the
//   GADLYTICS tab group (tabgroup.js, active:false — never takes focus), takes one of the two live reader slots (LIVE_MAX_TABS),
//   never runs while a live run (TikTok spend / Salla / backend) runs and vice versa, closes the tab when done. Reads from the
//   last cursor (newest created_at seen − 1 day; a full 30-day re-read once a day for status / likes), parses each row with
//   ttc-core.js and POSTs gad-api /tiktok/comments (complete snapshot of the window).
// Job 2 (hide / unhide, from the site's button): takes the pending requests from gad-api, finds THAT row (same text + same
//   «Created On» + same ad id; exactly one match or nothing is clicked), presses TikTok's own «Hide» / «Unhide» link in the row,
//   then reads the row again and reports done ONLY if the status really changed. Never deletes, never replies, never blocks users.
//   GATE: storage ttcActOn must be true (default false) — until Mahmoud says «موافق» the requests stay pending, nothing is clicked.
// Nothing typed into TikTok except the two date inputs of the page's own filter; no cookies, no request hooks, no API tokens.
// ttc-core.js (TTC.parseRow / classify) is loaded before this file by background.js importScripts.

const TTC_LIST_URL = (acc) => `https://ads.tiktok.com/i18n/material/comment/list?aadvid=${acc}`;
const TTC_SRC = [
  { client: '3sa3k1k', ar: 'ملبي', acc: '7338783723795595266', auto: true },
  { client: 'dm1n4an', ar: 'ديمان', acc: '7267941711098494977', auto: false },   // ديمان: manual press only, never automatic
];
const TTC_MANUAL_ONLY = ['dm1n4an'];
const TTC_ALARM = 'ttc-tick';
const TTC_DEEP_FROM = '2026-01-01';                                       // first read of a client goes back to here (once)
const TTC_EVERY = 15 * 60e3, TTC_BACKFILL_DAYS = 30, TTC_FULL_EVERY = 24 * 3600e3, TTC_MAX_PAGES = 120;
let TTC_INFLIGHT = null;                                                    // this worker's comments run (sync claim)
const ttcBusy = () => !!TTC_INFLIGHT;

async function ttcApi(path, body) {                                         // gad-api, same key + headers as Khzama pushes
  const { apiKey, anonKey } = await keys();
  const r = await fetch(API.replace(/gad-api$/, 'tt-comments') + path, { method: 'POST', body: JSON.stringify(body || {}),
    headers: { 'content-type': 'application/json', Authorization: 'Bearer ' + anonKey, apikey: anonKey, 'x-api-key': apiKey } });
  let j = {}; try { j = await r.json(); } catch { /* */ }
  return { status: r.status, ...j };
}

// ───────── page functions (chrome.scripting.executeScript, world MAIN) ─────────
// Read every row of [from, to] (page timezone must be Asia/Riyadh). Returns raw cells; parsing happens in the worker.
async function readTtComments(acc, from, to, maxPages) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const vis = (e) => !!(e && e.getClientRects().length);
  if (/login|passport|signin/i.test(location.pathname) || [...document.querySelectorAll('input[type=password]')].some(vis)) return { state: 'login' };
  if (!/\/material\/comment\/list/.test(location.pathname)) return { state: 'wrong-page', path: location.pathname };
  if (new URLSearchParams(location.search).get('aadvid') !== acc) return { state: 'wrong-page', path: 'aadvid' };
  const body = document.body.innerText;
  if (!/\(UTC\+03:00\)\s*Asia\/Riyadh/.test(body)) return /\(UTC[+-]\d\d:\d\d\)/.test(body) ? { state: 'wrong-tz', path: (/\(UTC[+-]\d\d:\d\d\)[^\n]*/.exec(body) || [''])[0].slice(0, 40) } : { state: 'not-ready', path: 'tz' };
  const ins = [...document.querySelectorAll('input.vi-range-input')];
  if (ins.length < 2) return { state: 'not-ready', path: 'dates' };
  if (ins[0].value !== from || ins[1].value !== to) {                       // the page's own date filter (typing is the only input)
    if (window.__gadTtcSet && Date.now() - window.__gadTtcSet < 4000) return { state: 'not-ready', path: 'dates-wait' };
    const setv = (el, v) => { const s = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; el.focus(); s.call(el, v);
      for (const t of ['input', 'change']) el.dispatchEvent(new Event(t, { bubbles: true }));
      for (const t of ['keydown', 'keyup']) el.dispatchEvent(new KeyboardEvent(t, { key: 'Enter', keyCode: 13, bubbles: true })); };
    setv(ins[0], from); await sleep(400); setv(ins[1], to); ins[0].blur(); ins[1].blur(); document.body.click();
    window.__gadTtcSet = Date.now();
    return { state: 'not-ready', path: 'dates-set' };
  }
  if ([...document.querySelectorAll('.vi-loading-mask, [class*=loading-mask]')].some(vis)) return { state: 'not-ready', path: 'loading' };
  const tbl = () => [...document.querySelectorAll('table')].find((t) => { const r = t.querySelector('tbody tr'); return r && r.children.length === 14; });
  const sp = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const grab = (t) => [...t.querySelectorAll('tbody tr')].filter((tr) => tr.children.length === 14).map((tr) => [...tr.children].map((td, i) => {
    if (i !== 1) return sp(td.innerText);
    const c = td.cloneNode(true); c.querySelectorAll('.table-row-hover-panel').forEach((x) => x.remove()); return sp(c.innerText); }));
  let t = tbl();
  if (!t) { if (/No data|No comments|لا توجد/i.test(body)) return { state: 'ok', rows: [], pages: 0, from, to }; return { state: 'not-ready', path: 'table' }; }
  const out = [], sig = (rs) => rs.map((r) => r[1] + '|' + r[10]).join('\n');
  let pages = 0, last = '';
  for (;;) {
    const rs = grab(t), s = sig(rs);
    if (s === last) return { state: 'ok', partial: 'page ' + (pages + 1) + ' did not change', rows: out, pages, from, to };
    last = s; out.push(...rs); pages++;
    const nx = document.querySelector('.btn-next');
    if (!nx || nx.classList.contains('disabled') || nx.classList.contains('is-disabled') || nx.disabled) break;
    if (pages >= maxPages) return { state: 'ok', partial: pages + ' pages (cap)', rows: out, pages, from, to };
    nx.click();
    let k = 0; for (; k < 16; k++) { await sleep(500); t = tbl(); if (t && sig(grab(t)) !== last) break; }
    if (k >= 16) return { state: 'ok', partial: 'next page did not load (' + pages + ')', rows: out, pages, from, to };
  }
  return { state: 'ok', rows: out, pages, from, to };
}

// Find ONE row and (phase 'act') press TikTok's own Hide/Unhide link, or (phase 'check') just report its status.
// want = { content, created_text 'YYYY-MM-DD HH:MM:SS', ad_id|null, action 'hide'|'unhide', day }
async function actTtComment(acc, want, phase) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const vis = (e) => !!(e && e.getClientRects().length);
  const sp = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  if (/login|passport|signin/i.test(location.pathname) || [...document.querySelectorAll('input[type=password]')].some(vis)) return { state: 'login' };
  if (!/\/material\/comment\/list/.test(location.pathname) || new URLSearchParams(location.search).get('aadvid') !== acc) return { state: 'wrong-page' };
  if (!/\(UTC\+03:00\)\s*Asia\/Riyadh/.test(document.body.innerText)) return { state: 'not-ready', path: 'tz' };
  const ins = [...document.querySelectorAll('input.vi-range-input')];
  if (ins.length < 2) return { state: 'not-ready', path: 'dates' };
  if (ins[0].value !== want.day || ins[1].value !== want.day) {
    if (window.__gadTtcSet && Date.now() - window.__gadTtcSet < 4000) return { state: 'not-ready', path: 'dates-wait' };
    const setv = (el, v) => { const s = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; el.focus(); s.call(el, v);
      for (const t of ['input', 'change']) el.dispatchEvent(new Event(t, { bubbles: true }));
      for (const t of ['keydown', 'keyup']) el.dispatchEvent(new KeyboardEvent(t, { key: 'Enter', keyCode: 13, bubbles: true })); };
    setv(ins[0], want.day); await sleep(400); setv(ins[1], want.day); document.body.click(); window.__gadTtcSet = Date.now();
    return { state: 'not-ready', path: 'dates-set' };
  }
  if ([...document.querySelectorAll('.vi-loading-mask, [class*=loading-mask]')].some(vis)) return { state: 'not-ready', path: 'loading' };
  const tbl = [...document.querySelectorAll('table')].find((t) => { const r = t.querySelector('tbody tr'); return r && r.children.length === 14; });
  if (!tbl) return /No data|No comments/i.test(document.body.innerText) ? { state: 'ok', result: 'failed', reason: 'not-found' } : { state: 'not-ready', path: 'table' };
  const idTail = (s) => { const m = /\bID:\s*(\d{5,})\s*$/.exec(sp(s)); return m ? m[1] : null; };
  const content = (td) => { const c = td.cloneNode(true); c.querySelectorAll('.table-row-hover-panel').forEach((x) => x.remove()); return sp(c.innerText); };
  // a day holds ≤ a few pages; only the current page is searched here — the worker pages through with phase 'next'
  const hits = [...tbl.querySelectorAll('tbody tr')].filter((tr) => tr.children.length === 14 && content(tr.children[1]) === sp(want.content)
    && sp(tr.children[10].innerText) === want.created_text && (idTail(tr.children[11].innerText) || null) === (want.ad_id || null));
  const st = (tr) => { const s = sp(tr.children[6].innerText).toLowerCase(); return /^hidden/.test(s) ? (/blocked word/.test(s) ? 'hidden_blocked' : 'hidden') : /^public/.test(s) ? 'public' : 'other'; };
  if (phase === 'next') { const nx = document.querySelector('.btn-next'); if (!nx || nx.classList.contains('disabled') || nx.classList.contains('is-disabled')) return { state: 'ok', result: 'last-page' }; nx.click(); await sleep(1500); return { state: 'ok', result: 'paged' }; }
  if (!hits.length) return { state: 'ok', result: 'not-on-page' };
  if (hits.length > 1) return { state: 'ok', result: 'failed', reason: 'ambiguous ' + hits.length };
  const tr = hits[0], before = st(tr);
  if (phase === 'check') return { state: 'ok', result: 'status', status: before };
  const target = want.action === 'hide' ? 'hidden' : 'public';
  if ((target === 'hidden' && /^hidden/.test(before)) || (target === 'public' && before === 'public')) return { state: 'ok', result: 'already', status: before };
  const label = want.action === 'hide' ? 'Hide' : 'Unhide';
  const link = [...tr.querySelectorAll('a.table-row-hover-panel-link, button')].find((a) => sp(a.innerText) === label);
  if (!link) return { state: 'ok', result: 'failed', reason: before === 'hidden_blocked' ? 'blocked-word-no-unhide' : 'no-' + label.toLowerCase() + '-control', status: before };
  const dialogsBefore = new Set([...document.querySelectorAll('[role=dialog], .vi-message-box, .vi-dialog, .vi-popconfirm, .vi-popover')].filter(vis));
  tr.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true })); tr.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
  link.click();
  await sleep(900);
  // a confirmation that appeared BECAUSE of this click (TikTok may ask) — its own confirm button only
  const dlg = [...document.querySelectorAll('[role=dialog], .vi-message-box, .vi-dialog, .vi-popconfirm, .vi-popover')].filter(vis).find((d) => !dialogsBefore.has(d));
  let dialog = null;
  if (dlg) { const b = [...dlg.querySelectorAll('button')].find((x) => /^(Confirm|OK|Hide|Unhide|تأكيد|إخفاء|إظهار)$/i.test(sp(x.innerText)));
    dialog = b ? sp(b.innerText) : 'no-button'; if (b) { b.click(); await sleep(900); } }
  return { state: 'ok', result: 'clicked', status: before, dialog };
}

// ───────── worker side ─────────
// pure: which clients are due / asked, given state + server answer. ديمان is never auto, whatever storage says.
function ttcPlan(st, req, now) {
  const reads = new Set(), why = {};
  for (const s of TTC_SRC) if (s.auto && !TTC_MANUAL_ONLY.includes(s.client)) {
    const x = (st || {})[s.client] || {};
    if (x.off) continue;
    const waitLogin = x.login && now - (x.loginAt || 0) < 15 * 60e3;
    if (!waitLogin && (!x.okAt || now - x.okAt >= TTC_EVERY - 20e3) && !(x.errAt && x.fails >= 3 && now - x.errAt < Math.min(6 * 3600e3, 15 * 60e3 * 2 ** (x.fails - 3)))) { reads.add(s.client); why[s.client] = 'timer'; }
  }
  for (const r of (req && req.reads) || []) if (TTC_SRC.some((s) => s.client === r.client) && now - Date.parse(r.at) < 30 * 60e3) { reads.add(r.client); why[r.client] = 'press'; }
  const acts = ((req && req.acts) || []).filter((a) => TTC_SRC.some((s) => s.client === a.client) && (a.action === 'hide' || a.action === 'unhide'));
  return { reads: [...reads], why, acts };
}
// pure: the window to read for one client
function ttcWindow(x, T, now) {
  if (!x || !x.deepAt) return { from: TTC_DEEP_FROM < T ? TTC_DEEP_FROM : T, to: T, full: true, deep: true };   // once: everything since Jan 1
  const full = !x || !x.cursor || !x.fullAt || now - x.fullAt >= TTC_FULL_EVERY;
  const from = full ? addDays(T, -TTC_BACKFILL_DAYS) : (() => { const d = addDays(x.cursor.slice(0, 10), -1); return d < addDays(T, -TTC_BACKFILL_DAYS) ? addDays(T, -TTC_BACKFILL_DAYS) : d; })();
  return { from, to: T, full };
}

// one reader tab in a live slot (key ttc_<client>), owned by this comments run
async function ttcTab(key, run) {
  let reserved = false;
  await liveTabsEdit((m) => { const held = Object.entries(m).filter(([k, v]) => k !== key && v != null).length;
    if (held < LIVE_MAX_TABS) { m[key] = { id: null, run, pending: Date.now() }; reserved = true; } });
  if (!reserved) throw new SlotBusy('waiting_for_slot');
  let t;
  try { t = await readerTabCreate(key); } catch (e) { await liveTabsEdit((m) => { if (m[key] && m[key].run === run) delete m[key]; }); throw e; }
  await pinAdd(t.id);
  try { await chrome.tabs.update(t.id, { autoDiscardable: false }); } catch { /* */ }
  await liveTabsEdit((m) => { m[key] = { id: t.id, run }; });
  return t;
}
async function ttcGo(tabId, url) { const w = loaded(tabId); await chrome.tabs.update(tabId, { url }); await w; }

async function ttcReadClient(src, tabId, st, T, now) {
  const x = st[src.client] || {}, W = ttcWindow(x, T, now);
  const r = await liveRead(tabId, readTtComments, [src.acc, W.from, W.to, TTC_MAX_PAGES], 40);
  const rows = r.rows.map((c) => TTC.parseRow(c, { client: src.client, acc: src.acc, tz: '+03:00' })).filter(Boolean);
  const bad = r.rows.length - rows.length;
  const res = await ttcApi('/tiktok/comments', { client: src.client, advertiser_id: src.acc, from: W.from, to: W.to, complete: !r.partial, partial: r.partial || null, full: W.full && !r.partial,
    read_at: new Date(now).toISOString(), pages: r.pages, rows });
  if (!res.ok) throw new Error((res.error_ar || 'HTTP ' + res.status) + ' (/tiktok/comments)');
  const cursor = rows.reduce((a, c) => (c.created_at > a ? c.created_at : a), x.cursor || '');
  st[src.client] = { ...x, okAt: now, cursor, fullAt: W.full && !r.partial ? now : x.fullAt, deepAt: W.deep && !r.partial ? now : x.deepAt, err: null, errKind: null, login: false, fails: 0,
    last: { n: rows.length, bad, partial: r.partial || null, pages: r.pages, from: W.from, to: W.to, saved: res.saved ?? null } };
  return st[src.client].last;
}

// hide / unhide one request in the already-open tab of its client → {state, reason, status_before, status_after}
async function ttcAct(src, tabId, a) {
  const day = a.created_at.slice(0, 10), want = { content: a.content, created_text: day + ' ' + a.created_at.slice(11, 19), ad_id: a.ad_id || null, action: a.action, day };
  await ttcGo(tabId, TTC_LIST_URL(src.acc));
  let r = null;
  for (let p = 0; p < 10; p++) {                                              // page through that one day until the row is found
    r = await liveRead(tabId, actTtComment, [src.acc, want, 'act'], 25);
    if (r.result !== 'not-on-page') break;
    const nx = await liveRead(tabId, actTtComment, [src.acc, want, 'next'], 10);
    if (nx.result === 'last-page') { r = { result: 'failed', reason: 'not-found' }; break; }
  }
  if (r.result === 'already') return { state: 'done', reason: 'already', status_before: r.status, status_after: r.status };
  if (r.result !== 'clicked') return { state: 'failed', reason: r.reason || r.result, status_before: r.status || null };
  const target = a.action === 'hide' ? /^hidden/ : /^public$/;
  for (let k = 0; k < 4; k++) {                                               // re-read THE row; reload the page between tries
    await sleep(2000);
    if (k >= 1) { const w = loaded(tabId); await chrome.tabs.reload(tabId); await w; }
    let c = null;
    for (let p = 0; p < 10; p++) { c = await liveRead(tabId, actTtComment, [src.acc, want, 'check'], 20); if (c.result !== 'not-on-page') break;
      const nx = await liveRead(tabId, actTtComment, [src.acc, want, 'next'], 10); if (nx.result === 'last-page') break; }
    if (c && c.result === 'status' && target.test(c.status)) return { state: 'done', reason: 'verified', status_before: r.status, status_after: c.status, dialog: r.dialog };
    if (k === 3) return { state: 'failed', reason: 'status-unchanged', status_before: r.status, status_after: c && c.status || null, dialog: r.dialog };
  }
}

async function ttcRun(plan, trig) {
  if (TTC_INFLIGHT) { await att({ k: 'busy', tr: trig, rq: plan.reads, src: 'ttc', res: 'ttc_running' }); return 'busy'; }
  // never together with a live run (shared 2-slot limit) or a campaign step; Khzama has its own tab and is not blocked
  if (LIVE_INFLIGHT) { await att({ k: 'skip', tr: trig, rq: plan.reads, src: 'ttc', res: 'live_running' }); return 'busy'; }
  const { ltRunning, linksRunning } = await chrome.storage.session.get(['ltRunning', 'linksRunning']), now0 = Date.now();
  if ((ltRunning && now0 - ltRunning < 200e3) || (linksRunning && now0 - linksRunning < 150e3)) { await att({ k: 'skip', tr: trig, src: 'ttc', res: 'campaign_step' }); return 'busy'; }
  const { ttcActOn } = await get('ttcActOn');
  const acts = ttcActOn === true || plan.actsOn === true ? plan.acts : [];   // server switch: docs config/ttc acts_on
  if (plan.acts.length && !acts.length) await att({ k: 'skip', tr: trig, src: 'ttc_act', res: 'acts_gate_off ' + plan.acts.length });
  const clients = [...new Set([...plan.reads, ...acts.map((a) => a.client)])];
  if (!clients.length) return 'nothing';
  const run = 'C' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  TTC_INFLIGHT = run;
  const st = { ...((await get('ttcState')).ttcState || {}) }, results = [];
  try {
    await keys();
    const T = today();
    for (const cid of clients) {
      const src = TTC_SRC.find((s) => s.client === cid), key = 'ttc_' + cid, t0 = Date.now();
      let res = 'ok';
      try {
        const t = await ttcTab(key, run);
        await ttcGo(t.id, TTC_LIST_URL(src.acc));
        await liveBeat(true);
        if (plan.reads.includes(cid)) await ttcReadClient(src, t.id, st, T, Date.now());
        for (const a of acts.filter((x) => x.client === cid)) {
          let out;
          try { out = await ttcAct(src, t.id, a); } catch (e) { out = { state: 'failed', reason: String(e.message || e).slice(0, 160) }; }
          results.push({ id: a.id, ...out });
          await ttcApi('/tiktok/comments/result', { id: a.id, client: cid, key: a.key, action: a.action, ...out }).catch(() => {});
          await att({ k: 'src', tr: 'ttc_act', rq: [cid], src: a.action, res: out.state + ' ' + (out.reason || '') });
        }
        if (acts.some((x) => x.client === cid) && plan.reads.includes(cid)) await ttcReadClient(src, t.id, st, T, Date.now()).catch(() => {});   // statuses after acting
      } catch (e) {
        const x = st[cid] || {};
        if (e instanceof SlotBusy) res = 'waiting_for_slot';
        else if (e instanceof LoginNeeded) { st[cid] = { ...x, login: true, loginAt: Date.now(), err: 'محتاج تسجيل دخول في تيك توك', errKind: 'login', errAt: Date.now() }; res = 'login';
          await ttcApi('/tiktok/comments/status', { client: cid, state: 'login_required' }).catch(() => {}); }
        else { const fails = (x.fails || 0) + 1; st[cid] = { ...x, fails, err: String(e.message || e).slice(0, 200), errKind: 'error', errAt: Date.now() }; res = 'fail';
          if (fails === 3) await ttcApi('/tiktok/comments/status', { client: cid, state: 'error', detail: st[cid].err }).catch(() => {}); }
      } finally {
        await liveClose('ttc_' + cid, run).catch(() => {});
        await att({ k: 'src', tr: trig, rq: [cid], src: 'ttc_' + cid, res, ms: Date.now() - t0 });
        await set({ ttcState: st });
      }
    }
  } finally {
    try { const m = (await get('liveTabs')).liveTabs || {}; for (const [k, v] of Object.entries(m)) if (v && v.run === run) await liveClose(k, run).catch(() => {}); } catch { /* */ }
    TTC_INFLIGHT = null;
    await chrome.storage.session.set({ liveRunning: 0 });
    await set({ ttcLast: { at: Date.now(), trig, clients, results } });
    // a live press that arrived while the comments run held the slots → its one follow-up run now (same rule as live.js)
    // 1.9.15.3 (on 1.9.15.2): same follow-up rule as live.js line ~592 — one run with the scope that was asked
    const ag = await chrome.storage.session.get(['liveAgain', 'liveAgainOnly']);
    if (ag.liveAgain && !LIVE_INFLIGHT) { await chrome.storage.session.set({ liveAgain: 0, liveAgainOnly: null });
      liveRun('site', ag.liveAgain > 1 ? ag.liveAgain : 0, ag.liveAgainOnly || null); }
  }
  return 'done';
}

// every minute: ask gad-api for presses + hide/unhide requests, then read what is due
async function ttcTick(trig = 'timer') {
  const { apiKey, ttcOn } = await get(['apiKey', 'ttcOn']);
  if (!apiKey || ttcOn === false) return null;
  let req = null;
  const { ttcActOn } = await get('ttcActOn');
  try { req = await ttcApi('/tiktok/comments/requests', { clients: TTC_SRC.map((s) => s.client), acts_on: ttcActOn === true }); } catch { /* offline: the timer still decides */ }
  const st = (await get('ttcState')).ttcState || {};
  const plan = ttcPlan(st, req && req.ok ? req : null, Date.now());
  plan.actsOn = !!(req && req.ok && req.acts_on === true);
  if (!plan.reads.length && !plan.acts.length) return null;
  return ttcRun(plan, trig);
}
async function ttcAlarm() { const a = await chrome.alarms.get(TTC_ALARM); if (!a || a.periodInMinutes !== 1) chrome.alarms.create(TTC_ALARM, { periodInMinutes: 1, delayInMinutes: 0.5 }); }
chrome.alarms.onAlarm.addListener((a) => { if (a.name === TTC_ALARM) ttcTick('timer').catch(() => {}); });
chrome.runtime.onMessage.addListener((m, _s, reply) => {
  if (m?.cmd === 'ttc-site') { ttcTick('site').then((r) => reply({ ok: true, r: r || null })).catch((e) => reply({ ok: false, e: String(e) })); return true; }   // sitebridge: press on this Mac
  if (m?.cmd === 'ttc-state') { get(['ttcState', 'ttcLast', 'ttcActOn']).then((x) => reply(x)); return true; }
});
ttcAlarm();
