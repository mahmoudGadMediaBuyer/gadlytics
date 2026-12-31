// GADLYTICS — meta-build: builds ONE ملبي Meta campaign from a spec in one call, everything PAUSED (Dec 29 2026).
// Called by ~/.gadlytics/meta_build.py (the build agent runs that one command instead of ~25 MCP calls).
// Auth: x-api-key = a launch-scope key (public.api_keys, SHA-256) + the anon key (verify_jwt ON). The Meta token is
// META_TOKEN from Supabase secrets / public.app_secrets — it never leaves this function.
//   POST /lookup {videos:[creative ids], cities:[names]}  → video id + thumbnail per creative id (title exactly "<id>.mp4"
//                                                           or "<id>"), city keys (SA). Read-only.
//   POST /build  {spec, dry?}  → checks every hard rule (below); dry:true stops after the checks + the duplicate-name check.
//                                Otherwise creates campaign → ad sets → creatives → ads, ALL status PAUSED, then reads
//                                everything back and returns a per-object compare. Stops at the first refused create and
//                                returns what exists (all PAUSED) — never deletes, never retries a create.
//   POST /read   {campaign_id}  → the same read-back + compare for an existing campaign (no spec needed for the read).
// Hard rules (refused, not "fixed"): account 312559678073897 only (Wafd accounts blocked by name too); status PAUSED on
// every object; page 1027604850430068 + Instagram 7128170673888417 on every ad; CTA DONATE_NOW; site links OPT_OUT;
// placements facebook+instagram only; targeting_automation {advantage_audience:1, individual_setting:{geo:0}};
// links on https://store.molabi.sa/ carrying the campaign code; a campaign with the same name must not exist yet.
// Nothing here can activate or publish as active, and nothing deletes.
import { createClient } from "jsr:@supabase/supabase-js@2";
const VERSION = "1.0.1";
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-api-key, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...cors, "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
const env = (k: string) => Deno.env.get(k) || "";
const sb = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"));
const sha256 = async (s: string) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, "0")).join("");
class ApiErr extends Error { constructor(public status: number, public code: string, msg: string) { super(msg); } }

const ACCOUNT = "312559678073897";
const WAFD = ["162612193574851", "862385729228663"];
// IG: Graph API wants the Instagram business id 17841463950303909 (= molabi_mecca). 7128170673888417 is the same account
// as the Meta MCP / Ads Manager shows it — accepted on read-back, never sent (v1.0.1, Dec 30: MCP-built ads read back 1784…).
const PAGE = "1027604850430068", IG = "17841463950303909", IG_ALT = "7128170673888417", PIXEL = "9143280225721681";
const GRAPH = "https://graph.facebook.com/v21.0/";
const TA = { advantage_audience: 1, individual_setting: { geo: 0 } };
const CITY_KEYS: Record<string, string> = { riyadh: "2117479", jeddah: "2116519", dammam: "2115916", medina: "2116959" };

async function auth(req: Request) {
  const raw = (req.headers.get("x-api-key") || "").trim();
  if (!raw) throw new ApiErr(401, "unauthorized", "ابعت مفتاح الإطلاق في x-api-key");
  const { data } = await sb.from("api_keys").select("id,scopes").eq("key_hash", await sha256(raw)).is("revoked_at", null).maybeSingle();
  if (!data || !Array.isArray(data.scopes) || data.scopes.length !== 1 || data.scopes[0] !== "launch") throw new ApiErr(401, "unauthorized", "المفتاح غلط أو مش مفتاح إطلاق");
}
let TOK = "";
async function token() {
  if (TOK) return TOK;
  TOK = env("META_TOKEN");
  if (!TOK) { const { data } = await sb.from("app_secrets").select("value").eq("name", "META_TOKEN").maybeSingle(); TOK = data?.value || ""; }
  if (!TOK) throw new ApiErr(500, "no_token", "META_TOKEN مش موجود");
  return TOK;
}
async function g(path: string, params: Record<string, unknown> = {}, method = "GET") {
  const u = new URL(GRAPH + path), body = new URLSearchParams();
  const all = { ...params, access_token: await token() };
  for (const [k, v] of Object.entries(all)) { const s = typeof v === "string" ? v : JSON.stringify(v); method === "GET" ? u.searchParams.set(k, s) : body.set(k, s); }
  const r = await fetch(u, method === "GET" ? {} : { method, body });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || d.error) {
    const e = d.error || {};
    if (e.code === 190) throw new ApiErr(401, "token_expired", "توكن ميتا خلصان أو اتلغى — جدّده بـ push_meta_token.py");
    throw new ApiErr(502, "meta_" + (e.code || r.status), [e.error_user_title, e.error_user_msg || e.message].filter(Boolean).join(" — ").slice(0, 400) || ("HTTP " + r.status));
  }
  return d;
}

