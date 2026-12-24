// F-tt-comments — routes for TikTok comments, served by edge function tt-comments (1.0.x, Dec 17 2026).
// Scope «ttc» (the extension key). x-api-key header only.
import { mergePush, pendingFor, resultUpdate, TtcErr, validatePush } from "./ttc-logic.mjs";

type SB = any;
const RL = new Map<string, number>();
export async function ttcRoute(path: string, b: any, key: { name: string }, sb: SB) {
  const now = new Date().toISOString();
  if (path === "/tiktok/comments") {
    const p = validatePush(b);
    const k = key.name + "|" + p.client; if (Date.now() - (RL.get(k) || 0) < 20e3) throw new TtcErr(429, "rate_limited", "قراية كل 20 ثانية بالكتير", "One push per 20 s per client");
    RL.set(k, Date.now());
    const { data: stored, error: e1 } = await sb.from("tt_comments").select("key,status,status_at,created_at,first_seen,label_override,override_by,override_at")
      .eq("client_id", p.client).gte("created_at", p.from + "T00:00:00+03:00").lte("created_at", p.to + "T23:59:59+03:00").order("key").limit(5000);
    if (e1) throw new TtcErr(500, "db", "خطأ في قاعدة البيانات", e1.message);
    const m = mergePush(p, stored || [], now);
    for (let i = 0; i < m.upserts.length; i += 500) { const { error } = await sb.from("tt_comments").upsert(m.upserts.slice(i, i + 500)); if (error) throw new TtcErr(500, "db", "خطأ في قاعدة البيانات", error.message); }
    if (m.gone.length) await sb.from("tt_comments").update({ status: "gone", status_at: now }).in("key", m.gone);
    await sb.from("tt_comment_req").update({ state: "done", done_at: now, reason: "read" }).eq("client_id", p.client).eq("action", "read").eq("state", "pending");
    const { data: prev } = await sb.from("docs").select("data").eq("path", "sys/ttc_live").maybeSingle();
    const d = prev?.data || {}; d[p.client] = { at: Date.now(), by: key.name, from: p.from, to: p.to, complete: p.complete, n: p.rows.length, ...m.counts };
    await sb.from("docs").upsert({ path: "sys/ttc_live", coll: "sys", updated_at: now, data: d });
    return { saved: m.upserts.length, ...m.counts };
  }
  if (path === "/tiktok/comments/requests") {
    const clients = Array.isArray(b?.clients) ? b.clients : [];
    const { data: reqs } = await sb.from("tt_comment_req").select("id,client_id,key,action,state,requested_at").eq("state", "pending").order("requested_at").limit(50);
    const keys = (reqs || []).map((r: any) => r.key).filter(Boolean);
    const { data: cs } = keys.length ? await sb.from("tt_comments").select("key,content,created_at,ad_id,status").in("key", keys) : { data: [] };
    const riy = (t: string) => new Date(Date.parse(t) + 3 * 3600e3).toISOString().slice(0, 19) + "+03:00";
    const out = pendingFor(reqs || [], (cs || []).map((c: any) => ({ ...c, created_at: riy(c.created_at) })), clients, Date.now());
    const { data: cfg } = await sb.from("docs").select("data").eq("path", "config/ttc").maybeSingle();
    const actsOn = b?.acts_on === true || cfg?.data?.acts_on === true;
    (out as any).acts_on = actsOn;
    if (!actsOn) { (out as any).acts_waiting = out.acts.length; out.acts = []; }
    if (out.acts.length) await sb.from("tt_comment_req").update({ state: "running" }).in("id", out.acts.map((a: any) => a.id)).eq("state", "pending");
    return out;
  }
  if (path === "/tiktok/comments/result") {
    const { data: req } = await sb.from("tt_comment_req").select("id,key,action,state").eq("id", Number(b?.id)).maybeSingle();
    const r = resultUpdate(req, b || {}, now);
    await sb.from("tt_comment_req").update(r.upd).eq("id", req.id);
    if (r.comment) await sb.from("tt_comments").update(r.comment).eq("key", req.key);
    return { state: r.upd.state };
  }
  if (path === "/tiktok/comments/status") {
    const st = String(b?.state || ""); if (!["ok", "login_required", "error"].includes(st)) throw new TtcErr(400, "bad_request", "state غلط", "Bad state");
    const { data } = await sb.from("docs").select("data").eq("path", "sys/ttc_live").maybeSingle();
    const d = data?.data || {}; d["state_" + String(b.client)] = { state: st, detail: String(b.detail || "").slice(0, 200), at: Date.now() };
    await sb.from("docs").upsert({ path: "sys/ttc_live", coll: "sys", updated_at: now, data: d });
    return { state: st };
  }
  throw new TtcErr(404, "not_found", "مفيش endpoint بالاسم ده", "No such endpoint");
}
