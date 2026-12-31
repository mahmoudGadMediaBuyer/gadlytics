// GADLYTICS — snap-plan (Dec 31 2026): «خطة بداية بكرة» for ملبي's active Snap ad sets, every night 23:45 Riyadh.
// READ-ONLY on Snap: it never calls the Snap API. It refreshes today's spend (camp-refresh), reads camp_struct + ad_daily +
// khzama_link_daily (revenue = Khzama only), writes docs 'sys/snapplan' and sends ONE push. Nothing is applied — Mahmoud taps «طبّق».
// Rules (tamkeen-optimize/snapchat.md §5, learned from the benchmark account): open the day with the target that held
// (−10% if the day ran expensive, +10% if it was good but slow); budget ≈ 2–2.5× the expected daily spend, never cut at night.
// Wafd Al-Rahman accounts are excluded by id (red line — read-only, another employee owns them).
import { createClient } from "jsr:@supabase/supabase-js@2";
const VERSION = "1.0.2";
const CLIENT = "3sa3k1k", OWN_KZ = ["snap"];
const WAFD = new Set(["060d5ef9-e378-45bb-a92b-8e76ece24db9", "94dfa582-5ecc-46e0-83f2-318d3b97225e", "92c65dbc-a42c-424d-9d38-382aeb92e58f"]);
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-key", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...cors, "content-type": "application/json" } });
const env = (k: string) => Deno.env.get(k) || "";
const SITE = "https://mahmoudgadmediabuyer.github.io/gadlytics/";
const DAY = 86400e3, riy = (ms = Date.now()) => new Date(ms + 3 * 3600e3);
const dayOf = (ms = Date.now()) => riy(ms).toISOString().slice(0, 10);
const addDay = (d: string, n: number) => new Date(Date.parse(d + "T00:00:00Z") + n * DAY).toISOString().slice(0, 10);
const fmt = (n: number) => Math.round(n).toLocaleString("en-US");