// ---------- lookup ----------
async function lookup(b: any) {
  const ids: string[] = (b.videos || []).map(String), cities: string[] = (b.cities || []).map(String);
  const want = new Set(ids), found: Record<string, any[]> = {};
  let after = "", pages = 0;
  while (want.size && pages < 15) {
    const d = await g(`act_${ACCOUNT}/advideos`, { fields: "id,title,picture,created_time", limit: 100, ...(after ? { after } : {}) });
    for (const v of d.data || []) {
      const t = String(v.title || "").trim();
      for (const id of ids) if (t === id + ".mp4" || t === id) (found[id] ||= []).push({ id: v.id, title: t, picture: v.picture, created: v.created_time });
    }
    for (const id of ids) if (found[id]) want.delete(id);
    after = d.paging?.cursors?.after || ""; pages++;
    if (!d.paging?.next) break;
  }
  const videos: Record<string, any> = {};
  for (const id of ids) {
    const f = found[id] || [];
    videos[id] = f.length === 1 ? { ok: true, ...f[0] } : { ok: false, why: f.length ? `${f.length} ملفات بنفس الاسم` : "مش موجود في مكتبة الحساب", matches: f };
  }
  const keys: Record<string, any> = {};
  for (const c of cities) {
    const k = CITY_KEYS[c.toLowerCase()];
    if (k) { keys[c] = { ok: true, key: k, source: "known" }; continue; }
    const d = await g("search", { type: "adgeolocation", location_types: ["city"], q: c, country_code: "SA", limit: 5 });
    const exact = (d.data || []).filter((x: any) => String(x.name).toLowerCase() === c.toLowerCase() && x.country_code === "SA");
    keys[c] = exact.length === 1 ? { ok: true, key: String(exact[0].key), source: "search", region: exact[0].region } : { ok: false, why: exact.length ? "أكتر من مدينة بنفس الاسم" : "مش لاقيها", options: (d.data || []).map((x: any) => `${x.name} (${x.region})`) };
  }
  return { videos, cities: keys };
}

// ---------- spec checks ----------
function checkSpec(s: any): string[] {
  const why: string[] = [];
  if (String(s.account) !== ACCOUNT || WAFD.includes(String(s.account))) why.push("الحساب لازم يكون Molabi [2] " + ACCOUNT);
  const code = String(s.campaign_code || "");
  if (!/^(MGG|EEB|MG)-\d{4,6}$/.test(code)) why.push("كود الحملة غلط");
  if (!String(s.campaign_name || "").startsWith(code + " |")) why.push("اسم الحملة مش بيبدأ بالكود");
  if (!["CONVERSIONS", "VALUE"].includes(s.goal)) why.push("goal لازم CONVERSIONS أو VALUE");
  if (s.budget_level !== "adset" && s.budget_level !== "campaign") why.push("budget_level");
  if (s.budget_level === "campaign" && !(s.campaign_budget_halalas > 0)) why.push("ميزانية الحملة");
  if (!Array.isArray(s.ad_sets) || !s.ad_sets.length) why.push("مفيش ad sets");
  for (const a of s.ad_sets || []) {
    const t = a.targeting || {};
    if (!a.name) why.push("ad set من غير اسم");
    if (s.budget_level === "adset" && !(a.daily_budget_halalas > 0)) why.push(`ميزانية ${a.name}`);
    if (a.bid_amount_halalas != null && !(a.bid_amount_halalas > 0)) why.push(`Target CPA ${a.name}`);
    if (JSON.stringify(t.publisher_platforms) !== JSON.stringify(["facebook", "instagram"])) why.push(`البلايسمنت ${a.name}`);
    if (JSON.stringify(t.targeting_automation) !== JSON.stringify(TA)) why.push(`Reach more people (geo) ${a.name}`);
    if (!t.geo_locations || (!t.geo_locations.cities && !t.geo_locations.countries)) why.push(`الموقع ${a.name}`);
    if (!Array.isArray(a.ads) || !a.ads.length) why.push(`${a.name} من غير إعلانات`);
    for (const ad of a.ads || []) {
      if (!ad.name || !ad.video_id || !ad.image_url) why.push(`إعلان ناقص في ${a.name}`);
      const link = String(ad.link || "");
      if (!link.startsWith("https://store.molabi.sa/") || !link.includes("affiliate=" + code + "-")) why.push(`لينك ${ad.name}`);
      if (!ad.message || !ad.title) why.push(`النص/العنوان ${ad.name}`);
    }
  }
  return [...new Set(why)];
}

