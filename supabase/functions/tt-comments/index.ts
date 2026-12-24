// GADLYTICS · tt-comments 1.0.0 (Dec 17 2026) — TikTok ad comments (F-tt-comments). Separate from gad-api on purpose:
// gad-api is untouched. Auth = the same api_keys table (sha256 of x-api-key), scope «ttc». Routes = ttcomments.ts.
import { createClient } from "jsr:@supabase/supabase-js@2";
import { ttcRoute } from "./ttcomments.ts";
import { TtcErr } from "./ttc-logic.mjs";
const VERSION = "1.0.1";
const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-api-key", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const out = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...cors, "content-type": "application/json; charset=utf-8" } });
const KEYS = new Map<string, { row: any; at: number }>();
const BAD = new Map<string, number[]>();
async function sha256(s: string) { const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)); return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join(""); }
async function auth(req: Request) {
  const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "?";
  const recent = (BAD.get(ip) || []).filter((t) => Date.now() - t < 600e3);
  if (recent.length >= 20) throw new TtcErr(429, "rate_limited", "محاولات كتير غلط", "Too many failed attempts");
  const raw = (req.headers.get("x-api-key") || "").trim();
  if (!raw) throw new TtcErr(401, "unauthorized", "ابعت المفتاح في x-api-key", "Send the key in x-api-key");
  const h = await sha256(raw); let c = KEYS.get(h);
  if (!c || Date.now() - c.at > 30e3) {
    const { data } = await sb.from("api_keys").select("id,name,scopes").eq("key_hash", h).is("revoked_at", null).maybeSingle();
    c = { row: data ? { id: data.id, name: data.name, scopes: data.scopes || [] } : null, at: Date.now() }; KEYS.set(h, c);
  }
  if (!c.row) { BAD.set(ip, [...recent, Date.now()]); throw new TtcErr(401, "unauthorized", "المفتاح غلط أو اتلغى", "Invalid or revoked key"); }
  if ((c.row.scopes || []).indexOf("ttc") < 0) throw new TtcErr(403, "scope", "المفتاح مالوش صلاحية التعليقات", "This key has no ttc scope");
  return c.row;
}
Deno.serve(async (req) => {
  const t0 = Date.now();
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  const path = new URL(req.url).pathname.replace(/^.*?\/tt-comments/, "") || "/";
  try {
    if (path === "/" || path === "/health") return out({ ok: true, version: VERSION });
    if (req.method !== "POST") throw new TtcErr(405, "method", "استخدم POST", "Use POST");
    const key = await auth(req);
    let b: any = null; try { b = await req.json(); } catch { /* */ }
    if (!b || typeof b !== "object" || Array.isArray(b)) throw new TtcErr(400, "bad_request", "ابعت JSON object", "Send a JSON object");
    return out({ ok: true, ...(await ttcRoute(path, b, key, sb)), version: VERSION, ms: Date.now() - t0 });
  } catch (e) {
    if (e instanceof TtcErr) return out({ ok: false, code: e.code, error: e.ar, error_ar: e.ar, error_en: e.en }, e.status);
    console.error("tt-comments", String((e as Error)?.message || e).slice(0, 300));
    return out({ ok: false, code: "server", error: "خطأ في السيرفر" }, 500);
  }
});
