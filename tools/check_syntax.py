#!/usr/bin/env python3
"""Real syntax check: node --check on every inline <script> of index.html. Exit 1 on any error (Dec 7 2026: the old
new Function() loop printed errors but still exited 0, so a broken build went live)."""
import re, subprocess, sys, tempfile, os
s = open(os.path.join(os.path.dirname(__file__), '..', 'index.html')).read()
bad = 0
for i, m in enumerate(re.finditer(r'<script(?![^>]*src)[^>]*>(.*?)</script>', s, re.S)):
    with tempfile.NamedTemporaryFile('w', suffix='.js', delete=False) as f: f.write(m.group(1)); p = f.name
    r = subprocess.run(['node', '--check', p], capture_output=True, text=True); os.unlink(p)
    if r.returncode: bad += 1; print('SCRIPT', i, 'line', s[:m.start()].count('\n') + 1); print(r.stderr[:600])
print('syntax: %s' % ('FAILED' if bad else 'ok')); sys.exit(1 if bad else 0)
