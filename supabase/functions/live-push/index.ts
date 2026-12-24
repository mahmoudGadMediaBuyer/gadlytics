// GADLYTICS · live-push — receives what the Chrome extension «khzama-live» READ FROM THE PAGE (no platform API, no tokens):
//   • TikTok Ads Manager (ad level = one row per ad group for Smart+) for ديمان and ملبي  → ad_daily (public.live_tiktok_merge)
//   • ديمان backend dashboard.dimaan.sa/admin/marketing/statistics (today + 3 days back)   → conv_daily channel 'backend'
//   • 1.3.0 (Dec 2 2026): ديمان Salla merchant home s.salla.sa (daily chart of this month)   → conv_daily channel 'web' (source salla)
//   • 1.4.0 (Dec 3 2026): ديمان Apple Ads campaigns report (app-ads.apple.com, Asia/Riyadh) → ad_daily platform asa (USD × 3.75)
//     and the TikTok rows' own campaign / ad group status + budget → camp_struct (TikTok's API app was rejected)
// then rebuilds the entries of the client (rebuild_entries_dm1n4an / rebuild_entries_3sa3k1k) so the site and the
// phone / iPad app show the new numbers on the next read. It also tells the extension when the site asked for a refresh
// («تحديث الأرقام» → sys/campreq, «حدّث كل حاجة» → sys/pullreq) and closes that request (1.6.0: a Khzama request only through /kzdone).
// Auth = the extension's own key (api_keys, scope khzama; x-api-key header only). verify_jwt ON (anon key in Authorization).
// Nothing on any ad account is changed. Heartbeat + per-source state: docs sys/live_sync.
import { createClient } from "jsr:@supabase/supabase-js@2";

const VERSION = "1.6.3";
const env = (k: string) => Deno.env.get(k) || "";
const SB_URL = env("SUPABASE_URL"), SRK = env("SUPABASE_SERVICE_ROLE_KEY");
const sb = createClient(SB_URL, SRK, { auth: { persistSession: false } });
const SITE = "https://mahmoudgadmediabuyer.github.io/gadlytics/";
const DOC = "sys/live_sync";
const TT: Record<string, { client: string; name: string; currency: string }> = {
  "7267941711098494977": { client: "dm1n4an", name: "ديمان", currency: "SAR" },
  "7338783723795595266": { client: "3sa3k1k", name: "ملبي", currency: "SAR" },
};
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-api-key, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...cors, "content-type": "application/json; charset=utf-8" } });
class E extends Error { constructor(public status: number, public code: string, public ar: string) { super(ar); } }

const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Riyadh", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const addDays = (d: string, n: number) => new Date(Date.parse(d + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const num = (v: unknown) => { const n = Number(v); return isFinite(n) ? n : NaN; };

// ───────── auth: same api_keys table + hashing as gad-api; only a key with scope khzama (the extension's key) ─────────
const KEYS = new Map<string, { row: { id: number; name: string; scopes: string[] } | null; at: number }>();
const sha256 = async (s: string) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, "0")).join("");
const RL = new Map<string, number>();
async function auth(req: Request) {
  const raw = (req.headers.get("x-api-key") || "").trim();
  if (!raw) throw new E(401, "unauthorized", "ابعت مفتاح الإضافة في x-api-key");
  const h = await sha256(raw); let c = KEYS.get(h);
  if (!c || Date.now() - c.at > 30e3) {
    const { data } = await sb.from("api_keys").select("id,name,scopes").eq("key_hash", h).is("revoked_at", null).maybeSingle();
    c = { row: data ? { id: data.id, name: data.name, scopes: data.scopes || [] } : null, at: Date.now() }; KEYS.set(h, c);
  }
  if (!c.row) throw new E(401, "unauthorized", "المفتاح غلط أو اتلغى");
  if (c.row.scopes.indexOf("khzama") < 0) throw new E(403, "scope", "المفتاح ده مش مفتاح الإضافة (scope khzama)");
  return c.row;
}
function limit(k: string, ms: number) { const t = RL.get(k) || 0; if (Date.now() - t < ms) throw new E(429, "rate_limited", "استنى شوية — بدري على تحديث تاني"); RL.set(k, Date.now()); }

