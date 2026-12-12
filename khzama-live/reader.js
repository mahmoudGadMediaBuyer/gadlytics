// Runs INSIDE the Khzama page (chrome.scripting.executeScript, world MAIN), exactly like runbook daily_pull §2:
// it reads only what the table already rendered (the React props of the table component) + the two date inputs.
// No network request, no cookies, no storage, no headers.
function readKhzama() {
  if (document.querySelector('input[type=password]') || /login|signin|auth/i.test(location.pathname)) return { state: 'login' };
  const q = new URLSearchParams(location.search);
  const tr = document.querySelector('table tbody tr');
  if (!tr) return { state: 'not-ready' };
  const k = Object.keys(tr).find((x) => x.startsWith('__reactFiber'));
  let f = k && tr[k];
  while (f && !(f.memoizedProps && Array.isArray(f.memoizedProps.data) && f.memoizedProps.columns)) f = f.return;
  if (!f) return { state: 'not-ready' };
  const p = f.memoizedProps;
  if (p.isLoading) return { state: 'loading' };
  // the date inputs show «11/11/2026, 03:00» (DD/MM/YYYY, Riyadh) → YYYY-MM-DD
  const dates = [...document.querySelectorAll('input')].map((i) => /^(\d{2})\/(\d{2})\/(\d{4})/.exec(i.value)).filter(Boolean).map((m) => m[3] + '-' + m[2] + '-' + m[1]);
  const rows = p.data.filter((r) => 'title' in r);               // the last item is the «المجموع» row (id customRow)
  const pg = p.pagination || {};
  return {
    midnight: [...document.querySelectorAll('input')].filter((i) => /^\d{2}\/\d{2}\/\d{4}/.test(i.value)).every((i) => /, 00:00$/.test(i.value)),   // 1.8.4: Riyadh day
    state: 'ok', from: q.get('fromDate'), to: q.get('toDate'), urlPage: Number(q.get('page')), dates,
    page: pg.page, size: pg.size, total: pg.rows, count: rows.length, idSum: rows.reduce((a, r) => a + Number(r.id), 0),
    rows: rows.filter((r) => r.numberOfDonations > 0 || r.totalDonationAmount > 0).map((r) => [r.id, r.title, r.numberOfDonations, r.totalDonationAmount]),
  };
}

// 1.9.5 (Dec 9 2026): Khzama became a SaaS dashboard — /admin/marketing/links. Its table pages by 20–50 and sorts the visible
// page only, so the reader uses the page's own CHART view grouped by link («تجميع حسب: الرابط»): the page itself loads EVERY
// link (2,679+) with the amount (default) or donation count (chartY=donations) inside the chosen period (donationsFrom/To).
// Read from the chart component's React props — no network, no cookies, no storage, no headers.
function readKhzamaChart() {
  if (document.querySelector('input[type=password]') || /login|signin|auth/i.test(location.pathname)) return { state: 'login' };
  const q = new URLSearchParams(location.search), txt = document.body.innerText;
  if (/جار التحميل/.test(txt)) return { state: 'loading' };
  const m = /يشمل كل السجلات المطابقة \(([\d,٬]+)\)/.exec(txt);
  if (!m) return { state: 'not-ready' };
  const total = Number(m[1].replace(/[,٬]/g, ''));
  let data = null;
  for (const el of document.querySelectorAll('.recharts-wrapper')) {
    const k = Object.keys(el).find((x) => x.startsWith('__reactFiber'));
    let f = k && el[k];
    for (let i = 0; i < 30 && f && !data; i++, f = f.return) { const p = f.memoizedProps; if (p && Array.isArray(p.data) && p.data.length && 'label' in p.data[0] && 'value' in p.data[0]) data = p.data; }
    if (data) break;
  }
  if (!data) return { state: 'not-ready' };
  const sel = [...document.querySelectorAll('button[role=combobox]')].map((e) => e.textContent.trim());
  return {
    state: 'ok', from: q.get('donationsFrom'), to: q.get('donationsTo'), x: q.get('chartX'), y: q.get('chartY') || 'amount',
    shown: sel, total, count: data.length, uniq: new Set(data.map((r) => r.label)).size,
    rows: data.filter((r) => Number(r.value) > 0).map((r) => [String(r.label), Number(r.value)]),
  };
}

