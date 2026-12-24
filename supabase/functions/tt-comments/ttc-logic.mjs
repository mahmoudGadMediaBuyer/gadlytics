// F-tt-comments — pure server logic (edge function tt-comments). No database access here.
export const TTC_CLIENTS = { '3sa3k1k': '7338783723795595266', dm1n4an: '7267941711098494977' };
const LABELS = new Set(['neg', 'neu', 'pos']);
const ISO_D = /^\d{4}-\d{2}-\d{2}$/, ISO_T = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+03:00$/, KEY = /^\d{14}_(\d{5,}|noad)_[0-9a-f]{8}$/;
const STATUS = /^(public|hidden|hidden_blocked|other:.{0,30})$/;
const s = (v, n) => (v == null ? null : String(v).slice(0, n));

export class TtcErr extends Error { constructor(status, code, ar, en) { super(en); this.status = status; this.code = code; this.ar = ar; this.en = en; } }
const bad = (ar, en) => new TtcErr(400, 'bad_request', ar, en);

export function validatePush(b) {
  if (!b || typeof b !== 'object') throw bad('ابعت JSON object', 'Send a JSON object');
  const acc = TTC_CLIENTS[b.client];
  if (!acc) throw bad('العميل مش معروف', 'Unknown client');
  if (String(b.advertiser_id) !== acc) throw bad('رقم حساب تيك توك مش بتاع العميل ده', 'advertiser_id does not belong to this client');
  if (!ISO_D.test(b.from || '') || !ISO_D.test(b.to || '') || b.from > b.to) throw bad('الفترة غلط', 'Bad from/to');
  if (!Array.isArray(b.rows) || b.rows.length > 5000) throw bad('rows لازم تبقى list (أقصى 5000)', 'rows must be an array (max 5000)');
  const rows = [], seen = new Set();
  for (const r of b.rows) {
    if (!r || !KEY.test(r.key || '') || !ISO_T.test(r.created_at || '') || typeof r.content !== 'string' || !STATUS.test(r.status || '') || !LABELS.has(r.label)) throw bad('صف ناقص أو غلط', 'Invalid row ' + s(r && r.key, 40));
    const day = r.created_at.slice(0, 10);
    if (day < b.from || day > b.to) throw bad('صف برا الفترة', 'Row outside from/to: ' + r.key);
    if (seen.has(r.key)) continue; seen.add(r.key);
    rows.push({ key: r.key, client_id: b.client, advertiser_id: acc, content: s(r.content, 2200), created_at: r.created_at, status: r.status,
      likes: Math.max(0, r.likes | 0), replies: Math.max(0, r.replies | 0), replied: !!r.replied, ad_type: s(r.ad_type, 40), type: s(r.type, 40),
      ad_id: r.ad_id ? s(r.ad_id, 30) : null, ad_name: s(r.ad_name, 300), creative_ids: Array.isArray(r.creative_ids) ? r.creative_ids.filter((x) => /^\d{14}$/.test(x)).slice(0, 20) : [],
      project: s(r.project, 60), variant: s(r.variant, 80), influencer: s(r.influencer, 80), adgroup_id: r.adgroup_id ? s(r.adgroup_id, 30) : null, adgroup_name: s(r.adgroup_name, 300),
      campaign_id: r.campaign_id ? s(r.campaign_id, 30) : null, campaign_name: s(r.campaign_name, 300), campaign_code: s(r.campaign_code, 20),
      label: r.label, q: !!r.q, lead: !!r.lead, reason: s(r.reason, 300), label_by: 'rules', tt_sentiment: s(r.tt_sentiment, 40), tt_question: s(r.tt_question, 40) });
  }
  return { client: b.client, acc, from: b.from, to: b.to, complete: b.complete === true, rows };
}

export function mergePush(p, stored, nowIso) {
  const byKey = new Map((stored || []).map((r) => [r.key, r]));
  const upserts = [], counts = { new: 0, changed_status: 0, same: 0, gone: 0 };
  for (const r of p.rows) {
    const o = byKey.get(r.key);
    if (!o) { counts.new++; upserts.push({ ...r, first_seen: nowIso, last_seen: nowIso, status_at: nowIso }); continue; }
    const moved = o.status !== r.status; if (moved) counts.changed_status++; else counts.same++;
    upserts.push({ ...r, first_seen: o.first_seen, last_seen: nowIso, status_at: moved ? nowIso : o.status_at,
      label_override: o.label_override ?? null, override_by: o.override_by ?? null, override_at: o.override_at ?? null });
  }
  const gone = [];
  if (p.complete) {
    const inPush = new Set(p.rows.map((r) => r.key));
    for (const o of stored || []) {
      const day = new Date(Date.parse(o.created_at) + 3 * 3600e3).toISOString().slice(0, 10);
      if (day >= p.from && day <= p.to && !inPush.has(o.key) && o.status !== 'gone') { gone.push(o.key); counts.gone++; }
    }
  }
  return { upserts, gone, counts };
}

export function pendingFor(reqs, comments, clients, nowMs) {
  const want = new Set((clients || []).filter((c) => TTC_CLIENTS[c]));
  const cm = new Map((comments || []).map((c) => [c.key, c]));
  const reads = [], acts = [];
  for (const r of reqs || []) {
    if (r.state !== 'pending' || !want.has(r.client_id)) continue;
    if (nowMs - Date.parse(r.requested_at) > 24 * 3600e3) continue;
    if (r.action === 'read') { reads.push({ id: r.id, client: r.client_id, at: r.requested_at }); continue; }
    if (r.action !== 'hide' && r.action !== 'unhide') continue;
    const c = cm.get(r.key); if (!c) continue;
    acts.push({ id: r.id, client: r.client_id, key: r.key, action: r.action, content: c.content, created_at: c.created_at, ad_id: c.ad_id, status: c.status });
  }
  return { reads, acts };
}

export function resultUpdate(req, b, nowIso) {
  if (!req || req.state !== 'pending' && req.state !== 'running') throw new TtcErr(409, 'not_pending', 'الطلب ده مش مستني', 'Request is not pending');
  if (b.state !== 'done' && b.state !== 'failed') throw bad('state لازم done أو failed', 'state must be done|failed');
  const target = req.action === 'hide' ? /^hidden/ : /^public$/;
  let state = b.state, reason = s(b.reason, 200);
  if (state === 'done' && !target.test(String(b.status_after || ''))) { state = 'failed'; reason = 'done without the asked status (' + s(b.status_after, 30) + ')'; }
  const upd = { state, reason, status_before: s(b.status_before, 30), status_after: s(b.status_after, 30), dialog: s(b.dialog, 30), done_at: nowIso };
  const comment = state === 'done' ? { status: b.status_after, status_at: nowIso } : null;
  return { upd, comment };
}