async function getDoc(path: string) { const { data } = await sb.from("docs").select("data").eq("path", path).maybeSingle(); return (data?.data || null) as Record<string, any> | null; }
async function setDoc(path: string, d: Record<string, unknown>) {
  const { error } = await sb.from("docs").upsert({ path, coll: "sys", data: d, updated_at: new Date().toISOString() });
  if (error) throw new E(500, "db", "خطأ في قاعدة البيانات: " + error.message);
}
// 1.6.3 (R3, ChatGPT review): compare-and-set on a REQUEST doc (sys/campreq, sys/pullreq). We read the row (data + updated_at), build the
// new state, and write it with ONE conditional UPDATE … WHERE path = p AND updated_at = <what we read> AND data->>at = <this request>.
// If the site replaced the request (new «at») or anyone else wrote in between (new updated_at), 0 rows match → nothing is written and we
// re-read (≤ 3 times). An old request can therefore never write its old object back over a newer one.
async function casReq(path: string, at: number, next: (c: Record<string, any>) => Record<string, any> | null) {
  for (let i = 0; i < 3; i++) {
    const { data: row, error: e1 } = await sb.from("docs").select("data, updated_at").eq("path", path).maybeSingle();
    if (e1) throw new E(500, "db", "خطأ في قاعدة البيانات: " + e1.message);
    const c = (row?.data || null) as Record<string, any> | null;
    if (!c || Number(c.at) !== at) return { ok: false, why: "other", c };
    const nd = next(c);
    if (!nd) return { ok: false, why: "skip", c };
    const ts = new Date(Math.max(Date.now(), (Date.parse(String(row?.updated_at)) || 0) + 1)).toISOString();
    const { data: hit, error } = await sb.from("docs").update({ data: nd, updated_at: ts })
      .eq("path", path).eq("updated_at", row?.updated_at).eq("data->>at", String(at)).select("path");
    if (error) throw new E(500, "db", "خطأ في قاعدة البيانات: " + error.message);
    if (hit && hit.length) return { ok: true, why: null, c: nd };
  }
  return { ok: false, why: "contended", c: null };
}
// 1.1.0: one atomic SQL update (public.live_sync_mark) — the extension now reads its sources in parallel, and a
// read-modify-write here would let two sources overwrite each other's state
async function mark(source: string, patch: Record<string, unknown>) {
  const { error } = await sb.rpc("live_sync_mark", { p_source: source, p_patch: patch, p_version: VERSION });
  if (error) throw new E(500, "db", "خطأ في قاعدة البيانات: " + error.message);
}
async function rebuild(client: string, from: string) {
  const fn = client === "dm1n4an" ? "rebuild_entries_dm1n4an" : "rebuild_entries_3sa3k1k";
  const { error } = await sb.rpc(fn, { p_from: from });
  if (error) throw new E(500, "db", "إعادة بناء الأرقام فشلت: " + error.message);
}

// ───────── /req — has the site asked for a refresh? ─────────
async function epReq() {
  const [c, p, d, cs]: any[] = await Promise.all([getDoc("sys/campreq"), getDoc("sys/pullreq"), getDoc(DOC), getDoc("config/season")]);
  // 1.6.2: a full pull request (sys/pullreq) is only ever taken by a Claude pull session. Nobody took it for 2 h → marked expired
  // WITH a reason (never deleted), so the site stops showing it as pending and says why.
  if (p && p.status === "pending" && Date.now() - Number(p.at || 0) > 2 * 3600e3) {
    // 1.6.3: only if it is STILL that pending request (a new «حدّث كل حاجة» or a pull session taking it wins)
    const r = await casReq("sys/pullreq", Number(p.at), (x) => x.status === "pending" && Date.now() - Number(x.at || 0) > 2 * 3600e3
      ? { ...x, status: "expired", expired_at: Date.now(), expired_reason: "no_consumer_2h", expired_note: "محدش استلم طلب السحب خلال ساعتين (مفيش جلسة سحب شغالة)" } : null);
    const now = r.ok ? r.c : await getDoc("sys/pullreq");
    for (const k of Object.keys(p)) delete p[k]; if (now) Object.assign(p, now);
  }
  const pick = (x: any) => x ? { at: Number(x.at) || 0, status: x.status || null, client: x.client || null } : null;
  // 1.2.0: season mode (same rule as season-tick: !off && (on || today >= auto_start)) — the extension speeds up only while it is on
  const auto = ISO.test(String(cs?.auto_start || "")) ? String(cs?.auto_start) : "2027-01-09";
  const season = !cs?.off && (!!cs?.on || today() >= auto);
  return { today: today(), campreq: pick(c), pullreq: pick(p), sources: d?.sources || {}, season };
}