async function callFn(name: string, body: unknown) {
  const r = await fetch(env("SUPABASE_URL") + "/functions/v1/" + name, { method: "POST", headers: { "content-type": "application/json", Authorization: "Bearer " + env("SUPABASE_SERVICE_ROLE_KEY") }, body: JSON.stringify(body) });
  return await r.json().catch(() => ({ ok: false, error: "HTTP " + r.status }));
}
async function pageAll(q: any) { const out: any[] = []; for (let i = 0; ; i += 1000) { const { data, error } = await q.range(i, i + 999); if (error || !data) break; out.push(...data); if (data.length < 1000) break; } return out; }
async function gateOk(req: Request, sb: any) {
  const srk = env("SUPABASE_SERVICE_ROLE_KEY"), bearer = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (srk && bearer === srk) return true;
  const k = req.headers.get("x-cron-key") || ""; if (k.length < 32) return false;
  const { data } = await sb.from("app_secrets").select("value").eq("name", "CRON_KEY").maybeSingle();
  return !!data?.value && data.value === k;
}
// round a budget in the account's currency: SAR → 50 under 1,000, 100 under 10,000, else 1,000 (season style); USD → 5/10/100
function roundBud(v: number, usd: boolean, season: boolean) {
  const st = usd ? (v < 200 ? 5 : v < 2000 ? 10 : 100) : season ? 1000 : (v < 1000 ? 50 : v < 10000 ? 100 : 1000);
  return Math.max(st, Math.round(v / st) * st);
}
const r2 = (v: number) => Math.round(v * 100) / 100;

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const sb = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
  if (!(await gateOk(req, sb))) return json({ ok: false, error: "unauthorized" }, 401);
  let b: any = {}; try { b = await req.json(); } catch { /* cron {} */ }
  const dry = !!b?.dry, noPush = !!b?.noPush || dry;
  const D = dayOf(), Y = addDay(D, -1), W0 = addDay(D, -7);
  const ref = b?.skipRefresh ? null : await callFn("camp-refresh", { client: CLIENT, from: D, to: D }).catch(e => ({ ok: false, error: String(e) }));

  const [{ data: app }, { data: sea }] = await Promise.all([
    sb.from("docs").select("data").eq("path", "config/app").maybeSingle(),
    sb.from("docs").select("data").eq("path", "sys/season").maybeSingle(),
  ]);
  const cl = (app?.data?.clients || []).find((c: any) => c.id === CLIENT) || {};
  const th = { alarm: +cl.roasAlarm || 2.0, min: +cl.roasMin || 2.1, good: +cl.roasGood || 2.8 };
  const season = !!(sea?.data && (sea.data.on || sea.data.active));

  const struct = await pageAll(sb.from("camp_struct").select("level,id,parent_id,account_id,name,camp_no,status,daily_budget,bid_type,bid").eq("client_id", CLIENT).eq("platform", "snap").in("level", ["campaign", "adset"]).order("id"));
  const campOn = new Set(struct.filter(s => s.level === "campaign" && String(s.status).toLowerCase() === "active").map(s => s.id));
  const sets = struct.filter(s => s.level === "adset" && String(s.status).toLowerCase() === "active" && campOn.has(s.parent_id) && !WAFD.has(String(s.account_id)));
  const camps = new Map(struct.filter(s => s.level === "campaign").map(s => [s.id, s]));
  // camp_no is often empty on ad-set rows → take it from the parent campaign (camp_no or «MGG-12345» in its name)
  const noOf = (s: any) => { const c: any = camps.get(s.parent_id) || {}; return s.camp_no || c.camp_no || ((/\b([A-Z]{2,4}-\d{4,6})\b/.exec(String(c.name || s.name || "")) || [])[1]) || null; };
  for (const s of sets) s.camp_no = noOf(s);
  if (!sets.length) {
    const out = { ok: true, version: VERSION, at: new Date().toISOString(), day: addDay(D, 1), rows: [], note: "مفيش Ad set شغال على سناب" };
    if (!dry) await sb.from("docs").upsert({ path: "sys/snapplan", coll: "sys", data: out, updated_at: new Date().toISOString() });
    return json(out);
  }
  const ids = sets.map(s => s.id), nos = [...new Set(sets.map(s => s.camp_no).filter(Boolean))];
  const ad = await pageAll(sb.from("ad_daily").select("date,adset_id,spend,fx,currency").eq("client_id", CLIENT).eq("platform", "snap").in("adset_id", ids).gte("date", W0).lte("date", D).order("date"));
  const kz = nos.length ? await pageAll(sb.from("khzama_link_daily").select("date,camp_no,custom,amount,donations,pulled_at").eq("client_id", CLIENT).in("platform", OWN_KZ).in("camp_no", nos).gte("date", W0).lte("date", D).order("link_id")) : [];
  const kzAt = kz.reduce((m, r) => Math.max(m, Date.parse(r.pulled_at || "") || 0), 0);

  const nSetsOf = (pid: string) => struct.filter(s => s.level === "adset" && s.parent_id === pid && String(s.status).toLowerCase() === "active").length;
  const zero = () => ({ s: 0, r: 0, o: 0 });
  const rows: any[] = [];
  for (const s of sets) {
    const usd = /usd/i.test(String((ad.find(a => a.adset_id === s.id) || {}).currency || "")) || false;
    const fx = usd ? 3.75 : 1;
    const per: Record<string, any> = { t: zero(), y: zero(), w: zero() };
    for (const a of ad.filter(a => a.adset_id === s.id)) {
      const sar = (+a.spend || 0) * (+a.fx || fx); const k = a.date === D ? "t" : a.date === Y ? "y" : "w";
      per[k].s += sar; if (k !== "t" && a.date >= W0 && a.date < D) { /* y also counts in 7d */ if (k === "y") per.w.s += sar; }
    }
    const single = nSetsOf(s.parent_id) <= 1, nm = String(s.name || "").toLowerCase();
    let matched = 0;
    for (const r of kz.filter(r => r.camp_no === s.camp_no)) {
      const cu = String(r.custom || "").toLowerCase();
      const mine = single || (cu && (nm.includes(cu) || cu.includes(nm)));
      if (!mine) continue; matched++;
      const k = r.date === D ? "t" : r.date === Y ? "y" : "w";
      per[k].r += +r.amount || 0; per[k].o += +r.donations || 0;
      if (k === "y") { per.w.r += +r.amount || 0; per.w.o += +r.donations || 0; }
    }
    const R = (v: any) => v.s >= 1 && v.r > 0 ? v.r / v.s : (v.s >= 1 ? 0 : null);
    const tR = R(per.t), yR = R(per.y), wR = R(per.w);
    const revOK = single || matched > 0;
    const bid = +s.bid || 0, bud = +s.daily_budget || 0;   // account currency
    // today first (Mahmoud, Dec 31): a day counts once it spent max(100 SAR, 2× target); else yesterday; else the last 7 days
    const enough = Math.max(100, 2 * bid * fx);
    const base = !revOK ? null : per.t.s >= enough ? tR : per.y.s >= enough ? yR : per.w.s >= 300 ? wR : null;
    const baseLbl = per.t.s >= enough ? "النهارده" : per.y.s >= enough ? "امبارح" : "آخر ٧ أيام";
    const expSar = Math.max(per.t.s, per.y.s, per.w.s / 7), exp = expSar / fx;
    const slow = bud > 0 && per.t.s / fx < 0.5 * bud;
    let bidTo = bid, budTo = bud; const why: string[] = [];
    if (base == null) why.push(!revOK ? "مش لاقي لينكات خزامى للـ Ad set ده — مفيش حكم" : "صرف قليل — مفيش حكم، ابدأ بنفس القيم");
    else if (base >= th.good) {
      why.push(`ROAS ${baseLbl} ${base.toFixed(2)}x فوق «كويس» ${th.good}x`);
      if (bid && slow) { bidTo = r2(bid * 1.1); why.push(`بس صرف ${Math.round(per.t.s / fx / bud * 100)}% بس من البادجت → علّي التارجت ١٠%`); }
      else why.push("التارجت ده ماسك — ابدأ بيه");
      budTo = Math.max(bud, roundBud(exp * 2.25, usd, season)); if (budTo > bud) why.push(`البادجت ≈ ٢.٢٥× الصرف المتوقع (${fmt(expSar)} ريال)`);
    } else if (base >= th.min) {
      why.push(`ROAS ${baseLbl} ${base.toFixed(2)}x مقبول — ابدأ بنفس التارجت`);
      budTo = Math.max(bud, roundBud(exp * 2, usd, season)); if (budTo > bud) why.push(`البادجت ≈ ٢× الصرف المتوقع (${fmt(expSar)} ريال) عشان ماتتخنقش الصبح`);
    } else if (base >= th.alarm) {
      why.push(`ROAS ${baseLbl} ${base.toFixed(2)}x بين الإنذار والمقبول — نفس القيم وراقبها الصبح`);
    } else {
      if (bid) { bidTo = r2(bid * 0.9); why.push(`ROAS ${baseLbl} ${base.toFixed(2)}x تحت الإنذار ${th.alarm}x → نزّل التارجت ١٠%`); }
      else why.push(`ROAS ${baseLbl} ${base.toFixed(2)}x تحت الإنذار ومفيش تارجت — البادجت زي ما هو`);
    }
    const c = camps.get(s.parent_id) || {};
    rows.push({ adset_id: s.id, campaign_id: s.parent_id, camp_no: s.camp_no, name: s.name, account_id: s.account_id, usd,
      bid_type: s.bid_type, bid_now: bid || null, bid_to: bid ? bidTo : null, bud_now: bud || null, bud_to: bud ? budTo : null,
      today: per.t, yday: per.y, w7: per.w, roas: { t: tR, y: yR, w: wR, base, baseLbl }, why: why.join(" · "), camp_name: (c as any).name || null,
      change: (bid && bidTo !== bid) || (bud && budTo !== bud) });
  }
  rows.sort((a, b2) => Number(b2.change) - Number(a.change) || (b2.today.s - a.today.s));
  const out = { ok: true, version: VERSION, at: new Date().toISOString(), day: addDay(D, 1), th, season, kzAt: kzAt ? new Date(kzAt).toISOString() : null,
    refresh: ref ? (ref.ok === false ? "فشل: " + String(ref.error || "").slice(0, 80) : "ok") : "skipped", rows };
  if (!dry) await sb.from("docs").upsert({ path: "sys/snapplan", coll: "sys", data: out, updated_at: new Date().toISOString() });

  let push: any = null;
  if (!noPush) {
    const ch = rows.filter(r => r.change), cur = (r: any) => r.usd ? "$" : "";
    const line = (r: any) => r.camp_no + ": " + [r.bid_to != null && r.bid_to !== r.bid_now ? `تارجت ${cur(r)}${r.bid_now} ← ${r.bid_to}` : null, r.bud_to != null && r.bud_to !== r.bud_now ? `بادجت ${cur(r)}${fmt(r.bud_now)} ← ${fmt(r.bud_to)}` : null].filter(Boolean).join(" · ");
    const body = ch.length ? ch.slice(0, 3).map(line).join("\n") + (ch.length > 3 ? `\n+${ch.length - 3} كمان` : "") : `${rows.length} Ad set شغال — ابدأ بكرة بنفس القيم`;
    push = await callFn("push", { action: "send", to: "all", kind: "plan", rule: "plan", client: CLIENT, platform: "snap", obj: "snapplan:" + out.day,
      title: "خطة بداية بكرة · سناب", body, url: SITE + "?p=campperf&sr=plan", tag: "snapplan" }).catch(e => ({ ok: false, error: String(e) }));
  }
  return json({ ...out, push: push ? { ok: push.ok, sent: push.sent ?? push.n ?? null } : null });
});
