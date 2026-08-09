"""
RLC Engine v5 — Python port of the audited model.js (portfolio model).
======================================================================
Line-for-line equivalent of model.js. Same six-stage funnel, ramp-in timing,
delinquency buckets, dual-basis P&L, and the account-level net-active state
machine (good-standing <-> blocked, churn only on good-standing). EMI
("equated monthly instalment" conversion) was REMOVED in Milestone 5b package
a — a relic of the RLC revolving-digital-credit fork with no place in a
physical credit-card model. See docs/project-milestones.md.

Verified to reproduce js_reference.json (the audited JS output) to <1e-4.

Parameters live in assumptions_v5.json, which mirrors model.js DEFAULTS exactly.
Overrides drive the Monte Carlo layer (loss multiplier, demand path, dq shift, churn).
"""
from __future__ import annotations
import json
from pathlib import Path
import numpy as np
from dataclasses import dataclass

T = 36

# Data files resolve relative to the repo root, so entry points work from any cwd.
ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"

# Share of a segment's statement residual that is CARRIED rather than paid in full.
# This is the DEFINITION of the three states, not a tunable — a "full" payer carries
# nothing by definition. "partial" and "minimum" both carry the statement forward and are
# distinguished by how fast they then repay the balance (payRateBySeg), not by how much of
# the statement they carry.
CARRY_BY_SEG = [0.0, 1.0, 1.0]

# Segments that can carry BALANCE-SOURCED credit risk. A full payer extinguishes its
# balance every month, so there is no balance left to roll into delinquency — its risk
# lives in dqInStmt (missing the statement outright, a separate path) and in payMigrate
# (ceasing to be a full payer). Charging it here too would double-count.
BAL_RISK_BY_SEG = [0.0, 1.0, 1.0]


def row_vec_times_matrix(v, M):
    """out[j] = sum_i v[i]*M[i][j] — row vector times row-stochastic matrix. Explicit
    nested loops (no numpy.dot), mirroring model.js exactly for bit-exact parity."""
    out = [0.0, 0.0, 0.0]
    for j in range(3):
        s = 0.0
        for i in range(3):
            s += v[i] * M[i][j]
        out[j] = s
    return out


def stationary_dist(M):
    """Stationary distribution of a 3x3 row-stochastic matrix via power iteration. Explicit
    nested loops (no numpy) so JS and Python have identical floating-point operation order
    and parity stays bit-exact."""
    pi = [1 / 3, 1 / 3, 1 / 3]
    for _ in range(10000):
        nxt = [0.0, 0.0, 0.0]
        for j in range(3):
            s = 0.0
            for i in range(3):
                s += pi[i] * M[i][j]
            nxt[j] = s
        s = nxt[0] + nxt[1] + nxt[2]
        if s > 0:
            pi = [nxt[0] / s, nxt[1] / s, nxt[2] / s]
        else:
            pi = nxt
    return pi


def load_curves(path=None) -> dict:
    with open(path or DATA / "curves.json") as f:
        return json.load(f)


def load_params(path=None) -> dict:
    with open(path or DATA / "assumptions_v5.json") as f:
        return json.load(f)


def shock_w(t: int, start: int, onset: int, hold: int, recov: int) -> float:
    """Generic shock intensity in [0,1]: 0 before start, ramp over `onset`, 1 for `hold`,
    decay to 0 over `recov`, 0 after. Mirrors shockW() in model.js exactly."""
    if t < start:
        return 0.0
    x = t - start
    if x < onset:
        return (x + 1) / (onset + 1)
    y = x - onset
    if y < hold:
        return 1.0
    z = y - hold
    if z < recov:
        return 1.0 - (z + 1) / recov
    return 0.0


def build_timed(cfg: dict | None, T: int):
    """Build per-month shock paths from a timed-shock config. Returns None when disabled, so
    simulate() is byte-identical to the pre-shock engine when no timed shock is supplied."""
    if not cfg:
        return None
    if not any(cfg.get(k) and cfg[k].get("on") for k in ("credit", "demand", "orig", "cure")):
        return None

    def w(c):
        a = np.zeros(T)
        if c and c.get("on"):
            for t in range(1, T + 1):
                a[t - 1] = shock_w(t, c["start"], c.get("onset", 0), c["hold"], c["recov"])
        return a

    out = {"wCredit": w(cfg.get("credit")), "wDemand": w(cfg.get("demand")),
           "wOrig": w(cfg.get("orig")), "wCure": w(cfg.get("cure")),
           "creditOn": bool(cfg.get("credit") and cfg["credit"].get("on")),
           "peak": cfg["credit"]["peak"] if cfg.get("credit") else 0.0,
           "demandMult": np.ones(T), "origMult": np.ones(T), "cureMult": np.ones(T)}
    for i in range(T):
        if cfg.get("demand") and cfg["demand"].get("on"):
            out["demandMult"][i] = 1 + (cfg["demand"]["trough"] - 1) * out["wDemand"][i]
        if cfg.get("orig") and cfg["orig"].get("on"):
            floor = cfg["orig"].get("floor", 0.0)
            out["origMult"][i] = 1 + (floor - 1) * out["wOrig"][i]
            tg = cfg["orig"].get("tighten", 1.0)
            if tg != 1.0 and (i + 1) >= cfg["orig"]["start"]:
                out["origMult"][i] *= tg
        if cfg.get("cure") and cfg["cure"].get("on"):
            out["cureMult"][i] = 1 + (cfg["cure"]["floor"] - 1) * out["wCure"][i]
    return out


