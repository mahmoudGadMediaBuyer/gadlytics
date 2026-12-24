// GADLYTICS · خزامى reader. readKhzamaTable runs INSIDE the Khzama page (chrome.scripting.executeScript, world MAIN) and reads only
// what the links table already rendered: the table's React props, its header row and its «المجموع» footer row. No network request,
// no cookies, no storage, no headers, no Khzama API. The parsing (kzTotals) runs in the service worker, so it can be tested alone.
//
// 1.9.14 (Dec 15 2026): Khzama added a «معدل التحويل» column; the footer became «… الزيارات · التبرعات · — · المبالغ» and the old
// text regex (three numbers in a row) failed from ~12:10 for 8+ hours. The totals are now read BY COLUMN NAME (header «التبرعات» /
// «المبالغ» → the same column of the footer row), the link count from the table's own pagination.totalCount; the footer TEXT is a
// fallback only. A read is still accepted only when the rows add up exactly to the footer. Every failure has its own code.
// The chart view (100-record cap since Dec 11) is no longer a data source at all.

function readKhzamaTable() {
  if (document.querySelector('input[type=password]') || /login|signin|auth/i.test(location.pathname)) return { state: 'login', code: 'login' };
  const q = new URLSearchParams(location.search), txt = document.body.innerText;
  const table = document.querySelector('table'), tr = table && table.querySelector('tbody tr');
  if (!tr) return { state: 'not-ready', code: 'no_table' };
  const k = Object.keys(tr).find((x) => x.startsWith('__reactFiber'));
  let f = k && tr[k], p = null;
  for (let i = 0; i < 60 && f; i++, f = f.return) { const m = f.memoizedProps || {}; if (Array.isArray(m.data) && m.data.length && m.data[0] && 'numberOfDonations' in m.data[0]) { p = m; break; } }
  if (!p) return { state: 'not-ready', code: 'no_props' };
  if (p.isLoading || p.isFetching) return { state: 'loading', code: 'loading' };
  const clean = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  const cells = (row) => { const out = []; if (row) for (const c of row.children) { out.push(clean(c.innerText)); for (let j = 1; j < (c.colSpan || 1); j++) out.push(''); } return out; };
  const hrows = table.querySelectorAll('thead tr');
  const heads = cells(hrows[hrows.length - 1]);
  const frow = [...table.querySelectorAll('tfoot tr, tbody tr')].find((r) => /المجموع/.test(r.innerText || ''));
  const i = txt.indexOf('لا الصفحة المعروضة.');
  const tm = /الإجمالي\s*([\d٠-٩,٬]+)/.exec(txt);
  const pg = p.pagination || {};
  // 1.9.14: the summary cards above the table (<dl><dt>label</dt><dd>value</dd>) — a second total on the same page
  const cards = {};
  document.querySelectorAll('dl').forEach((d) => { if (d.closest('table')) return; const k = clean(d.querySelector('dt') && d.querySelector('dt').textContent), v = clean(d.querySelector('dd') && d.querySelector('dd').textContent); if (k) cards[k] = v; });
  const rows = p.data.filter((r) => r && 'title' in r && (Number(r.numberOfDonations) > 0 || Number(r.totalDonationAmount) > 0))
    .map((r) => [String(r.id), String(r.title), Number(r.numberOfDonations) || 0, Number(r.totalDonationAmount) || 0]);
  return {
    state: 'ok', from: q.get('donationsFrom'), to: q.get('donationsTo'), size: q.get('pageSize'),
    pgSize: pg.pageSize ?? null, page: pg.page ?? null, totalCount: pg.totalCount ?? null, totalText: tm ? tm[1] : null,
    first: String(p.data[0].id), n: p.data.length, cards, heads, foot: frow ? cells(frow) : null, ftext: i >= 0 ? txt.slice(i, i + 200) : null, rows,
  };
}