// ───────── /tiktok — one account, one day, rows = one per ad group (from the «Ad» tab of Ads Manager) ─────────
async function epTiktok(b: any) {
  const acc = String(b?.account_id || ""), cfg = TT[acc], T = today(), date = String(b?.date || "");
  if (!cfg) throw new E(400, "bad_account", "حساب تيك توك مش معروف: " + acc.slice(0, 30));
  if (date !== T && date !== addDays(T, -1)) throw new E(400, "bad_date", "التاريخ لازم يبقى النهارده أو امبارح (الرياض)");
  if (b?.currency && b.currency !== cfg.currency) throw new E(400, "currency", "العملة " + b.currency + " مش " + cfg.currency);
  const rows = Array.isArray(b?.rows) ? b.rows : null;
  if (!rows || rows.length > 1500) throw new E(400, "bad_rows", "rows لازم تبقى list (≤ 1500)");
  const out: any[] = [], seen = new Set<string>();
  for (const r of rows) {
    const ag = String(r?.adgroup_id || ""), sp = num(r?.spend), im = num(r?.impressions ?? 0), cl = num(r?.clicks ?? 0);
    if (!/^\d{6,25}$/.test(ag) || !(sp >= 0) || !(im >= 0) || !(cl >= 0)) throw new E(400, "bad_row", "صف غلط: " + ag.slice(0, 30));
    if (seen.has(ag)) throw new E(400, "dup", "ad group متكرر: " + ag); seen.add(ag);
    const s = (v: unknown, n = 600) => (v == null ? null : String(v).slice(0, n));
    out.push({ adgroup_id: ag, campaign_id: s(r.campaign_id, 30), campaign_name: s(r.campaign_name), adgroup_name: s(r.adgroup_name), ad_name: s(r.ad_name), spend: Math.round(sp * 100) / 100, impressions: Math.round(im), clicks: Math.round(cl) });
  }
  const total = num(b?.total?.spend), sum = Math.round(out.reduce((a, r) => a + r.spend, 0) * 100) / 100;
  if (!(total >= 0) || Math.abs(total - sum) > 0.05 + total * 0.001) throw new E(409, "mismatch", `مجموع الصفوف (${sum}) مش زي إجمالي الصفحة (${total}) — الصفحة غالباً مكملتش تحميل`);
  limit("tt|" + acc + "|" + date, 15e3);   // 1.7.0: 15 s (was 50) — a site press right after a timer run must not be refused
  // guard: a half-loaded page must never shrink a day (stored by MCP or an earlier read)
  const { data: st } = await sb.from("ad_daily").select("spend").eq("client_id", cfg.client).eq("date", date).eq("platform", "tiktok").eq("level", "ad").eq("account_id", acc);
  const stored = Math.round((st || []).reduce((a: number, r: any) => a + (Number(r.spend) || 0), 0) * 100) / 100;
  if (stored >= 20 && sum < stored * 0.7) throw new E(409, "guard", `الصرف الجديد (${sum}) أقل بكتير من المتخزن (${stored}) — مفيش حاجة اتغيرت`);
  const { data, error } = await sb.rpc("live_tiktok_merge", { p_client: cfg.client, p_account: acc, p_date: date, p_currency: cfg.currency, p_rows: out });
  if (error) throw new E(500, "db", "خطأ في الدمج: " + error.message);
  const struct = await ttStruct(cfg.client, acc, b?.struct);
  if (date === T) await ttHourly(cfg.client, date, out);
  await rebuild(cfg.client, date);
  await mark("tiktok_" + cfg.client, { ok_at: Date.now(), state: "ok", detail: null, [date === T ? "today" : "yesterday"]: { date, spend: sum, rows: out.length, at: Date.now() } });
  return { client: cfg.client, date, page_spend: total, struct, ...(data as Record<string, unknown>) };
}

