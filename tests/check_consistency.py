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
  6. JS monteCarlo() (src/model.js) and Python run_monte_carlo() (src/stochastic_v5.py)
     agree STATISTICALLY (aggregate mean/percentiles across independent runs) — the two
     engines use different PRNGs (mulberry32 vs numpy default_rng) so bit-identical
     comparison is impossible by construction; see CHECK 6 below for the exact method.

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
# Discovered asymmetry: NONE. Both engines return the same 69 array keys (Milestone 5b
# package a: EMI deleted, dropped from 75), so both allowlists are empty. Documented
# candidates that do NOT apply:
#   * shk* arrays are timed-shock diagnostics that appear only when a `shocks`
#     argument is passed to simulate(). With DEFAULTS neither engine emits them, so
#     they never enter this comparison. (Timed shock stays OFF by default — see the
#     audit.js guard.) If a future check passes a shock, list the shk* keys here.
#   * beCashSust / beOpSust / beStatSust / peakDD / peakDDStat are SCALARS, not
#     arrays, so they never enter the array key-set comparison regardless. (And the
#     current Python port returns them too, so there is no asymmetry to allow.)
JS_ONLY_ARRAY_KEYS: set[str] = set()   # array keys allowed to exist only in JS output
PY_ONLY_ARRAY_KEYS: set[str] = set()   # array keys allowed to exist only in Python output

# --- CHECK 2 allowlist: builder rows naming a key absent from DEFAULTS ---------
# build/build_v2_p1.py hardcodes an Inputs row per parameter. CHECK 2 walks those rows and
# compares each against DEFAULTS. A row naming a key that ISN'T in DEFAULTS used to be
# silently skipped (`if key in D`) — that hides real staleness. Now it FAILS unless the key
# is explicitly named here, split into two groups that must never be conflated:
BUILDER_KEYS_NOT_IN_DEFAULTS: set[str] = {
    # STRUCTURAL — not staleness. eclDQ is a single 6-element array in DEFAULTS; the Excel
    # builder expands it into six scalar rows (ecl1..ecl6) for the workbook UI. There has
    # never been a matching flat DEFAULTS key for these, by design.
    "ecl1", "ecl2", "ecl3", "ecl4", "ecl5", "ecl6",
    # STALE-BY-DECISION — genuine drift, created by Milestone 2 (RLC fee -> card interchange
    # swap). Excel is explicitly out of scope for that milestone (see CLAUDE.md "Scope"), so
    # build_v2_p1.py still hardcodes the retired RLC parameters. Allowlisted, not fixed, so
    # the gap is visible rather than silently patched over in a file we were told not to touch.
    "fee", "pen", "retro", "ichg", "fxStart", "fxEnd", "fxRamp",
}

# Full-array numerical tolerance. atol=1e-6 is a millionth of a peso; money arrays
# reach ~2.4e8, so this is strictly numerical-noise slack, not a real fudge factor.
RTOL, ATOL = 1e-9, 1e-6


def check(ok: bool, msg: str) -> None:
    print(f"  {'ok  ' if ok else 'FAIL'} {msg}")
    if not ok:
        fails.append(msg)


# Milestone 2 made no-in-horizon breakeven a real, expected outcome (interchange alone does
# not cover costs): beCash/beStat/beOp can legitimately be null. JS null (json -> None) and
# Python None must compare equal to each other, but neither may equal a real month index.
def null_safe_eq(a, b) -> bool:
    """Exact equality, treating null/None as equal only to each other."""
    if a is None or b is None:
        return a is None and b is None
    return a == b


def null_safe_close(a, b) -> bool:
    """Numeric near-equality (RTOL/ATOL), with the same null handling as null_safe_eq."""
    if a is None or b is None:
        return a is None and b is None
    return abs(float(a) - float(b)) <= ATOL + RTOL * abs(float(b))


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


# Mirrors SCALAR_KEYS in build/regen_reference.js exactly — the 10 entries js_reference.json
# carries under "_scalars".
SCALAR_KEYS = ["cacOm", "appsOwn", "appsOm", "poolOwn", "poolOm",
               "bureauPerOwn", "bureauPerOm", "beCash", "beStat", "beOp"]


