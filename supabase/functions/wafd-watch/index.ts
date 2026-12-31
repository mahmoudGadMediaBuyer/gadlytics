// GADLYTICS — wafd-watch (Dec 31 2026): every-30-min READ-ONLY snapshot of the benchmark Snap accounts (وفد الرحمن).
// RED LINE: these accounts belong to another employee. This function only ever sends HTTP GET to Snap (enforced in snapGet),
// never touches camp-apply, and writes only to the private table public.wafd_snap (not exposed to the site, never in the repo data).
// Diffing consecutive snapshots gives his edits (bid / budget / status, and when), next to his spend — the changelog API is 403 for us.
import { createClient } from "jsr:@supabase/supabase-js@2";
const VERSION = "1.0.0";
const ACCTS = ["060d5ef9-e378-45bb-a92b-8e76ece24db9", "94dfa582-5ecc-46e0-83f2-318d3b97225e", "92c65dbc-a42c-424d-9d38-382aeb92e58f"];
const API = "https://adsapi.snapchat.com/v1", TOKEN_URL = "https://accounts.snapchat.com/login/oauth2/access_token";
const env = (k: string) => Deno.env.get(k) || "";
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });

async function gateOk(req: Request, sb: any) {
  const srk = env("SUPABASE_SERVICE_ROLE_KEY"), bearer = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (srk && bearer === srk) return true;
  const k = req.headers.get("x-cron-key") || ""; if (k.length < 32) return false;
  const { data } = await sb.from("app_secrets").select("value").eq("name", "CRON_KEY").maybeSingle();
  return !!data?.value && data.value === k;
}
// same token cache as camp-apply / camp-refresh (sys_kv snap_access); refresh only when expired
async function token(sb: any) {
  const { data } = await sb.from("sys_kv").select("v").eq("k", "snap_access").maybeSingle();
  if (data?.v) { try { const a = JSON.parse(data.v); if (a.exp > Date.now() + 60e3) return a.tok; } catch { /* refresh */ } }
  const { data: s } = await sb.from("app_secrets").select("name,value").in("name", ["SNAP_CLIENT_ID", "SNAP_CLIENT_SECRET", "SNAP_REFRESH_TOKEN"]);
  const m: any = Object.fromEntries((s || []).map((r: any) => [r.name, r.value]));
  const rt = m.SNAP_REFRESH_TOKEN || env("SNAP_REFRESH_TOKEN"); if (!m.SNAP_CLIENT_ID || !m.SNAP_CLIENT_SECRET || !rt) throw new Error("snap secrets missing");
  const r = await fetch(TOKEN_URL, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "refresh_token", client_id: m.SNAP_CLIENT_ID, client_secret: m.SNAP_CLIENT_SECRET, refresh_token: rt }) });
  if (!r.ok) throw new Error("snap token HTTP " + r.status);
  const t = await r.json(), now = new Date().toISOString();
  await sb.from("sys_kv").upsert([{ k: "snap_access", v: JSON.stringify({ tok: t.access_token, exp: Date.now() + (Number(t.expires_in || 1800) - 120) * 1000 }), updated_at: now }], { onConflict: "k" });
  if (t.refresh_token && t.refresh_token !== m.SNAP_REFRESH_TOKEN) await sb.from("app_secrets").upsert({ name: "SNAP_REFRESH_TOKEN", value: t.refresh_token, updated_at: now }, { onConflict: "name" });
  return t.access_token;
}
async function snapGet(tok: string, path: string, params: Record<string, string> = {}) {
  const u = new URL(API + path); for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  const r = await fetch(u.toString(), { method: "GET", headers: { Authorization: "Bearer " + tok } });   // GET only — never anything else
  const t = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(path + " HTTP " + r.status + " " + String(t?.debug_message || "").slice(0, 120));
  return t;
}

Deno.serve(async (req: Request) => {
  const sb = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
  if (!(await gateOk(req, sb))) return json({ ok: false, error: "unauthorized" }, 401);
  let b: any = {}; try { b = await req.json(); } catch { /* cron */ }
  const dry = !!b?.dry, ts = new Date().toISOString(), out: any[] = [], rows: any[] = [];
  const tok = await token(sb);
  for (const acct of ACCTS) {
    try {
      const a = await snapGet(tok, "/adaccounts/" + acct);
      const tz = a?.adaccounts?.[0]?.adaccount?.timezone || "Asia/Riyadh", cur = a?.adaccounts?.[0]?.adaccount?.currency || "";
      const sq = await snapGet(tok, "/adaccounts/" + acct + "/adsquads", { limit: "1000" });
      const list = (sq.adsquads || []).map((x: any) => x.adsquad).filter((x: any) => x && (x.status === "ACTIVE" || Date.parse(x.updated_at || "") > Date.now() - 3 * 86400e3));
      // today's spend per ad squad (account time zone day)
      const day = new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);
      let spend: Record<string, number> = {};
      if (list.length) {
        try {
          const st = await snapGet(tok, "/adaccounts/" + acct + "/stats", { granularity: "TOTAL", breakdown: "adsquad", fields: "spend,impressions,swipes", start_time: day + "T00:00:00", end_time: new Date(Date.parse(day) + 86400e3).toISOString().slice(0, 10) + "T00:00:00" });
          for (const e of st?.total_stats?.[0]?.total_stat?.breakdown_stats?.adsquad || []) spend[e.id] = (e.stats?.spend || 0) / 1e6;
        } catch (e) { out.push({ acct: acct.slice(0, 8), stats_err: String(e).slice(0, 120) }); }
      }
      for (const x of list) rows.push({ ts, account_id: acct, currency: cur, adsquad_id: x.id, campaign_id: x.campaign_id, name: x.name, status: x.status,
        bid: x.bid_micro != null ? x.bid_micro / 1e6 : null, bid_strategy: x.bid_strategy || null, budget: x.daily_budget_micro != null ? x.daily_budget_micro / 1e6 : null,
        sq_updated_at: x.updated_at || null, spend_today: spend[x.id] ?? null, tz });
      out.push({ acct: acct.slice(0, 8), squads: list.length, active: list.filter((x: any) => x.status === "ACTIVE").length });
    } catch (e) { out.push({ acct: acct.slice(0, 8), err: String(e).slice(0, 160) }); }
  }
  if (!dry && rows.length) { const { error } = await sb.from("wafd_snap").insert(rows); if (error) out.push({ insert_err: error.message }); }
  return json({ ok: true, version: VERSION, ts, rows: rows.length, accounts: out });
});