// 1.5.0 (Dec 12 2026, «أسرع وأدق للموسم»): TikTok's cumulative spend for TODAY per campaign → public.camp_hourly, one row per
// 15-minute bucket (same shape camp-refresh writes for Meta + Snap), so «سرعة الصرف» and the spike alert cover TikTok too.
async function ttHourly(client: string, day: string, out: any[]) {
  const nowMs = Date.now(), ts = new Date(Math.floor(nowMs / 900e3) * 900e3).toISOString(), hour = new Date(nowMs + 3 * 3600e3).getUTCHours();
  const agg: Record<string, any> = {};
  for (const r of out) {
    const cno = (String(r.campaign_name || r.ad_name || "").match(/[A-Z]{2,4}-\d{4,6}/) || [null])[0];
    const k = String(r.campaign_id || cno || ""); if (!k) continue;
    const a = agg[k] || (agg[k] = { client_id: client, platform: "tiktok", campaign_id: k, camp_no: cno, date: day, ts, hour, spend: 0, impressions: 0, clicks: 0, link_clicks: 0 });
    a.spend += r.spend || 0; a.impressions += r.impressions || 0; a.clicks += r.clicks || 0; a.link_clicks += r.clicks || 0;
    if (!a.camp_no && cno) a.camp_no = cno;
  }
  const list = Object.values(agg).map((a: any) => ({ ...a, spend: Math.round(a.spend * 100) / 100 }));
  if (!list.length) return;
  const { error } = await sb.from("camp_hourly").upsert(list, { onConflict: "client_id,platform,campaign_id,ts" });
  if (error) console.log("camp_hourly tiktok", error.message);   // never blocks the spend write
}

// 1.4.0: campaign + ad group status / daily budget / bid as the Ads Manager rows show them → camp_struct (upsert, never delete)
async function ttStruct(client: string, acc: string, st: unknown) {
  if (!Array.isArray(st) || !st.length) return 0;
  if (st.length > 3000) throw new E(400, "bad_struct", "struct كبير");
  const rows: any[] = [], seen = new Set<string>(), now = new Date().toISOString();
  for (const x of st as any[]) {
    const level = String(x?.level || ""), id = String(x?.id || ""), status = String(x?.status || "");
    if ((level !== "campaign" && level !== "adset") || !/^\d{6,25}$/.test(id) || (status !== "active" && status !== "paused")) throw new E(400, "bad_struct", "صف struct غلط: " + id.slice(0, 30));
    if (seen.has(level + id)) continue; seen.add(level + id);
    const name = x?.name == null ? null : String(x.name).slice(0, 600), pid = x?.parent_id == null ? null : String(x.parent_id).slice(0, 30);
    const bud = x?.daily_budget == null ? null : num(x.daily_budget), bid = x?.bid == null ? null : num(x.bid);
    rows.push({ client_id: client, platform: "tiktok", level, id, parent_id: level === "adset" ? pid : null, account_id: acc, name,
      camp_no: name ? (name.match(/[A-Z]{2,4}-\d{4,6}/) || [null])[0] : null, status, budget_mode: level === "campaign" ? "ABO" : null,
      daily_budget: bud != null && bud > 0 ? bud : null, bid: bid != null && bid > 0 ? bid : null, updated_at: now });
  }
  // an ad group's camp_no comes from its campaign's name
  const cn = new Map(rows.filter((r) => r.level === "campaign").map((r) => [r.id, r.camp_no]));
  for (const r of rows) if (r.level === "adset" && !r.camp_no) r.camp_no = cn.get(r.parent_id) || null;
  const { error } = await sb.from("camp_struct").upsert(rows, { onConflict: "client_id,platform,level,id" });
  if (error) throw new E(500, "db", "حفظ حالات الحملات فشل: " + error.message);
  return rows.length;
}