def js_scalars() -> dict:
    """Read the live SCALAR_KEYS diagnostic scalars out of simulate(DEFAULTS)."""
    code = ('const {simulate,DEFAULTS}=require(process.argv[1]);const r=simulate(DEFAULTS);'
            f'const keys={json.dumps(SCALAR_KEYS)};const o={{}};'
            'for(const k of keys)o[k]=r[k];process.stdout.write(JSON.stringify(o));')
    res = subprocess.run(["node", "-e", code, str(ROOT / "src" / "model.js")],
                         capture_output=True, text=True, check=True)
    return json.loads(res.stdout)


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
compared = 0
allowlisted = 0
unlisted_missing = []
for key, val in rows:
    if key in D and isinstance(D[key], (int, float)):
        compared += 1
        if abs(float(val) - float(D[key])) > 1e-12:
            drift.append(f"{key}: builder={val} vs DEFAULTS={D[key]}")
    elif key in BUILDER_KEYS_NOT_IN_DEFAULTS:
        allowlisted += 1
    else:
        # A builder row names a key that is neither in DEFAULTS nor explicitly allowlisted
        # above — undeclared staleness. Fail loudly instead of silently skipping it.
        unlisted_missing.append(key)
check(not drift and not unlisted_missing,
      f"coverage: {len(rows)} builder rows total, {compared} value-compared against DEFAULTS, "
      f"{allowlisted} allowlisted (staleness/structural, not compared)"
      + (f" — drift: {drift}" if drift else "")
      + (f" — undeclared stale keys (add to BUILDER_KEYS_NOT_IN_DEFAULTS or fix): {unlisted_missing}"
         if unlisted_missing else ""))

print("\n=== CHECK 3: shipped cockpit has current DEFAULTS inlined ===")
dist = ROOT / "dist" / "RLC_Cockpit.html"
if not dist.exists():
    check(False, "dist/RLC_Cockpit.html missing — run build/assemble_cockpit.py")
else:
    html = dist.read_text(encoding="utf-8")
    # Note: "ichgDom" (not "ichg") is used deliberately — "ichg" would also match inside
    # "ichgIntl:...". The trailing colon in the pattern plus \b already guards against a
    # short spot-key matching a longer key that has it as a prefix.
    spot = {}
    for key in ("bureau", "ulOwn", "ulOpen", "churn", "ichgDom"):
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
P_params, C_curves = load_params(), load_curves()
r = simulate(P_params, C_curves)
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

# 4c. Breakeven months are month INDICES, not money — compared exactly. null (JS) / None
#     (Python) are a PASS against each other (no in-horizon breakeven, Milestone 2 default),
#     but null never matches a real month index.
for k in ("beCash", "beStat", "beOp"):
    check(null_safe_eq(J_be[k], r[k]), f"{k}: JS={J_be[k]} Python={r[k]} (exact month index, null-safe)")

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

# _scalars was previously carried in js_reference.json but never validated here — cover it.
# Null-safe: beCash/beStat/beOp inside _scalars can legitimately be null (see 4c).
ref_scalars = ref.get("_scalars", {})
J_scalars = js_scalars()
scalar_keys = set(SCALAR_KEYS)
missing_s = scalar_keys - set(ref_scalars)
extra_s = set(ref_scalars) - scalar_keys
scalar_bad = [f"{k}: live={J_scalars.get(k)} reference={ref_scalars.get(k)}"
              for k in sorted(scalar_keys & set(ref_scalars))
              if not null_safe_close(J_scalars.get(k), ref_scalars.get(k))]
check(not missing_s and not extra_s and not scalar_bad,
      f"js_reference.json _scalars matches live JS ({len(scalar_keys)} scalars)"
      + (f" — missing from reference: {sorted(missing_s)}" if missing_s else "")
      + (f" — stale/orphan keys in reference: {sorted(extra_s)}" if extra_s else "")
      + (f" — reference is STALE, run `node build/regen_reference.js`: {scalar_bad}" if scalar_bad else ""))