const creativeSpec = (ad: any) => ({
  object_story_spec: { page_id: PAGE, instagram_user_id: IG, video_data: { video_id: ad.video_id, image_url: ad.image_url, message: ad.message, title: ad.title, call_to_action: { type: "DONATE_NOW", value: { link: ad.link } } } },
  degrees_of_freedom_spec: { creative_features_spec: { site_extensions: { enroll_status: "OPT_OUT" } } },
});
function adsetBody(s: any, a: any, campaignId: string) {
  const b: Record<string, unknown> = {
    name: a.name, campaign_id: campaignId, status: "PAUSED", billing_event: "IMPRESSIONS",
    optimization_goal: s.goal === "VALUE" ? "VALUE" : "OFFSITE_CONVERSIONS",
    promoted_object: { pixel_id: PIXEL, custom_event_type: "PURCHASE" },
    attribution_spec: [{ event_type: "CLICK_THROUGH", window_days: 7 }, { event_type: "VIEW_THROUGH", window_days: 1 }],
    targeting: a.targeting,
  };
  if (s.budget_level === "adset") {
    b.daily_budget = a.daily_budget_halalas;
    if (a.bid_amount_halalas) { b.bid_strategy = "COST_CAP"; b.bid_amount = a.bid_amount_halalas; }
    else b.bid_strategy = "LOWEST_COST_WITHOUT_CAP";
  } else if (a.bid_amount_halalas) b.bid_amount = a.bid_amount_halalas;
  return b;
}

// ---------- read-back ----------
async function readBack(campaignId: string, s?: any) {
  const c = await g(campaignId, { fields: "id,name,status,effective_status,objective,daily_budget,bid_strategy,account_id" });
  const as = await g(`${campaignId}/adsets`, { fields: "id,name,status,optimization_goal,bid_strategy,bid_amount,daily_budget,promoted_object,targeting{geo_locations,publisher_platforms,targeting_automation,age_min,age_max,locales}", limit: 100 });
  const ads = await g(`${campaignId}/ads`, { fields: "id,name,status,adset_id,creative{id,object_story_spec,degrees_of_freedom_spec,instagram_user_id}", limit: 500 });
  const rows: any[] = [], bad: string[] = [];
  const st = (o: any) => o.status === "PAUSED";
  if (!st(c)) bad.push("الحملة مش PAUSED");
  if (String(c.account_id) !== ACCOUNT) bad.push("الحساب");
  for (const a of as.data || []) {
    const t = a.targeting || {}, chk: Record<string, boolean> = {
      paused: st(a), placements: JSON.stringify(t.publisher_platforms) === JSON.stringify(["facebook", "instagram"]),
      geo_off: t.targeting_automation?.individual_setting?.geo === 0, pixel: a.promoted_object?.pixel_id === PIXEL,
    };
    const sa = s?.ad_sets?.find((x: any) => x.name === a.name);
    if (sa && s.budget_level === "adset") chk.budget = String(a.daily_budget) === String(sa.daily_budget_halalas);
    if (sa) chk.bid = sa.bid_amount_halalas ? String(a.bid_amount) === String(sa.bid_amount_halalas) : !a.bid_amount;
    rows.push({ level: "adset", id: a.id, name: a.name, ...chk });
    for (const [k, v] of Object.entries(chk)) if (!v) bad.push(`${a.name}: ${k}`);
  }
  const byAs = Object.fromEntries((as.data || []).map((a: any) => [a.id, a.name]));
  for (const ad of ads.data || []) {
    const cr = ad.creative || {}, vd = cr.object_story_spec?.video_data || {};
    const chk: Record<string, boolean> = {
      paused: st(ad), page: cr.object_story_spec?.page_id === PAGE,
      instagram: [IG, IG_ALT].includes(String(cr.object_story_spec?.instagram_user_id || cr.instagram_user_id || "")),
      cta: vd.call_to_action?.type === "DONATE_NOW",
      site_links_off: cr.degrees_of_freedom_spec?.creative_features_spec?.site_extensions?.enroll_status === "OPT_OUT",
    };
    const sa = s?.ad_sets?.find((x: any) => x.name === byAs[ad.adset_id]), sd = sa?.ads?.find((x: any) => x.name === ad.name);
    if (s) { chk.in_plan = !!sd; if (sd) { chk.link = vd.call_to_action?.value?.link === sd.link; chk.video = String(vd.video_id) === String(sd.video_id); chk.text = vd.message === sd.message && vd.title === sd.title; } }
    rows.push({ level: "ad", id: ad.id, name: ad.name, adset: byAs[ad.adset_id], ...chk });
    for (const [k, v] of Object.entries(chk)) if (!v) bad.push(`${ad.name}: ${k}`);
  }
  if (s) {
    const want = s.ad_sets.reduce((n: number, a: any) => n + a.ads.length, 0);
    if ((as.data || []).length !== s.ad_sets.length) bad.push(`عدد الـ ad sets ${(as.data || []).length}/${s.ad_sets.length}`);
    if ((ads.data || []).length !== want) bad.push(`عدد الإعلانات ${(ads.data || []).length}/${want}`);
  }
  return { campaign: { id: c.id, name: c.name, status: c.status, objective: c.objective }, rows, ok: bad.length === 0, bad };
}