// ───────── /asa — ديمان Apple Ads «Campaigns» report for one day (Asia/Riyadh), USD → SAR × 3.75 ─────────
// rows = [{campaign_id, name, spend, impressions, taps, installs}], total = the page's TOTALS row; stored under the same
// ad_daily key the AppsFlyer cost pull uses (account appsflyer-asa, ad_id = campaign name) so the two never double count.
const ASA_FX = 3.75;
async function epAsa(b: any) {
  const T = today(), date = String(b?.date || "");
  if (date !== T && date !== addDays(T, -1)) throw new E(400, "bad_date", "التاريخ لازم يبقى النهارده أو امبارح (الرياض)");
  if (String(b?.currency || "USD") !== "USD") throw new E(400, "currency", "العملة لازم USD");
  if (String(b?.tz || "") !== "Asia/Riyadh") throw new E(400, "tz", "تقرير Apple لازم يبقى بتوقيت Asia/Riyadh");
  const rows = Array.isArray(b?.rows) ? b.rows : null;
  if (!rows || !rows.length || rows.length > 100) throw new E(400, "bad_rows", "rows لازم تبقى 1–100");
  const out: any[] = [];
  for (const r of rows) {
    const id = String(r?.campaign_id || ""), name = String(r?.name || "").slice(0, 300), sp = num(r?.spend), im = num(r?.impressions ?? 0), tp = num(r?.taps ?? 0), ins = num(r?.installs ?? 0);
    if (!/^\d{5,20}$/.test(id) || !name || ![sp, im, tp, ins].every((v) => v >= 0)) throw new E(400, "bad_row", "صف Apple غلط: " + id.slice(0, 30));
    out.push({ id, name, sp, im, tp, ins });
  }
  const total = num(b?.total?.spend), sum = Math.round(out.reduce((a, r) => a + r.sp, 0) * 100) / 100;
  if (!(total >= 0) || Math.abs(total - sum) > 0.02) throw new E(409, "mismatch", `مجموع حملات Apple (${sum}$) مش زي TOTALS (${total}$) — الصفحة مكملتش تحميل`);
  limit("asa|" + date, 15e3);
  const { data: st } = await sb.from("ad_daily").select("spend").eq("client_id", "dm1n4an").eq("date", date).eq("platform", "asa");
  const stored = Math.round((st || []).reduce((a: number, r: any) => a + (Number(r.spend) || 0), 0) * 100) / 100, sar = Math.round(sum * ASA_FX * 100) / 100;
  if (stored >= 20 && sar < stored * 0.7) throw new E(409, "guard", `صرف Apple الجديد (${sar}) أقل بكتير من المتخزن (${stored}) — مفيش حاجة اتغيرت`);
  const now = new Date().toISOString();
  const up = out.filter((r) => r.sp > 0 || r.im > 0).map((r) => ({ client_id: "dm1n4an", date, platform: "asa", level: "ad", account_id: "appsflyer-asa",
    account_name: "Apple Ads (من الصفحة)", currency: "SAR", fx: 1, campaign_id: r.name, campaign_name: r.name, ad_id: r.name, ad_name: r.name, video_id: "",
    camp_no: (r.name.match(/[A-Z]{2,4}-?\d{4,6}/) || [null])[0], spend: Math.round(r.sp * ASA_FX * 100) / 100, impressions: Math.round(r.im), clicks: Math.round(r.tp),
    app_installs: Math.round(r.ins), pulled_at: now }));
  if (up.length) {
    const { error } = await sb.from("ad_daily").upsert(up, { onConflict: "client_id,date,platform,level,account_id,ad_id,video_id" });
    if (error) throw new E(500, "db", "خطأ في قاعدة البيانات: " + error.message);
  }
  await rebuild("dm1n4an", date);
  await mark("asa_dm1n4an", { ok_at: Date.now(), state: "ok", detail: null, [date === T ? "today" : "yesterday"]: { date, spend_usd: sum, spend: sar, rows: up.length, at: Date.now() } });
  return { date, spend_usd: sum, spend_sar: sar, rows: up.length };
}