print("\n=== CHECK 6: JS monteCarlo() vs Python run_monte_carlo() agree STATISTICALLY ===")
# The JS Monte Carlo (src/model.js monteCarlo, seeded mulberry32 PRNG) and the Python Monte
# Carlo (src/stochastic_v5.py run_monte_carlo, numpy default_rng) apply the SAME perturbation
# formulas (lognormal sigma=0.25 loss mult, AR(1) phi=0.6/sigma=0.05 clipped [0.7,1.3] demand
# path, normal sigma=0.06 dq shift, lognormal sigma=0.15 churn mult) but draw from genuinely
# different, independent random-number streams. Bit-identical or even run-by-run comparison is
# therefore IMPOSSIBLE by construction and would be a meaningless test to write — two different
# PRNGs seeded the same way do not produce the same sequence. The only meaningful comparison is
# STATISTICAL: do the two independent implementations converge on the same underlying
# distribution of outcomes?
#
# Method: run N=500 simulations in each engine (chosen as a runtime/precision tradeoff — 1000
# Python sims alone take ~27s on this box per src/stochastic_v5.py's own smoke test; 500 keeps
# this check well under the ~15s mark while still giving a standard error on the mean of
# std/sqrt(500) ~ 4.5% of the std deviation, tight enough to catch a real implementation
# divergence such as a wrong sign or a missing/dropped shock term). No hypothesis-testing
# library (e.g. scipy) is added as a dependency — the checks below use only numpy, computing a
# pooled standard-error-based tolerance from first principles (a normal approximation to the
# sampling distribution of a mean/proportion, which is standard and does not require scipy to
# justify or compute).
#
# KNOWN LIMITATION — asymmetric catch rate (reviewer-identified, disclosed rather than fixed,
# since a genuinely tighter check would need a much larger N and materially slower runtime for
# a subtlety this check was never designed to resolve): the K=4 pooled-SE band is self-scaling
# to this repo's high underlying variance and is near-certain to catch GROSS bugs — a wrong
# sign, a swapped/dropped shock term, a units mistake — because those shift the mean by many
# standard errors. It has much less power against a moderate PARAMETER-level miscalibration: a
# lognormal sigma typo of 0.25->0.35, for example, would only shift the mean by roughly 3%,
# comfortably inside a band that is roughly 38% of the mean at N=500. Do not read a CHECK 6 PASS
# as proof the two engines' shock PARAMETERS (the sigma=0.25/0.06/0.15, phi=0.6 constants, each
# hardcoded separately in src/model.js and src/stochastic_v5.py — there is no shared-source-of-
# truth check pinning them equal, unlike DEFAULTS itself which CHECK 1 does pin) are identical
# to the last digit. CHECK 6 proves the two independent RUNTIME IMPLEMENTATIONS converge on
# statistically consistent aggregate behavior and catches a GROSS divergence between them; it is
# not a substitute for a source-level parameter-equality check (which does not currently exist
# for these hardcoded constants, and is a legitimate residual gap — see the milestone doc).
#
# Metrics compared, chosen to mirror the model's actual go/no-go stochastic questions (see
# stochastic_v5.py's own printed summary): cumulative NI at M36 (mean, and p5/p50/p95 band
# overlap), peak drawdown (mean), and P(breakeven <= 24 months) (a proportion).
#
# Tolerance: for the two means (cum NI @M36, peak drawdown), PASS if
#   |mean_JS - mean_PY| <= K * sqrt(se_JS^2 + se_PY^2),  K = 4
# i.e. the two independent sample means may differ by up to 4 pooled standard errors before
# being flagged — a normal-approximation band that is wide enough to absorb ordinary N=500
# sampling noise (avoiding test flakiness) while still catching a bug-sized divergence, since a
# genuine formula/sign/parameter error would be expected to shift the mean by many multiples of
# a single standard error, not a fraction of one. For P(breakeven<=24mo), the same K=4 pooled
# binomial-proportion standard error is used, with an absolute floor of 5 percentage points
# (since observed breakeven probabilities here are low/near-zero, a pure SE-based band can
# collapse to near-zero width and become spuriously strict). For the percentile band (p5/p50/
# p95 of cum NI @M36), PASS if each engine's median falls inside the other engine's [p5,p95]
# band — a weaker, distribution-shape-level check (not just a location check).
# N6=500, K6=4 (defined below) are coupled: standard error shrinks as 1/sqrt(N), so if N6 is
# materially increased in the future (e.g. to tighten the asymmetric-catch-rate limitation noted
# above), K6 must be reconsidered too — a larger N with the SAME K6=4 tightens the pooled-SE
# band and risks turning ordinary independent-RNG sampling differences into a spurious failure,
# not a real divergence. K6 was not derived from N6 formulaically; it was chosen empirically
# against this repo's observed variance at N6=500 (see the method comment above) and should be
# re-validated (rerun a few times, confirm no flakiness), not just algebraically rescaled, if N6
# changes.
N6, seed_js6, seed_py6 = 500, 4242, 4242
js6_code = ('const {monteCarlo,DEFAULTS}=require(process.argv[1]);'
            'const N=parseInt(process.argv[2]),seed=parseInt(process.argv[3]);'
            'const runs=monteCarlo(DEFAULTS,N,seed);'
            'const out=runs.map(r=>{const cum=r.cum;let be=-1;'
            'for(let i=0;i<cum.length;i++){if(cum[i]>0){be=i+1;break;}}'
            'return {cum36:cum[cum.length-1],peakDD:Math.min(...cum),be:be};});'
            'process.stdout.write(JSON.stringify(out));')