// «1,820» · «١٬٨٢٠» · «1,820 ريال سعودي» → 1820 ; «—» / empty → null
function kzNum(s) {
  const t = String(s == null ? '' : s).replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 1632)).replace(/٫/g, '.').replace(/[,٬\s]/g, '');
  const m = /-?\d+(?:\.\d+)?/.exec(t);
  return m ? Number(m[0]) : null;
}
// 1.9.14 (ChatGPT review): money is compared in integer halalas. How many decimals did Khzama DISPLAY? 0 → the shown total may be
// rounded, so a match is «rounded», never «exact».
function kzDec(s) { const t = String(s == null ? '' : s).replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 1632)).replace(/٫/g, '.').replace(/[,٬\s]/g, ''); const m = /\d+\.(\d+)/.exec(t); return m ? m[1].length : 0; }
const kzH = (x) => Math.round(Number(x) * 100);
// rows (halalas) vs a displayed total → 'exact' | 'rounded' | null (mismatch). Rounded = the display has no decimals and the rows
// round (half-up) or truncate to it.
function kzAmtMatch(rowsH, shown, dec) {
  if (rowsH === kzH(shown)) return 'exact';
  if (!dec && (Math.round(rowsH / 100) === shown || Math.floor(rowsH / 100) === shown)) return 'rounded';
  return null;
}
// the page's shape without a single number or link title — sent with a failure so the next change in Khzama is visible at once
function kzShape(r) {
  // each footer cell → its KIND only: # (a number), #ر (amount in riyal), — , · (empty), المجموع, or txt — never its text (no titles, no numbers)
  const z = (v) => { const t = String(v || '').trim(); if (!t) return '·'; if (/^[—–-]$/.test(t)) return '—'; if (/المجموع/.test(t)) return 'المجموع';
    if (/^[\d٠-٩][\d٠-٩,٬.]*(\s*(ريال|ر\.س|SAR).*)?$/.test(t)) return /ريال|ر\.س|SAR/.test(t) ? '#ر' : '#'; return 'txt'; };
  return ('cols=' + (r.heads || []).map((h) => h || '·').join('|') + ' ; foot=' + (r.foot ? r.foot.map(z).join('|') : 'none')).slice(0, 220);
}
// totals of ALL matching links (not only the page shown): { ok, links, sumD, sumA, how } or { ok:false, code:'no_totals', shape }
function kzTotals(r) {
  const tc = r.totalCount != null && Number.isFinite(Number(r.totalCount)) ? Number(r.totalCount) : null;
  const links = tc != null ? tc : kzNum(r.totalText);
  let sumD = null, sumA = null, how = null, aDec = 0;
  const H = r.heads || [], F = r.foot;
  if (F && H.length && H.length === F.length) {
    const iD = H.findIndex((h) => h === 'التبرعات' || h.startsWith('التبرعات ')), iA = H.findIndex((h) => h === 'المبالغ' || h.startsWith('المبالغ '));
    if (iD >= 0 && iA >= 0) { sumD = kzNum(F[iD]); sumA = kzNum(F[iA]); aDec = kzDec(F[iA]); if (sumD != null && sumA != null) how = 'columns'; }
  }
  if (!how && r.ftext) {                                    // fallback: the sentence, then numbers; «—» skipped; the last two before «ريال»
    const nums = (String(r.ftext).split(/ريال/)[0].match(/[\d٠-٩][\d٠-٩,٬.]*/g) || []).map(kzNum).filter((x) => x != null);
    const raw = String(r.ftext).split(/ريال/)[0].match(/[\d٠-٩][\d٠-٩,٬.٫]*/g) || [];
    if (nums.length >= 2) { sumA = nums[nums.length - 1]; sumD = nums[nums.length - 2]; aDec = kzDec(raw[raw.length - 1]); how = 'text'; }
  }
  if (!how || links == null || !Number.isInteger(sumD) || !(sumA >= 0)) return { ok: false, code: 'no_totals', shape: kzShape(r) };
  // the cards «التبرعات» / «المبالغ» (Dec 15 2026) must agree with the footer when they are on the page; «الزيارات» and «معدل التحويل»
  // are NOT used (visits are cumulative, not for the period — Khzama's tech team is fixing them)
  const c = r.cards || {}, cD = kzNum(c['التبرعات']), cA = kzNum(c['المبالغ']);
  const badD = cD != null && cD !== sumD, badA = cA != null && !kzAmtMatch(kzH(sumA), cA, kzDec(c['المبالغ']));
  if (badD || badA) return { ok: false, code: 'cards_mismatch', shape: 'cards≠foot:' + (badD ? 'D' : '') + (badA ? 'A' : '') };   // which one, never the numbers
  // cards gone (Khzama removed/renamed them) but the table + footer agree → still saved, marked «table» (Table Verified) + a warning
  return { ok: true, links, sumD, sumA, aDec, how, cards: cD != null && cA != null, verify: cD != null && cA != null ? 'full' : 'table' };
}

// ───────── Window Builder (R3, Dec 16 2026) — ONE place that turns a time window into Khzama's filter ─────────
// Inside GADLYTICS every window is half-open [start, end), in Riyadh minutes «YYYY-MM-DDTHH:MM» (UTC+3, no DST).
// Khzama's filter includes the WHOLE minute at BOTH ends (tested Dec 15: a 10:21 donation is in 10:20→10:21 AND 10:21→10:22),
// so the link is built with to = end − 1 minute. A day D = [D 00:00, D+1 00:00) → donationsFrom=D T00:00 & donationsTo=D T23:59.
const KZ_MIN_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const kzMin = (s) => { if (!KZ_MIN_RE.test(String(s))) throw new Error('bad minute: ' + s); const v = Date.parse(s + ':00Z'); if (!Number.isFinite(v) || new Date(v).toISOString().slice(0, 16) !== s) throw new Error('bad minute: ' + s); return v / 60e3; };
const kzFmt = (m) => new Date(m * 60e3).toISOString().slice(0, 16);
const kzAddDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
function kzWindow(start, end) {
  const a = kzMin(start), b = kzMin(end);
  if (!(b > a)) throw new Error('empty window ' + start + '→' + end);
  return { start, end, from: start, to: kzFmt(b - 1), minutes: b - a, date: start.slice(0, 10) };
}
const kzDayWindow = (d) => kzWindow(d + 'T00:00', kzAddDays(d, 1) + 'T00:00');
// split [start,end) into aligned, non-overlapping pieces of `grain` minutes (60 = hour, 15 = quarter)
function kzSplit(w, grain) {
  const out = []; const a = kzMin(w.start), b = kzMin(w.end);
  if (!(grain > 0) || (b - a) % grain || a % grain) throw new Error('window not aligned to ' + grain);
  for (let m = a; m < b; m += grain) out.push(kzWindow(kzFmt(m), kzFmt(m + grain)));
  return out;
}
const kzQuery = (w, size) => 'donationsFrom=' + encodeURIComponent(w.from) + '&donationsTo=' + encodeURIComponent(w.to) + '&pageSize=' + (size || 1000);

if (typeof module !== 'undefined') module.exports = { kzNum, kzTotals, kzShape, kzDec, kzH, kzAmtMatch, kzMin, kzFmt, kzWindow, kzDayWindow, kzSplit, kzQuery, kzAddDays };