// ───────── /backend — ديمان dashboard: [{date, orders, revenue, new_customers, new_customer_revenue}] (≤ 4 days) ─────────
async function epBackend(b: any) {
  const T = today(), days = Array.isArray(b?.days) ? b.days : null;
  if (!days || !days.length || days.length > 4) throw new E(400, "bad_days", "days لازم تبقى 1–4 أيام");
  const rows: any[] = [];
  for (const d of days) {
    const date = String(d?.date || ""), o = num(d?.orders), r = num(d?.revenue), nc = num(d?.new_customers), nr = num(d?.new_customer_revenue);
    if (!ISO.test(date) || date > T || date < addDays(T, -4)) throw new E(400, "bad_date", "تاريخ برّه آخر 4 أيام: " + date.slice(0, 12));
    if (![o, r, nc, nr].every((x) => x >= 0) || !Number.isInteger(o) || !Number.isInteger(nc) || o > 1e5 || r > 1e8) throw new E(400, "bad_row", "أرقام غلط ليوم " + date);
    rows.push({ client_id: "dm1n4an", date, channel: "backend", os: "all", source_raw: "dimaan_backend", source: "total", platform: "total", campaign: "",
      purchases: o, revenue: Math.round(r * 100) / 100, new_customers: nc, new_customer_revenue: Math.round(nr * 100) / 100, pulled_at: new Date().toISOString() });
  }
  limit("backend", 15e3);
  // guard: a day's orders never drop below half of what is stored (unless stored < 4)
  const { data: st } = await sb.from("conv_daily").select("date,purchases").eq("client_id", "dm1n4an").eq("channel", "backend").in("date", rows.map((r) => r.date));
  for (const s of st || []) { const n = rows.find((r) => r.date === s.date); if (n && Number(s.purchases) >= 4 && n.purchases < Number(s.purchases) * 0.5) throw new E(409, "guard", `طلبات ${s.date} (${n.purchases}) أقل من نص المتخزن (${s.purchases}) — مفيش حاجة اتغيرت`); }
  const { error } = await sb.from("conv_daily").upsert(rows, { onConflict: "client_id,date,channel,os,source_raw,campaign" });
  if (error) throw new E(500, "db", "خطأ في قاعدة البيانات: " + error.message);
  const from = rows.map((r) => r.date).sort()[0];
  await rebuild("dm1n4an", from);
  const t = rows.find((r) => r.date === T);
  await mark("backend_dm1n4an", { ok_at: Date.now(), state: "ok", detail: null, today: t ? { date: T, orders: t.purchases, revenue: t.revenue, new_customers: t.new_customers } : null });
  return { days: rows.map((r) => ({ date: r.date, orders: r.purchases, revenue: r.revenue, new_customers: r.new_customers, new_customer_revenue: r.new_customer_revenue })) };
}

// ───────── /salla — ديمان Salla store: [{date, orders, revenue}] (≤ 4 days, from the home «ملخص» daily chart) ─────────
async function epSalla(b: any) {
  const T = today(), days = Array.isArray(b?.days) ? b.days : null;
  if (!days || !days.length || days.length > 4) throw new E(400, "bad_days", "days لازم تبقى 1–4 أيام");
  const rows: any[] = [];
  for (const d of days) {
    const date = String(d?.date || ""), o = num(d?.orders), r = num(d?.revenue);
    if (!ISO.test(date) || date > T || date < addDays(T, -4)) throw new E(400, "bad_date", "تاريخ برّه آخر 4 أيام: " + date.slice(0, 12));
    if (!(o >= 0) || !(r >= 0) || !Number.isInteger(o) || o > 1e5 || r > 1e8) throw new E(400, "bad_row", "أرقام غلط ليوم " + date);
    rows.push({ client_id: "dm1n4an", date, channel: "web", os: "web", source_raw: "salla", source: "salla", platform: null, campaign: "",
      purchases: o, revenue: Math.round(r * 100) / 100, pulled_at: new Date().toISOString() });
  }
  limit("salla", 15e3);
  // guard: a day's orders never drop below half of what is stored (unless stored < 4)
  const { data: st } = await sb.from("conv_daily").select("date,purchases").eq("client_id", "dm1n4an").eq("channel", "web").eq("source_raw", "salla").in("date", rows.map((r) => r.date));
  for (const s of st || []) { const n = rows.find((r) => r.date === s.date); if (n && Number(s.purchases) >= 4 && n.purchases < Number(s.purchases) * 0.5) throw new E(409, "guard", `طلبات سلة ${s.date} (${n.purchases}) أقل من نص المتخزن (${s.purchases}) — مفيش حاجة اتغيرت`); }
  const { error } = await sb.from("conv_daily").upsert(rows, { onConflict: "client_id,date,channel,os,source_raw,campaign" });
  if (error) throw new E(500, "db", "خطأ في قاعدة البيانات: " + error.message);
  await rebuild("dm1n4an", rows.map((r) => r.date).sort()[0]);
  const t = rows.find((r) => r.date === T);
  await mark("salla_dm1n4an", { ok_at: Date.now(), state: "ok", detail: null, today: t ? { date: T, orders: t.purchases, revenue: t.revenue } : null });
  return { days: rows.map((r) => ({ date: r.date, orders: r.purchases, revenue: r.revenue })) };
}

