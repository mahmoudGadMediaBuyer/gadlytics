#!/usr/bin/env python3
"""GADLYTICS local assistant bridge (Dec 17 2026, Mahmoud: «شغّل كلود في النسخة المحلية بس»).

Runs ONLY while started by hand (launch.json "ai-bridge"), never as a permanent service.
Listens on 127.0.0.1:4181 and accepts requests only from the local preview (http://localhost:4180).
It turns the site's assistant request {messages, tools, tier} into one `claude -p` call
(Claude Code, Mahmoud's own Claude login, no API key, no tools, no MCP) and answers in the
same shape as the Supabase `ai` function: {content:[text|tool_use], stop_reason}.
The site's tools still run in the browser; Claude only asks for them.
No secrets are read or stored here.
"""
import json, os, subprocess, sys, tempfile, uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

PORT = 4181
ALLOWED_ORIGINS = {"http://localhost:4180", "http://127.0.0.1:4180"}
MODELS = {"quick": "haiku", "default": "sonnet", "complex": "opus"}
CWD = tempfile.mkdtemp(prefix="gad-ai-")  # empty folder: no CLAUDE.md / project files reach Claude
SCHEMA = json.dumps({
    "type": "object",
    "properties": {
        "text": {"type": "string", "description": "Final answer to the user (empty when calling tools)."},
        "tool_calls": {"type": "array", "items": {"type": "object", "properties": {
            "name": {"type": "string"}, "input": {"type": "object"}}, "required": ["name", "input"]}},
    },
})
SYSTEM = (
    "You are the assistant inside GADLYTICS, a media-buying dashboard. The conversation and the list of tools "
    "you may call are given in the user message. Tools run in the user's browser on their real data. "
    "To call tools, return tool_calls (one or more) and leave text empty; you will get their results in the next turn. "
    "When you have what you need, return the final answer in text and no tool_calls. "
    "Follow every rule written in the conversation (language, style, never invent numbers)."
)


def block_text(b):
    t = b.get("type")
    if t == "text":
        return b.get("text", "")
    if t == "tool_use":
        return "[called tool %s with %s · id %s]" % (b.get("name"), json.dumps(b.get("input", {}), ensure_ascii=False), b.get("id"))
    if t == "tool_result":
        c = b.get("content")
        if isinstance(c, list):
            c = "".join(x.get("text", "") for x in c if isinstance(x, dict))
        return "[result of tool call %s]\n%s" % (b.get("tool_use_id"), c)
    return ""


def build_prompt(messages, tools):
    out = ["# Tools you may call"]
    for t in tools or []:
        out.append("- %s: %s\n  input schema: %s" % (t.get("name"), t.get("description", ""), json.dumps(t.get("input_schema", {}), ensure_ascii=False)))
    if not tools:
        out.append("(none)")
    out.append("\n# Conversation so far")
    for m in messages:
        c = m.get("content")
        body = c if isinstance(c, str) else "\n".join(block_text(b) for b in c if isinstance(b, dict))
        out.append("## %s\n%s" % (m.get("role", "user").upper(), body))
    out.append("\n# Your turn\nReply as the ASSISTANT for the next step, using the JSON schema.")
    return "\n".join(out)


def ask_claude(messages, tools, tier):
    cmd = ["claude", "-p", build_prompt(messages, tools), "--output-format", "json",
           "--tools", "", "--model", MODELS.get(tier, "sonnet"), "--no-session-persistence",
           "--strict-mcp-config", "--system-prompt", SYSTEM, "--json-schema", SCHEMA]
    p = subprocess.run(cmd, cwd=CWD, capture_output=True, text=True, timeout=240)
    try:
        d = json.loads(p.stdout or "{}")
    except Exception:
        return {"error": (p.stderr or p.stdout or "no output")[:400], "code": "api"}
    if d.get("is_error"):
        msg = str(d.get("result") or "Claude Code error")
        code = "login" if ("authenticate" in msg.lower() or "login" in msg.lower()) else ("rate_limited" if "limit" in msg.lower() else "api")
        return {"error": msg[:400], "code": code}
    so = d.get("structured_output")
    if not isinstance(so, dict):
        try:
            so = json.loads(d.get("result") or "{}")
        except Exception:
            so = {"text": str(d.get("result") or "")}
    calls = [c for c in (so.get("tool_calls") or []) if isinstance(c, dict) and c.get("name")]
    if calls:
        content = [{"type": "tool_use", "id": "tu_" + uuid.uuid4().hex[:16], "name": c["name"], "input": c.get("input") or {}} for c in calls]
        if so.get("text"):
            content.insert(0, {"type": "text", "text": so["text"]})
        return {"content": content, "stop_reason": "tool_use"}
    return {"content": [{"type": "text", "text": so.get("text", "")}], "stop_reason": "end_turn"}


class H(BaseHTTPRequestHandler):
    def _cors(self):
        o = self.headers.get("Origin", "")
        if o in ALLOWED_ORIGINS:
            self.send_header("Access-Control-Allow-Origin", o)
            self.send_header("Access-Control-Allow-Headers", "content-type")
            self.send_header("Access-Control-Allow-Methods", "POST, GET, OPTIONS")

    def _json(self, obj, status=200):
        b = json.dumps(obj, ensure_ascii=False).encode()
        self.send_response(status); self._cors()
        self.send_header("content-type", "application/json"); self.send_header("content-length", str(len(b)))
        self.end_headers(); self.wfile.write(b)

    def do_OPTIONS(self):
        self.send_response(204); self._cors(); self.end_headers()

    def do_GET(self):
        if self.path.startswith("/health"):
            return self._json({"ok": True, "via": "claude-code"})
        self._json({"error": "not found"}, 404)

    def do_POST(self):
        if self.headers.get("Origin", "") not in ALLOWED_ORIGINS:
            return self._json({"error": "origin not allowed", "code": "origin"}, 403)
        if not self.path.startswith("/ai"):
            return self._json({"error": "not found"}, 404)
        try:
            n = int(self.headers.get("content-length") or 0)
            b = json.loads(self.rfile.read(min(n, 4_000_000)) or b"{}")
        except Exception:
            return self._json({"error": "bad body", "code": "bad"}, 400)
        msgs = b.get("messages")
        if not isinstance(msgs, list) or not msgs:
            return self._json({"error": "no messages", "code": "bad"}, 400)
        try:
            self._json(ask_claude(msgs, (b.get("tools") or [])[:12], b.get("tier") or "default"))
        except subprocess.TimeoutExpired:
            self._json({"error": "Claude took too long", "code": "timeout"})
        except Exception as e:
            self._json({"error": str(e)[:300], "code": "api"})

    def log_message(self, fmt, *a):
        sys.stdout.write("ai-bridge %s\n" % (fmt % a)); sys.stdout.flush()


if __name__ == "__main__":
    print("ai-bridge on 127.0.0.1:%d (Claude Code, local only)" % PORT, flush=True)
    ThreadingHTTPServer(("127.0.0.1", PORT), H).serve_forever()
