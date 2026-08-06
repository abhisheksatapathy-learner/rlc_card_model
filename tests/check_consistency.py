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
  4. JS and Python engines agree on EVERY array output (full-array parity), and
     expose an identical set of array-valued keys
  5. data/js_reference.json is not stale (matches live JS output)

Usage:  python3 tests/check_consistency.py   (use `python` on this Windows box)
"""
from __future__ import annotations
import json
import re
import subprocess
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

fails: list[str] = []

# --- JS/Python array-output key-set allowlist ---------------------------------
# CHECK 4 asserts the JS and Python engines expose an IDENTICAL set of array-valued
# outputs from simulate(DEFAULTS), so that a new output array added to one engine but
# not the other fails loudly instead of slipping through. Any *intended* asymmetry
# must be declared here — an explicit, named, commented decision, never a silent
# filter. Adding a new output should force a conscious choice.
#
# Discovered asymmetry as of Milestone 1: NONE. Both engines return the same 59
# array keys, so both allowlists are empty. Documented candidates that do NOT apply:
#   * shk* arrays are timed-shock diagnostics that appear only when a `shocks`
#     argument is passed to simulate(). With DEFAULTS neither engine emits them, so
#     they never enter this comparison. (Timed shock stays OFF by default — see the
#     audit.js guard.) If a future check passes a shock, list the shk* keys here.
#   * beCashSust / beOpSust / beStatSust / peakDD / peakDDStat are SCALARS, not
#     arrays, so they never enter the array key-set comparison regardless. (And the
#     current Python port returns them too, so there is no asymmetry to allow.)
JS_ONLY_ARRAY_KEYS: set[str] = set()   # array keys allowed to exist only in JS output
PY_ONLY_ARRAY_KEYS: set[str] = set()   # array keys allowed to exist only in Python output

# Full-array numerical tolerance. atol=1e-6 is a millionth of a peso; money arrays
# reach ~2.4e8, so this is strictly numerical-noise slack, not a real fudge factor.
RTOL, ATOL = 1e-9, 1e-6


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


def js_outputs() -> tuple[dict, dict]:
    """Run the JS engine once and return (array outputs, breakeven months).

    `arr` maps every Array-valued key of simulate(DEFAULTS) to its 36-month list.
    `be`  holds the integer breakeven-month indices, compared exactly (not money).
    Live engine-to-engine — independent of whether regen has been run.
    """
    code = ('const {simulate,DEFAULTS}=require(process.argv[1]);const r=simulate(DEFAULTS);'
            'const o={};for(const k of Object.keys(r))if(Array.isArray(r[k]))o[k]=r[k];'
            'process.stdout.write(JSON.stringify({arr:o,'
            'be:{beCash:r.beCash,beStat:r.beStat,beOp:r.beOp}}));')
    res = subprocess.run(["node", "-e", code, str(ROOT / "src" / "model.js")],
                         capture_output=True, text=True, check=True)
    d = json.loads(res.stdout)
    return d["arr"], d["be"]


def array_parity(a_map: dict, b_map: dict, a_name: str, b_name: str) -> tuple[float, str, list[str]]:
    """Compare two {key: 36-list} maps over their shared keys at (RTOL, ATOL).

    Returns (worst_rel, worst_desc, failures). Each failure names the array, the
    worst month, and both values — so a divergence is diagnosable, not just "mismatch".
    """
    worst_rel, worst_desc, failures = 0.0, "none", []
    for k in sorted(set(a_map) & set(b_map)):
        a = np.asarray(a_map[k], dtype=float)
        b = np.asarray(b_map[k], dtype=float)
        if a.shape != b.shape:
            failures.append(f"{k}: shape {a_name}{a.shape} vs {b_name}{b.shape}")
            continue
        absd = np.abs(a - b)
        rel = absd / np.maximum(np.abs(b), 1e-300)
        mi = int(np.argmax(rel))
        if rel[mi] > worst_rel:
            worst_rel, worst_desc = float(rel[mi]), f"{k} M{mi + 1} (rel {rel[mi]:.2e})"
        if not np.allclose(a, b, rtol=RTOL, atol=ATOL):
            j = int(np.argmax(absd))
            failures.append(f"{k}: worst M{j + 1} {a_name}={a[j]:,.6f} {b_name}={b[j]:,.6f} "
                            f"(rel {rel[j]:.2e}, abs {absd[j]:.2e})")
    return worst_rel, worst_desc, failures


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

print("\n=== CHECK 4: JS and Python engines agree (full-array parity) ===")
from engine_v5 import simulate, load_params, load_curves  # noqa: E402

J_arr, J_be = js_outputs()
r = simulate(load_params(), load_curves())
P_arr = {k: v for k, v in r.items() if isinstance(v, (list, tuple, np.ndarray))}

# 4a. The two engines must expose the SAME set of array-valued outputs (minus any
#     explicitly allowlisted asymmetry). A new output added to one engine and not the
#     other lands here.
js_keys, py_keys = set(J_arr), set(P_arr)
js_only = (js_keys - py_keys) - JS_ONLY_ARRAY_KEYS
py_only = (py_keys - js_keys) - PY_ONLY_ARRAY_KEYS
check(not js_only and not py_only,
      f"engines expose identical array key sets ({len(js_keys)} JS / {len(py_keys)} Python)"
      + (f" — JS-only (missing from Python): {sorted(js_only)}" if js_only else "")
      + (f" — Python-only (missing from JS): {sorted(py_only)}" if py_only else ""))

# 4b. Every shared array output must agree elementwise at (RTOL, ATOL).
worst_rel, worst_desc, failing = array_parity(J_arr, P_arr, "JS", "Python")
n_shared = len(js_keys & py_keys)
check(not failing,
      f"all {n_shared} array outputs match (rtol={RTOL:g}, atol={ATOL:g}); "
      f"worst rel delta {worst_rel:.2e} at {worst_desc}"
      + (f" — {len(failing)} array(s) FAILED: " + "; ".join(failing) if failing else ""))

# 4c. Breakeven months are month INDICES, not money — compared exactly.
for k in ("beCash", "beStat", "beOp"):
    check(J_be[k] == r[k], f"{k}: JS={J_be[k]} Python={r[k]} (exact month index)")

print("\n=== CHECK 5: data/js_reference.json is not stale ===")
# Catches the failure mode this project has actually been bitten by: someone changes
# DEFAULTS and forgets `node build/regen_reference.js`, leaving the reference stale.
ref = json.loads((ROOT / "data" / "js_reference.json").read_text())
ref_arr = {k: v for k, v in ref.items() if k != "_scalars"}
ref_keys = set(ref_arr)
missing = js_keys - ref_keys
extra = ref_keys - js_keys
check(not missing and not extra,
      f"js_reference.json exposes the same {len(js_keys)} array keys as live JS"
      + (f" — missing from reference (regen needed): {sorted(missing)}" if missing else "")
      + (f" — stale/orphan keys in reference: {sorted(extra)}" if extra else ""))
worst_rel5, worst_desc5, failing5 = array_parity(J_arr, ref_arr, "live", "reference")
check(not failing5,
      f"js_reference.json matches live JS ({len(js_keys & ref_keys)} arrays); "
      f"worst rel delta {worst_rel5:.2e} at {worst_desc5}"
      + (f" — reference is STALE, run `node build/regen_reference.js`: "
         + "; ".join(failing5) if failing5 else ""))

print()
print("ALL CONSISTENCY CHECKS PASSED" if not fails else f"{len(fails)} CHECK(S) FAILED")
sys.exit(1 if fails else 0)
