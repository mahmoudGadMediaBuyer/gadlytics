// drive-list — reads a PUBLIC Google Drive folder ("anyone with the link") for GADLYTICS «ارفع من درايف».
// Input  {url}: a folder link (or a single file link). Read-only, no Google key: parses the public folder page.
// Output {root, items:[{file_id, name, mime, person, sub, path}], folders, errors}
//   person = first-level subfolder name (the influencer), sub = deeper folder names joined by " / ".
// verify_jwt = true (signed-in site users only).
const VERSION = "1.0.0";
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, apikey, content-type, x-client-info", "access-control-allow-methods": "POST, OPTIONS" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, "content-type": "application/json" } });

type Entry = { id: string; name: string; mime: string };
async function listFolder(fid: string): Promise<Entry[]> {
  const r = await fetch("https://drive.google.com/drive/folders/" + fid, { headers: { "user-agent": "Mozilla/5.0", "accept-language": "en" } });
  if (!r.ok) throw new Error("drive " + r.status);
  let s = await r.text();
  s = s.replace(/\\x22/g, '"').replace(/\\x5b/g, "[").replace(/\\x5d/g, "]").replace(/\\\//g, "/");
  const re = new RegExp('"([A-Za-z0-9_-]{25,45})",\\["' + fid.replace(/[-]/g, "\\-") + '"\\],"([^"]+)","([a-z]+/[^"]+)"', "g");
  const out: Entry[] = []; const seen = new Set<string>();
  for (const m of s.matchAll(re)) { if (seen.has(m[1])) continue; seen.add(m[1]); out.push({ id: m[1], name: decode(m[2]), mime: m[3] }); }
  return out;
}
function decode(x: string) { try { return JSON.parse('"' + x.replace(/"/g, '\\"') + '"'); } catch { return x; } }

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const { url } = await req.json();
    const fm = String(url || "").match(/\/folders\/([A-Za-z0-9_-]+)/);
    const file = String(url || "").match(/\/file\/d\/([A-Za-z0-9_-]+)/) || String(url || "").match(/[?&]id=([A-Za-z0-9_-]+)/);
    if (!fm && file) return json({ version: VERSION, root: null, items: [{ file_id: file[1], name: "", mime: "video", person: "", sub: "", path: "" }], folders: 0, errors: [] });
    if (!fm) return json({ error: "not_a_drive_link" }, 400);
    const items: any[] = []; const errors: string[] = []; let folders = 0;
    const walk = async (fid: string, trail: string[], depth: number) => {
      folders++; if (folders > 80) { errors.push("too_many_folders"); return; }
      let es: Entry[] = [];
      try { es = await listFolder(fid); } catch (e) { errors.push((trail.join("/") || "root") + ": " + (e as Error).message); return; }
      for (const e of es) {
        if (e.mime === "application/vnd.google-apps.folder") { if (depth < 3) await walk(e.id, [...trail, e.name], depth + 1); }
        else if (e.mime.startsWith("video/")) items.push({ file_id: e.id, name: e.name, mime: e.mime, person: trail[0] || "", sub: trail.slice(1).join(" / "), path: [...trail, e.name].join(" / ") });
      }
    };
    await walk(fm[1], [], 0);
    return json({ version: VERSION, root: fm[1], items, folders, errors, empty_root: folders === 1 && !items.length });
  } catch (e) { return json({ error: (e as Error).message }, 500); }
});