// ───────── /status — {source, state: ok|login_required|error, detail} → one notification per source+state per 2 h ─────────
const SRC_AR: Record<string, string> = { tiktok_dm1n4an: "تيك توك ديمان", tiktok_3sa3k1k: "تيك توك ملبي", backend_dm1n4an: "الباك إند بتاع ديمان", salla_dm1n4an: "سلة بتاعة ديمان", asa_dm1n4an: "Apple Ads بتاع ديمان" };
async function epStatus(b: any) {
  const source = String(b?.source || ""), state = String(b?.state || ""), detail = String(b?.detail ?? "").slice(0, 300);
  if (!SRC_AR[source]) throw new E(400, "bad_source", "source مش معروف");
  if (["ok", "login_required", "error"].indexOf(state) < 0) throw new E(400, "bad_state", "state: ok | login_required | error");
  const d = (await getDoc(DOC)) || {}, prev = (d.sources || {})[source] || {}, notified = { ...(prev.notified || {}) }, now = Date.now();
  let pushed = false;
  if (state !== "ok" && now - Number(notified[state] || 0) >= 2 * 3600e3) {
    const body = state === "login_required" ? SRC_AR[source] + " محتاج تسجيل دخول في كروم — التحديث التلقائي واقف" : "التحديث التلقائي من " + SRC_AR[source] + " واقف: " + (detail || "خطأ");
    try {
      const r = await fetch(SB_URL + "/functions/v1/push", { method: "POST", headers: { Authorization: "Bearer " + SRK, apikey: SRK, "content-type": "application/json" },
        body: JSON.stringify({ action: "send", to: "all", title: "GADLYTICS · تحديث تلقائي", body, url: SITE + "?p=campperf", tag: "live-" + source + "-" + state, kind: "live", urgency: "high" }) });
      pushed = r.ok; await r.body?.cancel();
    } catch { /* recorded below anyway */ }
    notified[state] = now;
  }
  await mark(source, { state, state_at: now, detail: state === "ok" ? null : detail, notified });
  return { source, state, notified: pushed };
}

// ───────── /done — the extension finished a live-sources run started by a site request ─────────
// 1.6.0 (Dec 15 2026): a request that includes Khzama (parts ["khzama"], the ملبي «تحديث الأرقام») is NOT closed here any more —
// before, it showed «تم» while Khzama had failed for 8 hours. Only the live part is marked (live_done_at); /kzdone closes it.
async function epDone(b: any) {
  const at = Number(b?.req_at) || 0, out: Record<string, unknown> = {};
  // 1.6.3: CAS — the live part is recorded on THIS request only, without undoing a Khzama answer that landed in between
  if (at) {
    let res: string | null = null;
    const r = await casReq("sys/campreq", at, (c) => {
      const waitsKz = Array.isArray(c.parts) && c.parts.indexOf("khzama") >= 0;
      if (waitsKz) { res = "live_done"; return { ...c, live_done_at: Date.now(), live: b?.summary || null }; }   // keeps whatever status it has now
      if (c.status !== "pending") return null;
      res = "done"; return { ...c, status: "done", done_at: Date.now(), done_by: "live-sync", live: b?.summary || null };
    });
    if (r.ok) out.campreq = res; else if (r.why === "contended") out.campreq = "contended";
  }
  await mark("run", { at: Date.now(), summary: b?.summary || null, errs: b?.errs && typeof b.errs === "object" ? Object.fromEntries(Object.entries(b.errs).slice(0, 10).map(([k, v]) => [String(k).slice(0, 40), String(v).slice(0, 240)])) : null, interval_min: Number(b?.interval_min) || null, enabled: b?.enabled !== false });
  return out;
}