// ---------- build ----------
async function build(b: any) {
  const s = b.spec || {};
  const why = checkSpec(s);
  if (why.length) return { ok: false, stage: "check", why };
  const dup = await g(`act_${ACCOUNT}/campaigns`, { fields: "id,name,status", filtering: [{ field: "name", operator: "EQUAL", value: s.campaign_name }], limit: 5 });
  if ((dup.data || []).length) return { ok: false, stage: "duplicate", why: ["فيه حملة بنفس الاسم بالفعل"], existing: dup.data };
  if (b.dry) return { ok: true, stage: "dry", plan: { adsets: s.ad_sets.length, ads: s.ad_sets.reduce((n: number, a: any) => n + a.ads.length, 0) } };

  const made: any = { campaign: null, adsets: [], ads: [] };
  try {
    const cb: Record<string, unknown> = { name: s.campaign_name, objective: "OUTCOME_SALES", buying_type: "AUCTION", special_ad_categories: [], status: "PAUSED" };
    if (s.budget_level === "campaign") { cb.daily_budget = s.campaign_budget_halalas; cb.bid_strategy = s.ad_sets.some((a: any) => a.bid_amount_halalas) ? "COST_CAP" : "LOWEST_COST_WITHOUT_CAP"; }
    else cb.is_adset_budget_sharing_enabled = false;
    made.campaign = (await g(`act_${ACCOUNT}/campaigns`, cb, "POST")).id;
    for (const a of s.ad_sets) {
      const asId = (await g(`act_${ACCOUNT}/adsets`, adsetBody(s, a, made.campaign), "POST")).id;
      made.adsets.push({ name: a.name, id: asId });
      for (const ad of a.ads) {
        const crId = (await g(`act_${ACCOUNT}/adcreatives`, { name: ad.name, ...creativeSpec(ad) }, "POST")).id;
        const adId = (await g(`act_${ACCOUNT}/ads`, { name: ad.name, adset_id: asId, creative: { creative_id: crId }, status: "PAUSED" }, "POST")).id;
        made.ads.push({ adset: a.name, name: ad.name, id: adId, creative_id: crId });
      }
    }
  } catch (e) {
    const err = e instanceof ApiErr ? { code: e.code, message: e.message } : { code: "error", message: String(e) };
    return { ok: false, stage: "create", error: err, exists: made };
  }
  const rb = await readBack(made.campaign, s);
  return { ok: rb.ok, stage: "done", exists: made, readback: rb };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  try {
    const path = new URL(req.url).pathname.replace(/^.*\/meta-build/, "") || "/";
    if (req.method === "GET") return json({ ok: true, fn: "meta-build", version: VERSION });
    await auth(req);
    const b = await req.json().catch(() => ({}));
    if (path === "/lookup") return json({ ok: true, ...(await lookup(b)) });
    if (path === "/build") return json(await build(b));
    if (path === "/read") { if (!/^\d{6,}$/.test(String(b.campaign_id || ""))) throw new ApiErr(400, "bad", "campaign_id"); return json({ ok: true, ...(await readBack(String(b.campaign_id))) }); }
    throw new ApiErr(404, "not_found", path);
  } catch (e) {
    if (e instanceof ApiErr) return json({ ok: false, code: e.code, error: e.message }, e.status);
    return json({ ok: false, code: "error", error: String(e) }, 500);
  }
});