@dataclass
class Overrides:
    loss_multiplier: float = 1.0
    demand_path: np.ndarray | None = None      # length T multiplicative
    dq_shift: float = 0.0
    churn_multiplier: float = 1.0
    timed: dict | None = None                  # {credit,demand,orig,cure} timed-shock config


def simulate(P: dict, C: dict, ov: Overrides | None = None) -> dict:
    ov = ov or Overrides()
    base_loss_mult = ov.loss_multiplier * P["lossMult"]
    TS = build_timed(ov.timed, T)
    churn = P["churn"] * ov.churn_multiplier

    # ---- originations: two finite pools worked through with ramp-in ----
    poolOwn = P["baseOwn"] * P["owApply"] * P["owKyc"] * P["owCredit"] * P["owApprove"] * P["owActivate"]
    poolOm = P["baseOm"] * P["omApply"] * P["omKyc"] * P["omCredit"] * P["omApprove"] * P["omActivate"]
    own = np.zeros(T)
    om = np.zeros(T)
    remO, remM = poolOwn, poolOm
    for t in range(1, T + 1):
        oM = TS["origMult"][t - 1] if TS else 1.0   # timed origination pause / re-ramp
        rampO = min(1.0, t / P["ownRampMonths"])
        o = remO * P["hazOwn"] * rampO * oM
        own[t - 1] = o
        remO -= o
        if t < P["omStart"]:
            om[t - 1] = 0.0
        else:
            rampM = min(1.0, (t - P["omStart"] + 1) / P["omRampMonths"])
            m = remM * P["hazOm"] * rampM * oM
            om[t - 1] = m
            remM -= m
    tot = own + om
    ownShare = np.where(tot > 0, own / np.maximum(tot, 1e-12), 1.0)

    # ---- limit ladder (two-segment with cap) ----
    ladder = np.zeros(T)
    for age in range(1, T + 1):
        n = age // P["limFreq"]
        ladder[age - 1] = P["limElig"] * min(P["limCap"], P["limStart"] * P["limStep"] ** n) + \
            (1 - P["limElig"]) * P["limStart"]

    # ---- per-activated cost derivations ----
    cacOm = P["costPerApp"] / (P["omKyc"] * P["omCredit"] * P["omApprove"] * P["omActivate"])
    appsOwn = 1 / (P["owKyc"] * P["owCredit"] * P["owApprove"] * P["owActivate"])
    appsOm = 1 / (P["omKyc"] * P["omCredit"] * P["omApprove"] * P["omActivate"])
    bureauPerOwn = 1 / (P["owCredit"] * P["owApprove"] * P["owActivate"])
    bureauPerOm = 1 / (P["omCredit"] * P["omApprove"] * P["omActivate"])

    act = np.array(C["act"]); bil = np.array(C["bil"]); mat = np.array(C["mat"])
    cal = np.array(C["cal"]); sea = np.array(C["sea"])

    keys = ["billed", "billedOm", "actives", "activesOm", "stmt", "lossP", "dqIn", "dqTot",
            "co", "recov", "cureF", "cureE", "penPool", "penColl",
            "floatA", "assets",
            "revIchg", "revInt", "revTot", "revBal", "revRepaid", "revCarried", "revDq",
            "grt", "cof", "ncl", "fraud", "rwd", "annFeeRev",
            "cac", "bureauC", "kycC", "svcC", "txnC", "collC", "payC", "fixC", "schemeC", "opex",
            "pretax", "ni", "cum", "ecl", "prov", "niStat", "cumStat", "cumOp",
            "profiles", "unitLoss", "grossAdd", "netActive", "blockedAcct", "goodAcct",
            "cumGross", "netAdd", "churnedCumAcct", "chargedOffCumAcct",
            # ---- Payment-behaviour segments (Milestone 3c) ----
            "segAcctFull", "segAcctPart", "segAcctMin", "segBalFull", "segBalPart", "segBalMin",
            "revolveRateEff", "payRateEff", "stmtResidual"]
    out = {k: np.zeros(T) for k in keys}
    out["ownOrig"] = own.copy(); out["newAcc"] = tot.copy(); out["omOrig"] = om.copy()

    # Stationary distribution of payMigrate — a calibration anchor, not consumed by the
    # monthly loop. Computed once, outside the loop.
    paySegStationary = stationary_dist(P["payMigrate"])
    out["paySegStationary"] = np.array(paySegStationary)

    dq = [0.0] * 6
    penPool = 0.0
    eclPrev = 0.0
    coHist = []
    fullpayShareByCohort = np.zeros(T)

    goodAcct = 0.0
    blkAcct = [0.0] * 6
    churnedCum = 0.0
    chargedOffCum = 0.0
    revBal = 0.0
    # segAcct/segBal (Milestone 3c) — good-standing accounts / revolving balance partitioned
    # by payment segment. segAcct is a partition of goodAcct; segBal is a partition of revBal.
    segAcct = [0.0, 0.0, 0.0]
    segBal = [0.0, 0.0, 0.0]

    for t in range(1, T + 1):
        i = t - 1
        demandT = (ov.demand_path[i] if ov.demand_path is not None else 1.0) * P["demand"] * \
            (TS["demandMult"][i] if TS else 1.0)
        # ---- Origination mix drift (Milestone 8) — effective mix for THIS month's new
        # originations. Linear interpolation paySegMix0 -> paySegMix0End across the horizon
        # (i=0..T-1); at DEFAULTS (paySegMix0End == paySegMix0) reduces to paySegMix0[s]
        # identically every month by construction. Mirrors model.js exactly.
        effMix = [P["paySegMix0"][s] + (P["paySegMix0End"][s] - P["paySegMix0"][s]) * i / (T - 1)
                  for s in range(3)]
        billed = billedOm = actives = activesOm = lossP0 = openSurv = annFeeRev = 0.0
        for v in range(1, t + 1):
            age = t - v + 1
            surv = (1 - churn) ** max(0, age - P["churnStart"])
            a = tot[v - 1] * surv * act[age - 1]
            b = a * bil[age - 1] * ladder[age - 1] * sea[(t - 1) % 12] * demandT
            ulC0 = (ownShare[v - 1] * P["ulOwn"] + (1 - ownShare[v - 1]) * P["ulOpen"]) * \
                mat[age - 1] * cal[t - 1]
            billed += b; actives += a; lossP0 += b * ulC0; openSurv += tot[v - 1] * surv
            billedOm += b * (1 - ownShare[v - 1]); activesOm += a * (1 - ownShare[v - 1])
            # ---- Annual fee (Milestone 7) — charged ONCE per vintage at each 12-month
            # account-age anniversary (12, 24, 36), i.e. NOT at origination (age 1) — mirrors
            # the sourced first-year-waiver pattern common across PH issuers (see
            # docs/research/ph-card-annual-fees.md and model.js DEFAULTS comment) and is the
            # billing timing the task brief specifies. Population base is tot[v-1]*surv — the
            # SAME vintage-level, churn-survived account count already computed above for `a`,
            # but WITHOUT the further act[] dampening: a stock fee billed on every account
            # still on the books, not a usage fee scaled by transacting activity. Deliberately
            # does NOT exclude blocked/delinquent-but-not-charged-off accounts (real issuers
            # bill open accounts regardless of delinquency status) — `surv` is churn survival
            # only. Does not separately net out this vintage's charged-off share (charge-off
            # is tracked only in the portfolio-level goodAcct/blkAcct machine below, not
            # per-vintage — the same structural approximation the act/billed/lossP0 lines
            # above already make).
            if P["annualFeeOn"] and age in (12, 24, 36):
                annFeeRev += tot[v - 1] * surv * P["annualFee"]
        # Unit loss scales linearly with the multiplier, so a target LEVEL is solved in one pass.
        ul0 = lossP0 / billed if billed > 0 else 0.0
        loss_mult_t = base_loss_mult
        if TS and TS["creditOn"] and TS["wCredit"][i] > 0 and ul0 > 0:
            base_level = ul0 * base_loss_mult
            level = base_level + (TS["peak"] - base_level) * TS["wCredit"][i]
            loss_mult_t = level / ul0
        lossP = lossP0 * loss_mult_t
        actShare = actives / openSurv if openSurv > 0 else 0.0

        stmt = billed

        # ---- Segmented payment behaviour (Milestone 3c): migrate the opening state ------
        # Hoisted here — the ONE structural change from 3b's statement order (F3, Milestone
        # 3c 3rd review pass). The balance-sourced delinquency draw below is derived from
        # segBalIn, the OPENING, post-migration segment balance, which depends only on last
        # month's segAcct/segBal and this month's payMigrate — nothing else in the loop.
        # segAcct/segBal still hold month t-1's CLOSING values here — the account state
        # machine (further down this loop) hasn't touched them yet. Rows of payMigrate are
        # stochastic, so sum(segBalIn) == last month's revBal exactly.
        segAcctIn = row_vec_times_matrix(segAcct, P["payMigrate"])
        segBalIn = row_vec_times_matrix(segBal, P["payMigrate"])
        # Segment weights — account shares of the opening, post-migration performing book.
        # Falls back to effMix (Milestone 8; == paySegMix0 at DEFAULTS) when the book is
        # empty (month 1), which is what makes month 1 reduce exactly to 3b's constant
        # revolveRate at DEFAULTS.
        segAcctTot = segAcctIn[0] + segAcctIn[1] + segAcctIn[2]
        if segAcctTot > 0:
            w = [segAcctIn[0] / segAcctTot, segAcctIn[1] / segAcctTot, segAcctIn[2] / segAcctTot]
        else:
            w = [effMix[0], effMix[1], effMix[2]]

        # dqDenom / dqInStmt depend only on billed/lossP — never on the revolving balance.
        # Guard: if billed falls to 0, lossRateT floors to 0 and the balance-sourced draw
        # below stops accruing — the revolving book runs off with no further loss
        # attribution (riskless run-off). Unreachable from the cockpit UI and realistic
        # demand paths.
        lossRateT = lossP / billed if billed > 0 else 0.0   # blended unit-loss rate this month, post timed-shock
        dqDenom = (1 - P["phiC"] - P["phiE"]) + P["phiE"] * P["dCu"]
        dqInStmt = lossP / dqDenom

        # ---- Balance-sourced delinquency (Milestone 3c, F3 — the ruled design) -----------
        # A full payer ("full", segment 0) extinguishes its balance every month, so it has
        # no balance left to roll into delinquency. Its credit risk lives in two OTHER
        # places, unaffected by this block: dqInStmt (it misses the statement outright — a
        # separate path, above) and payMigrate (it stops being a full payer next month).
        # Charging it a balance-sourced draw here too would double-count. BAL_RISK_BY_SEG
        # (module scope, next to CARRY_BY_SEG) excludes it BY CONSTRUCTION — not via a clamp
        # that happens to floor it at zero.
        #
        # Basis is OPENING balance (segBalIn, this month's post-migration balance, before
        # this month's repayment) — 3b's deliberate timing convention (one-month seasoning
        # lag), KEPT here unchanged. A post-repayment (segPre) basis was tried in an earlier
        # review pass and reverted: it silently changed 3b's timing semantics inside what
        # was meant to be a pure segmentation refactor. Re-basing to post-repayment is a
        # real, separate modelling question — deferred to Milestone 3d, not decided here.
        #
        # segDqRaw is written per segment, and dqInBal is written AGAIN as its own
        # top-level expression — deliberately not sum(segDqRaw) — because audit.js TEST 12b
        # pins the two SEPARATELY, not against each other: sum(segDq) is checked against the
        # published revDq, and dqInBal is checked against the published dqIn via the
        # complement dqIn - revDq == lossP/dqDenom. Do not "simplify" this into a single sum.
        segDqRaw = [0.0, 0.0, 0.0]
        for s in range(3):
            segDqRaw[s] = segBalIn[s] * lossRateT / dqDenom * BAL_RISK_BY_SEG[s]
        dqInBal = (segBalIn[1] + segBalIn[2]) * lossRateT / dqDenom
        dqIn = dqInStmt + dqInBal
        # dqShiftMult (Monte Carlo only — 0 at DEFAULTS, see TEST 9) is applied to both legs
        # and to each segment's raw draw, so revDq (== sum(segDq)) keeps matching dqInBal
        # exactly even under a shock.
        dqShiftMult = 1 + ov.dq_shift
        dqInStmt *= dqShiftMult
        dqInBal *= dqShiftMult
        dqIn *= dqShiftMult
        segDqRaw[0] *= dqShiftMult
        segDqRaw[1] *= dqShiftMult
        segDqRaw[2] *= dqShiftMult
        if dqIn < 0:   # mirrors the old max(0.0, ...) floor, extended per segment
            dqIn = 0.0
            dqInStmt = 0.0
            dqInBal = 0.0
            segDqRaw[0] = 0.0
            segDqRaw[1] = 0.0
            segDqRaw[2] = 0.0

        # Cure hazards, time-varying under the timed shock. Suppressing cures is how blocked
        # customers exit permanently: fewer recover, the rest age through to charge-off.
        # Applied identically to money buckets and account buckets so the two stay in sync.
        hzCt = P["hzC"] * (TS["cureMult"][i] if TS else 1.0)
        hzEt = P["hzE"] * (TS["cureMult"][i] if TS else 1.0)

        # ---- Delinquency buckets ----------------------------------------------------------
        # co/cureF/cureE read the PRE-update dq[] (last month's closing buckets) — 3b's
        # position, restored (F3 needs no reorder here). No new P&L term is added here and
        # nothing is double-counted: dqIn (statement- + balance-sourced) is the ONLY money
        # entering dq[0]. It ages through the existing six buckets exactly as before and
        # charges off via the existing co -> ncl = co - recov + cureEChargeOff path below.
        blkPrevBal = sum(dq)
        co = dq[5] * (1 - hzCt - hzEt)
        cureF = blkPrevBal * hzCt
        cureE = blkPrevBal * hzEt
        # ---- Cure re-route, cureToRevBal:false leg (Milestone 5b package a) --------------
        # See model.js DEFAULTS cureToRevBal comment for the full redefinition. At
        # cureToRevBal:false cureE exits the model here as an IMMEDIATE charge-off straight
        # into ncl below, with NO recovery lag (deliberately NOT routed through
        # co/coHist, so it never earns a lagged P["rec"] recovery the way co does). At
        # cureToRevBal:true this is 0 — cureE instead enters segBal[2] further below, as
        # PERFORMING debt.
        cureEChargeOff = 0.0 if P["cureToRevBal"] else cureE
        new = [0.0] * 6
        for k in range(5, 0, -1):
            new[k] = dq[k - 1] * (1 - hzCt - hzEt)
        new[0] = dqIn
        dq = new
        # Late fees arrive in Milestone 4, penalty APR in Milestone 3. P["pen"]/P["retro"] no
        # longer exist (referencing them would KeyError here) — penPool/penColl compute to a
        # literal zero, but the output arrays are kept so the key set stays stable.
        penColl = 0.0
        penPool = 0.0
        coHist.append(co)
        recov = coHist[t - 1 - P["recLag"]] * P["rec"] if t > P["recLag"] else 0.0

        # ---- Revolving balance (Milestone 3c: segmented payment behaviour) ---------------
        # Payment behaviour used to be two scalars (revolveRate/payRate) on a POOLED
        # balance. Real card payment behaviour is strongly bimodal, and a portfolio-level
        # max() for the minimum payment is not the sum of per-account max() (Jensen) — a
        # pooled floor is wrong, not just imprecise. Three PERFORMING states (full/partial/
        # minimum) now migrate monthly on a row-stochastic 3x3 matrix and are repaid at
        # per-segment rates. Delinquency is NOT a fourth state — it stays the dq[] six-bucket
        # cascade's job; accounts leave the performing matrix into dq[0] via the existing
        # inflowAcct path and re-enter on cure.
        #
        # segAcctIn/segBalIn/segAcctTot/w were hoisted above (see comment there); this block
        # picks up from the per-segment arithmetic. stmtResidual is the residual not going
        # to delinquency — computed once, reused here and for transactorAmt below (Milestone
        # 3c also publishes it as its own output array). Previously also excluded the EMI
        # leg (`- planned`); EMI is deleted (Milestone 5b package a), so the whole
        # non-delinquent statement now flows through the revolving segments.
        stmtResidual = stmt - dqInStmt
        segInt = [0.0, 0.0, 0.0]; segCarr = [0.0, 0.0, 0.0]; segOut = [0.0, 0.0, 0.0]
        segRepaid = [0.0, 0.0, 0.0]; segPre = [0.0, 0.0, 0.0]; segDq = [0.0, 0.0, 0.0]
        for s in range(3):
            segInt[s] = segBalIn[s] * P["apr"]
            segCarr[s] = stmtResidual * w[s] * CARRY_BY_SEG[s]
            segOut[s] = segBalIn[s] + segInt[s] + segCarr[s]
            # Minimum payment PER SEGMENT. This is the point of the refactor: a
            # portfolio-level max() is not the sum of per-account max() (Jensen), so the
            # floor is now applied where the per-account count actually lives. Bounded by
            # segOut[s], so a zero-balance segment can never be made to pay.
            minPayS = min(segOut[s], max(P["minPayRate"] * segOut[s], segAcctIn[s] * P["minPayFloor"]))
            segRepaid[s] = min(segOut[s], max(minPayS, P["payRateBySeg"][s] * segOut[s]))
            segPre[s] = segOut[s] - segRepaid[s]
        # segDq[s] draws against segDqRaw (opening-balance basis, computed above) but is
        # clamped to segPre[s] — the balance that actually SURVIVES this month's repayment —
        # as a guard. At DEFAULTS this never binds (TEST 12 asserts 0 of 108
        # segment-months): segDqRaw[s] is bounded by segBalIn[s]*lossRateT/dqDenom, well
        # under segPre[s] across the cockpit-reachable parameter range. Kept anyway because
        # "cannot bind" is an asserted empirical property of DEFAULTS, not a proof, and the
        # clamp is cheap insurance against it ever doing so under some future
        # parameterisation.
        for s in range(3):
            segDq[s] = min(segPre[s], max(0.0, segDqRaw[s]))
            segBal[s] = segPre[s] - segDq[s]
        # ---- Cure re-route (Milestone 5a; EMI leg redefined Milestone 5b package a) ---
        # cureE (the hzE-hazard share of last month's closing dq[] buckets, computed above
        # alongside cureF/co, BEFORE this month's dqIn even enters dq[]) leaves the dq[]
        # cascade exactly once — via the (1-hzCt-hzEt) aging factor applied to every
        # bucket when new[] was built above, identically regardless of this flag. What
        # changes is where it lands. At cureToRevBal: false it was historically fed into
        # EMI (pre-5b); EMI is now deleted, so it instead becomes cureEChargeOff above (an
        # immediate charge-off straight into ncl, computed right after cureE) and is NOT
        # added here. At cureToRevBal: true it is added HERE, once, directly into
        # segBal[2] (the `minimum` segment, decision 2) as newly PERFORMING debt — not
        # booked as cash received, not charged off, still owed and still earning interest
        # starting next month via segBalIn's payMigrate carry-forward. It cannot also be
        # in cureEChargeOff (zeroed above under this same flag), so it enters revBal
        # exactly once and never simultaneously flows through the co -> ncl charge-off
        # path (co is drawn only from dq[5]'s non-cure residual — see the co/cureF/cureE
        # block above — so cureE was never part of co in the first place, flag or no
        # flag).
        if P["cureToRevBal"]:
            segBal[2] += cureE
        intBilled = segInt[0] + segInt[1] + segInt[2]
        carried = segCarr[0] + segCarr[1] + segCarr[2]
        outstanding = segOut[0] + segOut[1] + segOut[2]
        repaid = segRepaid[0] + segRepaid[1] + segRepaid[2]
        revDq = segDq[0] + segDq[1] + segDq[2]
        revBal = segBal[0] + segBal[1] + segBal[2]
        revInt = intBilled
        revRepaid = repaid
        revCarried = carried
        # Derived outputs replacing the retired revolveRate/payRate scalars.
        revolveRateEff = carried / stmtResidual if stmtResidual != 0 else 0.0
        payRateEff = repaid / outstanding if outstanding > 0 else 0.0

        # revenue
        # revConv (the EMI conversion-fee revenue) is REMOVED (Milestone 5b package a) along
        # with EMI itself — there is no volume left converting to EMI to charge a fee on.
        # This is a genuine revenue loss versus the pre-5b engine; reported, not offset.
        revIchg = billed * ((1 - P["intlShare"]) * P["ichgDom"] + P["intlShare"] * P["ichgIntl"])
        revTot = revIchg + penColl + revInt

        # ---- Rewards (Milestone 3d) — earn-rate accrual against spend --------------------
        # eligibleSpend reuses `billed` DIRECTLY — the exact same spend base revIchg above is
        # computed on — never a recomputed parallel expression. If the two ever diverged the
        # net-interchange economics would be silently meaningless; audit.js pins the two
        # bases equal every month. No redemption liability/breakage/points inventory (see
        # DEFAULTS comment in model.js): rwd is booked as both the accrual and the cash
        # outflow in this SAME month.
        eligibleSpend = billed * P["rwdEligibleShare"]
        rwd = eligibleSpend * P["rwdEarnRate"]

        # ---- Float / funding (Milestone 3b) ---------------------------------------------
        # floatA previously funded the WHOLE statement (stmt * floatm) for a flat floatm
        # months, overlapping with revBal once 3a added it as its own persistent,
        # compounding funded stock. Now floatA funds ONLY the transactor leg (the residual
        # not going to dq/revolve — EMI no longer exists as a third destination, Milestone
        # 5b package a) — the revolver leg's funding need lives in revBal instead, so it is
        # not double-counted. graceDays (new, Milestone 3b) is the
        # structural basis: transactors are funded across the statement's grace window,
        # graceDays/30 months (30-day-month convention, consistent with this engine's
        # monthly granularity). floatm is NOT dropped — it is kept as a buffer multiplier on
        # top of the grace window (settlement slack, early/late payers), reconciling its role
        # rather than silently retiring an existing DEFAULTS key that Excel builder rows
        # still reference.
        # transactorAmt (Milestone 3c) is the non-carrying share of stmtResidual —
        # structurally the full-payer share, since CARRY_BY_SEG[0] = 0.
        transactorAmt = stmtResidual * (w[0] * (1 - CARRY_BY_SEG[0]) + w[1] * (1 - CARRY_BY_SEG[1]) + w[2] * (1 - CARRY_BY_SEG[2]))
        # floatA can go negative under an extreme lossMult (dqInStmt exceeding stmt) —
        # unreachable from the cockpit UI and realistic demand paths.
        floatA = transactorAmt * (P["graceDays"] / 30) * P["floatm"]
        dqTot = sum(dq)
        assets = floatA + dqTot + revBal
        cof = assets * P["buf"] * P["cof"] / 12
        # ncl: emiDef (EMI-book defaults) is GONE (Milestone 5b package a); cureEChargeOff
        # (the cureToRevBal:false redefinition, see model.js DEFAULTS comment) replaces it
        # as the only term besides co - recov, and is 0 under the live default
        # (cureToRevBal:true).
        ncl = co - recov + cureEChargeOff
        fraud = (billed - billedOm) * P["fraudOwn"] + billedOm * P["fraudOm"]
        cac = own[i] * P["cacOwn"] + om[i] * cacOm
        bureauC = own[i] * bureauPerOwn * P["bureau"] + om[i] * bureauPerOm * P["bureau"]
        kycC = tot[i] * P["kyc"]
        svcC = actives * P["svc"]
        txnC = actives * P["txnPer"] * P["txnCost"]
        collC = dqTot * P["collRate"]
        payC = activesOm * P["instapay"]
        fixC = P["fixStart"] + (P["fixEnd"] - P["fixStart"]) * min((t - 1) / P["fixRamp"], 1.0)
        schemeC = billed * P["schemeBps"] + actives * P["txnPer"] * P["schemeTxnFee"]
        opex = cac + bureauC + kycC + svcC + txnC + collC + payC + fixC + schemeC
        grt = revTot * P["grt"]
        # rwd (Milestone 3d) is a cost line, symmetric with fraud — same-month cash and
        # statutory recognition (decision 2), so it is subtracted identically in both pretax
        # and ptS below with no separate ecl/prov treatment.
        # annFeeRev (Milestone 7) is a revenue line, added the SAME way rwd is subtracted —
        # same-month cash recognition in both pretax and ptS, no ECL/provisioning wrinkle. It
        # is deliberately kept OUT of revTot (and therefore out of the grt gross-receipts-tax
        # base) — mirroring how rwd sits outside revTot rather than being netted into it — a
        # simplification, not a claim that annual fees are legally GRT-exempt in reality;
        # flagged as a judgment call in the Milestone 7 handoff.
        pretax = revTot - grt - cof - ncl - fraud - opex - rwd + annFeeRev
        ni = pretax - max(pretax, 0) * P["cit"]
        # eclRev (Milestone 3b, PLACEHOLDER coverage rate): revBal at this point is the
        # PERFORMING balance — the delinquent share already exited into dq[] above (see
        # revDq) and is covered by eclDQ instead, so this is not double-provisioning the
        # same peso.
        # The emiOut * P["eclEmi"] term is GONE (Milestone 5b package a) — no emiOut asset
        # remains.
        ecl = (dq[0] * P["eclDQ"][0] + dq[1] * P["eclDQ"][1] + dq[2] * P["eclDQ"][2] + dq[3] * P["eclDQ"][3] +
               dq[4] * P["eclDQ"][4] + dq[5] * P["eclDQ"][5] + floatA * P["eclFloat"] +
               revBal * P["eclRev"])
        prov = ncl + ecl - eclPrev
        eclPrev = ecl
        ptS = revTot - grt - cof - prov - fraud - opex - rwd + annFeeRev
        niStat = ptS - max(ptS, 0) * P["cit"]

        # ---- account state machine ----
        # delinquency inflow rate per transacting account = share of statement volume going
        # delinquent. Deliberately uses dqInStmt, not the combined dqIn (Milestone 3b): this
        # rate scales TRANSACTING accounts (transactingPre, this month's billed population)
        # into blocked accounts, so the numerator must stay statement-sourced too — the
        # balance-sourced share has no independent account-level basis here and is left to
        # the money-side cascade only (see segAcctIn above for the account-side
        # treatment of the revolving book). Not in the Milestone 3b brief's scope; flagged
        # in the report as a judgment call.
        pdqAcct = dqInStmt / stmt if stmt > 0 else 0.0
        transactingPre = goodAcct * actShare
        inflowAcct = transactingPre * pdqAcct
        blkPrev = sum(blkAcct)
        curesAcct = blkPrev * hzCt
        # cureEAcct (renamed from emiResAcct — Milestone 5b package a; EMI is gone, this is
        # no longer "resolved via EMI"): the hzE-hazard blocked accounts, the SAME
        # population whose money leg is cureE/cureEChargeOff above. Under
        # cureToRevBal:true it still returns to good standing (added into goodAcct below,
        # routed into segAcct[2] further down — money/account symmetry with
        # segBal[2] += cureE). Under cureToRevBal:false it now exits via charge-off instead
        # (coAcct below), mirroring cureEChargeOff on the money side, and is NOT added to
        # goodAcct.
        cureEAcct = blkPrev * hzEt
        coAcctDq = blkAcct[5] * (1 - hzCt - hzEt)   # final bucket residual -> charge-off (exit)
        coAcct = coAcctDq + (0.0 if P["cureToRevBal"] else cureEAcct)   # + cureEAcct charge-off under the false redefinition
        for k in range(5, 0, -1):
            blkAcct[k] = blkAcct[k - 1] * (1 - hzCt - hzEt)
        blkAcct[0] = inflowAcct
        churnOutAcct = goodAcct * churn if t > P["churnStart"] else 0.0
        goodAcct = max(0.0, goodAcct + tot[i] - churnOutAcct - inflowAcct + curesAcct + (cureEAcct if P["cureToRevBal"] else 0.0))
        churnedCum += churnOutAcct
        chargedOffCum += coAcct
        blocked = sum(blkAcct)
        netActive = goodAcct * actShare

        # segAcct is a partition of goodAcct (Milestone 3c). Every flow the aggregate state
        # machine applies is applied here too: new originations enter at effMix (Milestone
        # 8; == paySegMix0 at DEFAULTS), and churn / delinquency inflow / cures are
        # allocated proportionally to the opening performing mix (segment-specific credit
        # risk is Milestone 3d). Because effMix sums to 1 for every month (a convex
        # combination of two vectors that each sum to 1 also sums to 1 — no renormalization
        # needed) and every other flow is proportional, sum(segAcct) == goodAcct holds
        # structurally — audit.js pins it rather than the engine renormalizing, so a genuine
        # divergence fails LOUDLY instead of being silently rescaled. The one way it can
        # diverge is goodAcct's max(0.0, ...) clamp binding; that is a real event worth
        # failing on, not something to paper over. Do NOT renormalize segAcct to goodAcct,
        # and do NOT add a per-segment max(0.0, ...) clamp — it would silently break the
        # partition.
        # ---- Cure re-route, account side (Milestone 5a; redefined Milestone 5b package a) ----
        # curesAcct (hzC-hazard blocked accounts, unaffected by this flag — cureF's
        # treatment is unchanged) is still allocated proportionally to the opening
        # performing mix, same as every milestone before 5a. cureEAcct (hzE-hazard
        # blocked accounts — the SAME population whose money, cureE, now returns to
        # revBal) is routed specifically into segAcct[2] (`minimum`) when cureToRevBal is
        # true, in step with segBal[2] += cureE above (decision 3, money/account
        # symmetry) — rather than pro-rata across all three segments. Under
        # cureToRevBal:false (Milestone 5b redefinition), cureEAcct does NOT return to
        # good standing at all (it charged off above, into coAcct) — so it is NOT
        # allocated into segAcct here either, keeping sum(segAcct) == goodAcct
        # structurally true in both branches: the true branch adds cureEAcct to both
        # goodAcct and segAcct[2]; the false branch adds it to neither.
        for s in range(3):
            segShare = segAcctIn[s] / segAcctTot if segAcctTot > 0 else effMix[s]
            if P["cureToRevBal"]:
                curesAllocated = curesAcct * segShare + (cureEAcct if s == 2 else 0.0)
            else:
                curesAllocated = curesAcct * segShare
            segAcct[s] = (segAcctIn[s] + tot[i] * effMix[s]
                          - churnOutAcct * segShare - inflowAcct * segShare
                          + curesAllocated)

        # profiles: accounts aged >= 6 weighted by full-pay share. Uses dqInStmt
        # (Milestone 3b), not the combined dqIn — this is "share of THIS statement", same
        # reason as `carried` above. Definition otherwise unchanged (Milestone 6 scope);
        # see CLAUDE.md Milestone 3b state for the recorded broadening decision. Previously
        # also subtracted `planned` (the EMI leg); EMI is deleted (Milestone 5b package a),
        # so this reduces to stmtResidual / stmt exactly.
        fullpayShareByCohort[t - 1] = stmtResidual / stmt if stmt > 0 else 0.0
        prof = 0.0
        for v in range(1, t - 5):
            prof += tot[v - 1] * (1 - churn) ** max(0, t - v + 1 - P["churnStart"]) * fullpayShareByCohort[v - 1]

        # write outputs
        vals = dict(billed=billed, billedOm=billedOm, actives=actives, activesOm=activesOm, stmt=stmt,
                    lossP=lossP, dqIn=dqIn, dqTot=dqTot, co=co, recov=recov, cureF=cureF, cureE=cureE,
                    penPool=penPool, penColl=penColl, floatA=floatA, assets=assets,
                    revIchg=revIchg, revInt=revInt, revTot=revTot, revBal=revBal, revRepaid=revRepaid,
                    revCarried=revCarried, revDq=revDq, grt=grt, cof=cof, ncl=ncl, fraud=fraud, rwd=rwd,
                    annFeeRev=annFeeRev, cac=cac,
                    bureauC=bureauC, kycC=kycC, svcC=svcC, txnC=txnC, collC=collC, payC=payC, fixC=fixC,
                    schemeC=schemeC,
                    opex=opex, pretax=pretax, ni=ni, ecl=ecl, prov=prov, niStat=niStat, profiles=prof,
                    unitLoss=(lossP / billed if billed > 0 else 0.0), grossAdd=tot[i], netActive=netActive,
                    blockedAcct=blocked, goodAcct=goodAcct, churnedCumAcct=churnedCum,
                    chargedOffCumAcct=chargedOffCum,
                    segAcctFull=segAcct[0], segAcctPart=segAcct[1], segAcctMin=segAcct[2],
                    segBalFull=segBal[0], segBalPart=segBal[1], segBalMin=segBal[2],
                    revolveRateEff=revolveRateEff, payRateEff=payRateEff, stmtResidual=stmtResidual)
        for k, val in vals.items():
            out[k][i] = val
        out["cum"][i] = (out["cum"][i - 1] if i else 0) + ni
        out["cumOp"][i] = (out["cumOp"][i - 1] if i else 0) + pretax
        out["cumStat"][i] = (out["cumStat"][i - 1] if i else 0) + niStat
        out["cumGross"][i] = (out["cumGross"][i - 1] if i else 0) + tot[i]
        out["netAdd"][i] = netActive - (out["netActive"][i - 1] if i else 0)

    def be(arr):
        idx = np.argmax(arr > 0)
        return int(idx) + 1 if (arr > 0).any() else None

    def be_sust(arr):
        """Month after which cumulative profit stays positive for the rest of the horizon."""
        for i in range(T - 1, -1, -1):
            if arr[i] <= 0:
                return i + 2 if i + 2 <= T else None
        return 1
    out["beCash"] = be(out["cum"]); out["beStat"] = be(out["cumStat"]); out["beOp"] = be(out["cumOp"])
    out["beCashSust"] = be_sust(out["cum"]); out["beStatSust"] = be_sust(out["cumStat"])
    out["beOpSust"] = be_sust(out["cumOp"])
    if TS:
        out["shkCredit"] = TS["wCredit"]; out["shkDemandMult"] = TS["demandMult"]
        out["shkOrigMult"] = TS["origMult"]; out["shkCureMult"] = TS["cureMult"]
    out["peakDD"] = float(out["cum"].min()); out["peakDDStat"] = float(out["cumStat"].min())
    out["poolOwn"] = poolOwn; out["poolOm"] = poolOm; out["cacOm"] = cacOm
    out["appsOwn"] = appsOwn; out["appsOm"] = appsOm
    out["bureauPerOwn"] = bureauPerOwn; out["bureauPerOm"] = bureauPerOm
    return out


if __name__ == "__main__":
    P = load_params(); C = load_curves()
    r = simulate(P, C)
    print("beCash/beStat/beOp:", r["beCash"], r["beStat"], r["beOp"])
    print("cumNI M36:", round(r["cum"][-1] / 1e6, 1), "M")
    print("net active M36:", round(r["netActive"][-1]), "| blocked:", round(r["blockedAcct"][-1]))
