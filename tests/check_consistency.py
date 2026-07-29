#!/usr/bin/env python3
"""
check_consistency.py — guard against parameter drift between artifacts.

model.js DEFAULTS is the single source of truth. It is easy to change it and forget to
propagate, leaving an artifact silently stale (this has happened). This test fails loudly
when any artifact disagrees with DEFAULTS.

Checks:
  1. data/assumptions_v5.json matches model.js DEFAULTS exactly
  2. build/build_v2_p1.py hardcoded Inputs values match DEFAULTS
  3. dist/RLC_Cockpit.html has the current DEFAULTS inlined
  4. JS and Python engines agree on the headline numbers

Usage:  python3 tests/check_consistency.py
"""
from __future__ import annotations
import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

fails: list[str] = []


def check(ok: bool, msg: str) -> None:
    print(f"  {'ok  ' if ok else 'FAIL'} {msg}")
    if not ok:
        fails.append(msg)


def js_defaults() -> dict:
    """Read DEFAULTS out of model.js via node (authoritative)."""
    code = ('const {DEFAULTS}=require(process.argv[1]);'
            'process.stdout.write(JSON.stringify(DEFAULTS));')
    res = subprocess.run(["node", "-e", code, str(ROOT / "src" / "model.js")],
                         capture_output=True, text=True, check=True)
    return json.loads(res.stdout)


print("=== CHECK 1: assumptions_v5.json mirrors model.js DEFAULTS ===")
D = js_defaults()
A = json.loads((ROOT / "data" / "assumptions_v5.json").read_text())
diffs = [k for k in set(D) | set(A) if D.get(k) != A.get(k)]
check(not diffs, f"assumptions_v5.json matches DEFAULTS ({len(D)} params)"
      + (f" — drift: {diffs}" if diffs else ""))

print("\n=== CHECK 2: Excel builder hardcoded inputs match DEFAULTS ===")
p1 = (ROOT / "build" / "build_v2_p1.py").read_text()
rows = re.findall(r'\(\s*"([A-Za-z0-9_]+)",\s*"[^"]*",\s*([0-9.]+)\s*,', p1)
drift = []
for key, val in rows:
    if key in D and isinstance(D[key], (int, float)):
        if abs(float(val) - float(D[key])) > 1e-12:
            drift.append(f"{key}: builder={val} vs DEFAULTS={D[key]}")
check(not drift, f"{len(rows)} hardcoded builder inputs match DEFAULTS"
      + (f" — drift: {drift}" if drift else ""))

print("\n=== CHECK 3: shipped cockpit has current DEFAULTS inlined ===")
dist = ROOT / "dist" / "RLC_Cockpit.html"
if not dist.exists():
    check(False, "dist/RLC_Cockpit.html missing — run build/assemble_cockpit.py")
else:
    html = dist.read_text(encoding="utf-8")
    spot = {}
    for key in ("bureau", "ulOwn", "ulOpen", "fee", "churn"):
        m = re.search(rf"\b{key}:\s*([0-9.]+)", html)
        spot[key] = float(m.group(1)) if m else None
    bad = [f"{k}: cockpit={v} vs DEFAULTS={D[k]}"
           for k, v in spot.items() if v is None or abs(v - float(D[k])) > 1e-12]
    check(not bad, "cockpit inlined params match DEFAULTS" + (f" — drift: {bad}" if bad else ""))
    check("https://" not in html and "http://" not in html,
          "cockpit is offline-hardened (no external URLs)")

print("\n=== CHECK 4: JS and Python engines agree ===")
from engine_v5 import simulate, load_params, load_curves  # noqa: E402

code = ('const {simulate,DEFAULTS}=require(process.argv[1]);const r=simulate(DEFAULTS);'
        'process.stdout.write(JSON.stringify({beCash:r.beCash,beStat:r.beStat,'
        'beOp:r.beOp,cum:r.cum[35],netActive:r.netActive[35]}));')
res = subprocess.run(["node", "-e", code, str(ROOT / "src" / "model.js")],
                     capture_output=True, text=True, check=True)
J = json.loads(res.stdout)
r = simulate(load_params(), load_curves())
for k in ("beCash", "beStat", "beOp"):
    check(J[k] == r[k], f"{k}: JS={J[k]} Python={r[k]}")
for k, idx in (("cum", 35), ("netActive", 35)):
    rel = abs(J[k] - r[k][idx]) / (abs(J[k]) or 1)
    check(rel < 1e-9, f"{k} M36: JS={J[k]:,.2f} Python={r[k][idx]:,.2f} (rel {rel:.1e})")

print()
print("ALL CONSISTENCY CHECKS PASSED" if not fails else f"{len(fails)} CHECK(S) FAILED")
sys.exit(1 if fails else 0)