// 1.9.6: the links TABLE (search ?q=<title>) → [[id, title]] of the rows it shows — used only to learn the real Khzama
// link id of a title the chart reported (the chart carries titles only). React props, no network.
function readKhzamaIds() {
  if (document.querySelector('input[type=password]') || /login|signin|auth/i.test(location.pathname)) return { state: 'login' };
  const q = new URLSearchParams(location.search).get('q') || '';
  if (/لا يطابق بحثك أي رابط/.test(document.body.innerText)) return { state: 'ok', q, rows: [] };
  const tr = document.querySelector('table tbody tr');
  if (!tr) return { state: 'not-ready' };
  const k = Object.keys(tr).find((x) => x.startsWith('__reactFiber'));
  let f = k && tr[k];
  for (let i = 0; i < 60 && f; i++, f = f.return) {
    const p = f.memoizedProps || {};
    if (Array.isArray(p.data) && p.data.length && p.data[0] && p.data[0].id !== undefined && 'title' in p.data[0]) {
      if (p.isLoading || p.isFetching) return { state: 'loading' };
      return { state: 'ok', q, rows: p.data.map((r) => [String(r.id), r.title]) };
    }
  }
  return { state: 'not-ready' };
}

// 1.9.8 (Dec 11 2026): the chart view now holds only 100 records ("يشمل كل السجلات المطابقة (100)") while there are 2,690+ links,
// so the reader uses the links TABLE with ?pageSize=1000 instead. Inside the chosen period (donationsFrom/To) every row carries
// numberOfDonations + totalDonationAmount for that period AND the real link id. The footer row «المجموع» is the total of ALL
// matching links (not only the page shown) — the read is complete only when the rows read add up to it. React props, no network.
function readKhzamaTable() {
  if (document.querySelector('input[type=password]') || /login|signin|auth/i.test(location.pathname)) return { state: 'login' };
  const q = new URLSearchParams(location.search), txt = document.body.innerText;
  const num = (x) => Number(String(x).replace(/[,٬]/g, ''));
  const tr = document.querySelector('table tbody tr');
  if (!tr) return { state: 'not-ready' };
  const k = Object.keys(tr).find((x) => x.startsWith('__reactFiber'));
  let f = k && tr[k], p = null;
  for (let i = 0; i < 60 && f; i++, f = f.return) { const m = f.memoizedProps || {}; if (Array.isArray(m.data) && m.data.length && m.data[0] && 'numberOfDonations' in m.data[0]) { p = m; break; } }
  if (!p) return { state: 'not-ready' };
  if (p.isLoading || p.isFetching) return { state: 'loading' };
  const sm = /لا الصفحة المعروضة\.\s*([\d,٬]+)\s+([\d,٬]+)\s+([\d,٬.]+)/.exec(txt);
  const tm = /الإجمالي\s*([\d,٬]+)/.exec(txt);
  if (!sm || !tm) return { state: 'not-ready' };
  const rows = p.data.filter((r) => Number(r.numberOfDonations) > 0 || Number(r.totalDonationAmount) > 0)
    .map((r) => [String(r.id), String(r.title), Number(r.numberOfDonations) || 0, Number(r.totalDonationAmount) || 0]);
  return {
    state: 'ok', from: q.get('donationsFrom'), to: q.get('donationsTo'), size: q.get('pageSize'),
    first: String(p.data[0].id), n: p.data.length, links: num(tm[1]), sumD: num(sm[2]), sumA: num(sm[3]), rows,
  };
}