_res6 = subprocess.run(["node", "-e", js6_code, str(ROOT / "src" / "model.js"), str(N6), str(seed_js6)],
                        capture_output=True, text=True, check=True)
js6_runs = json.loads(_res6.stdout)
js6_cum36 = np.array([x["cum36"] for x in js6_runs]) / 1e6      # -> millions of pesos, matches Python's units
js6_peakdd = np.array([x["peakDD"] for x in js6_runs]) / 1e6
js6_be = np.array([x["be"] for x in js6_runs])

from stochastic_v5 import run_monte_carlo  # noqa: E402
_py6 = run_monte_carlo(P_params, C_curves, n=N6, seed=seed_py6)["summary"]
py6_cum36 = _py6["cum_ni_m36_mn"].to_numpy()
py6_peakdd = _py6["peak_dd_mn"].to_numpy()
py6_be = _py6["cum_be"].to_numpy()

K6 = 4.0


def _mean_se_check(a, b, label, unit="m PHP"):
    ma, mb = float(np.mean(a)), float(np.mean(b))
    sea, seb = float(np.std(a, ddof=1) / np.sqrt(len(a))), float(np.std(b, ddof=1) / np.sqrt(len(b)))
    band = K6 * np.sqrt(sea ** 2 + seb ** 2)
    diff = abs(ma - mb)
    check(diff <= band,
          f"{label}: JS mean={ma:.2f}{unit} (se={sea:.2f}) vs Python mean={mb:.2f}{unit} (se={seb:.2f}) "
          f"— |diff|={diff:.2f} vs {K6:g}-sigma pooled band {band:.2f}")


_mean_se_check(js6_cum36, py6_cum36, "cum NI @M36")
_mean_se_check(js6_peakdd, py6_peakdd, "peak drawdown")

js6_p5, js6_p50, js6_p95 = np.percentile(js6_cum36, [5, 50, 95])
py6_p5, py6_p50, py6_p95 = np.percentile(py6_cum36, [5, 50, 95])
print(f"   cum NI @M36 (P{'m'}): JS  p5={js6_p5:.1f} p50={js6_p50:.1f} p95={js6_p95:.1f}")
print(f"   cum NI @M36 (P{'m'}): PY  p5={py6_p5:.1f} p50={py6_p50:.1f} p95={py6_p95:.1f}")
check(js6_p5 <= py6_p50 <= js6_p95,
      f"Python median cum NI @M36 ({py6_p50:.1f}m) falls inside JS's [p5,p95] band [{js6_p5:.1f},{js6_p95:.1f}]m")
check(py6_p5 <= js6_p50 <= py6_p95,
      f"JS median cum NI @M36 ({js6_p50:.1f}m) falls inside Python's [p5,p95] band [{py6_p5:.1f},{py6_p95:.1f}]m")

be_ok_js = (js6_be > 0) & (js6_be <= 24)
be_ok_py = (py6_be > 0) & (py6_be <= 24)
p_js, p_py = float(be_ok_js.mean()), float(be_ok_py.mean())
se_js = np.sqrt(max(p_js * (1 - p_js), 1e-9) / N6)
se_py = np.sqrt(max(p_py * (1 - p_py), 1e-9) / N6)
band_be = max(0.05, K6 * np.sqrt(se_js ** 2 + se_py ** 2))
check(abs(p_js - p_py) <= band_be,
      f"P(breakeven<=24mo): JS={p_js:.1%} vs Python={p_py:.1%} — |diff|={abs(p_js - p_py):.1%} "
      f"vs {K6:g}-sigma pooled band (floor 5pp) {band_be:.1%}")

print(f"   {N6} JS runs (seed={seed_js6}) vs {N6} Python runs (seed={seed_py6}) — different PRNGs, "
      f"same perturbation formulas; comparison is statistical only, by design.")

print()
print("ALL CONSISTENCY CHECKS PASSED" if not fails else f"{len(fails)} CHECK(S) FAILED")
sys.exit(1 if fails else 0)
