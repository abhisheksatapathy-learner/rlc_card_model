"""Monte Carlo for engine_v5 — mirrors the JS stochastic layer (model.js monteCarlo)."""
from __future__ import annotations
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
import numpy as np
from engine_v5 import simulate, Overrides, load_params, load_curves

TRACKED = ["billed", "revTot", "ncl", "ni", "cum", "cumOp", "unitLoss", "netActive", "blockedAcct"]


def ar1_demand(T, phi, sigma, rng):
    x = np.zeros(T)
    for t in range(1, T):
        x[t] = phi * x[t - 1] + rng.normal(0, sigma)
    return np.clip(1 + x, 0.7, 1.3)


def run_monte_carlo(P, C, n=1000, seed=42):
    rng = np.random.default_rng(seed)
    T = 36
    paths = {k: np.zeros((n, T)) for k in TRACKED}
    rows = []
    for s in range(n):
        ov = Overrides(
            loss_multiplier=float(rng.lognormal(0, 0.25)),
            demand_path=ar1_demand(T, 0.6, 0.05, rng),
            dq_shift=float(rng.normal(0, 0.06)),
            churn_multiplier=float(rng.lognormal(0, 0.15)),
        )
        r = simulate(P, C, ov)
        for k in TRACKED:
            paths[k][s] = r[k]
        cum = r["cum"]
        be = int(np.argmax(cum > 0)) + 1 if (cum > 0).any() else -1
        rows.append({
            "cum_be": be,
            "cum_ni_m36_mn": cum[-1] / 1e6,
            "peak_dd_mn": cum.min() / 1e6,
            "stable_unit_loss_pct": float(np.mean(r["unitLoss"][-6:]) * 100),
            "net_active_m36": r["netActive"][-1],
        })
    import pandas as pd
    summary = pd.DataFrame(rows)
    pct = [5, 25, 50, 75, 95]
    bands = {k: np.percentile(paths[k], pct, axis=0).T for k in TRACKED}
    return {"summary": summary, "bands": bands, "pct": pct}


if __name__ == "__main__":
    import time
    P, C = load_params(), load_curves()
    t0 = time.time()
    res = run_monte_carlo(P, C, n=1000)
    s = res["summary"]
    print(f"1000 sims in {time.time()-t0:.1f}s")
    print(s[["cum_be", "cum_ni_m36_mn", "peak_dd_mn", "stable_unit_loss_pct"]]
          .describe(percentiles=[.05, .5, .95]).round(1).T.to_string())
    ok = ((s.cum_be > 0) & (s.cum_be <= 24)).mean()
    print(f"\nP(cumulative breakeven <= 24 months): {ok:.0%}")
    print(f"P(stable unit loss > 4%): {(s.stable_unit_loss_pct > 4).mean():.0%}")
    print(f"P(M36 cumulative loss): {(s.cum_ni_m36_mn < 0).mean():.0%}")
