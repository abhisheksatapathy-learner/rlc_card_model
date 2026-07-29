#!/usr/bin/env python3
"""
assemble_cockpit.py — build the distributable cockpit from template + model.

Inlines src/model.js into src/cockpit_template.html at the /*MODEL_JS*/ placeholder,
then applies offline hardening so the deliverable is fully self-contained: no external
fonts, no CDN, no network calls of any kind. The CEO opens one .html file, offline.

Hardening steps (must survive every rebuild):
  1. strip any Google-Fonts <link>
  2. map non-system font families to system stacks (incl. inside SVG/canvas font strings)
  3. verify zero http(s):// references remain
  4. verify every <script> block parses under node (if node is available)

Usage:  python3 build/assemble_cockpit.py
Output: dist/RLC_Cockpit.html
"""
from __future__ import annotations
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "src"
DIST = ROOT / "dist"

SYS_SANS = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif"
SYS_MONO = "ui-monospace,SFMono-Regular,Menlo,Consolas,'Courier New'"

PLACEHOLDER = "/*MODEL_JS*/"


def main() -> int:
    template = (SRC / "cockpit_template.html").read_text(encoding="utf-8")
    model = (SRC / "model.js").read_text(encoding="utf-8")

    n = template.count(PLACEHOLDER)
    if n != 1:
        print(f"FATAL: expected exactly one {PLACEHOLDER} placeholder, found {n}")
        return 1

    html = template.replace(PLACEHOLDER, model)

    # --- offline hardening ---
    html = re.sub(r"<link[^>]*fonts\.googleapis[^>]*>", "", html)
    html = html.replace("Archivo", SYS_SANS).replace("'IBM Plex Mono'", SYS_MONO)

    # --- verify: no network references ---
    urls = re.findall(r"https?://", html)
    if urls:
        print(f"FATAL: {len(urls)} external URL reference(s) remain after hardening")
        return 1

    # --- verify: every script block parses ---
    blocks = re.findall(r"<script[^>]*>(.*?)</script>", html, re.S)
    if shutil.which("node"):
        with tempfile.TemporaryDirectory() as td:
            for i, block in enumerate(blocks):
                f = Path(td) / f"block{i}.js"
                f.write_text(block, encoding="utf-8")
                res = subprocess.run(["node", "--check", str(f)],
                                     capture_output=True, text=True)
                if res.returncode != 0:
                    print(f"FATAL: script block {i} failed to parse:\n{res.stderr}")
                    return 1
        parsed = f"all {len(blocks)} script blocks parse"
    else:
        parsed = f"{len(blocks)} script blocks (node unavailable — parse check skipped)"

    DIST.mkdir(exist_ok=True)
    out = DIST / "RLC_Cockpit.html"
    out.write_text(html, encoding="utf-8")

    print(f"assembled {out.relative_to(ROOT)}  ({out.stat().st_size:,} bytes)")
    print(f"  offline-hardened: 0 external URLs | {parsed}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