// ───────── /kzdone — 1.6.0: the Khzama read that answered a site request → close sys/campreq with ITS result (same «at» only) ─────────
// body {req_at, state: done|unchanged|failed, code?, detail?, read_at?, stored?:{links,donations,amount}, ext?}
// request_id = "r" + at: the site writes it, the extension carries it into the read and the save (gad-api /khzama/push rid) and back here.
async function epKzDone(b: any) {
  const at = Number(b?.req_at) || 0, state = String(b?.state || "");
  if (["done", "unchanged", "failed"].indexOf(state) < 0) throw new E(400, "bad_state", "state: done | unchanged | failed");
  const c0 = await getDoc("sys/campreq");
  if (!c0 || Number(c0.at) !== at) return { campreq: "other" };                 // a newer request replaced it — that one gets its own answer
  if (c0.status !== "pending" && c0.status !== "timeout") return { campreq: c0.status };
  // 1.6.2 (ChatGPT review): «done» needs proof OF THIS REQUEST — gad-api must hold, for the request's Riyadh day, an entry
  // answered["r"+at] written by a COMPLETE snapshot (complete:true, client ملبي, scope khzama) read at/after the request.
  // Merged requests are explicit: one read answers several rids only when the push listed all of them. read_at alone is not proof.
  let proof: any = null, why: string | null = null;
  if (state !== "failed") {
    const kd = (await getDoc("sys/khzama_live")) || {}, reqDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Riyadh", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(at));
    const e = kd.days?.[reqDay]?.answered?.["r" + at];
    why = !e ? "no_save_for_request" : e.complete !== true ? "incomplete_snapshot" : e.client !== "3sa3k1k" ? "other_client" : e.scope !== "khzama" ? "other_scope"
      : !(Number(e.read_at) >= at) ? "read_before_request" : null;
    if (!why) proof = { date: reqDay, rid: "r" + at, read_at: e.read_at, saved_at: e.at, complete: true, merged: e.merged || null, verify: e.verify || null, match: e.match || null, stored: e.stored || null };
  }
  const st = b?.stored && typeof b.stored === "object" ? { links: Number(b.stored.links) || 0, donations: Number(b.stored.donations) || 0, amount: Number(b.stored.amount) || 0 } : null;
  const kz = why
    ? { state: "failed", code: "no_proof", detail: "مفيش حفظ كامل لخزامى للطلب ده (" + why + ")", read_at: Number(b?.read_at) || null, ext: b?.ext ? String(b.ext).slice(0, 20) : null, at: Date.now() }
    : { state, code: b?.code ? String(b.code).slice(0, 40) : null, detail: b?.detail ? String(b.detail).slice(0, 240) : null,
        read_at: Number(b?.read_at) || null, stored: st, ext: b?.ext ? String(b.ext).slice(0, 20) : null, at: Date.now(), proof };
  const final = why || state === "failed" ? "failed" : "done";
  // 1.6.3 (R3): the close is a compare-and-set — written only if sys/campreq is still THIS request, still open, and unchanged since read
  let seen = "";
  const r = await casReq("sys/campreq", at, (c) => {
    if (c.status !== "pending" && c.status !== "timeout") { seen = String(c.status); return null; }
    return { ...c, rid: c.rid || "r" + at, status: final, done_at: Date.now(), done_by: "khzama", kz };
  });
  if (!r.ok) return { campreq: r.why === "other" ? "other" : r.why === "skip" ? seen || "closed" : "contended" };
  return why ? { campreq: "failed", code: "no_proof", why } : { campreq: final };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    if (req.method !== "POST") throw new E(405, "method", "POST بس");
    const path = (new URL(req.url).pathname.replace(/^.*?\/live-push/, "") || "/").replace(/\/+$/, "") || "/";
    await auth(req);
    const len = Number(req.headers.get("content-length") || 0); if (len > 512e3) throw new E(413, "too_big", "الطلب كبير");
    let b: any = {}; try { b = await req.json(); } catch { b = {}; }
    const r = path === "/req" ? await epReq() : path === "/tiktok" ? await epTiktok(b) : path === "/backend" ? await epBackend(b) : path === "/salla" ? await epSalla(b) : path === "/asa" ? await epAsa(b)
      : path === "/status" ? await epStatus(b) : path === "/done" ? await epDone(b) : path === "/kzdone" ? await epKzDone(b) : (() => { throw new E(404, "not_found", "مفيش endpoint بالاسم ده"); })();
    return json({ ok: true, version: VERSION, ...r });
  } catch (e) {
    const x = e instanceof E ? e : new E(500, "error", String((e as Error)?.message || e).slice(0, 200));
    return json({ ok: false, code: x.code, error_ar: x.ar }, x.status);
  }
});
