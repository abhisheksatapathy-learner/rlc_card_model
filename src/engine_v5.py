"""
RLC Engine v5 — Python port of the audited model.js (portfolio model).
======================================================================
Line-for-line equivalent of model.js. Same six-stage funnel, ramp-in timing,
delinquency buckets, EMI schedule, dual-basis P&L, and the account-level
net-active state machine (good-standing <-> blocked, churn only on good-standing).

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


def load_curves(path=None) -> dict:
    with open(path or DATA / "curves.json") as f:
        return json.load(f)


def load_params(path=None) -> dict:
    with open(path or DATA / "assumptions_v5.json") as f:
        return json.load(f)


def emi_sched(rate: float, tenor: int):
    """Reducing-balance annuity per unit principal -> (interest[6], principal[6])."""
    pay = rate / (1 - (1 + rate) ** -tenor)
    bal = 1.0
    ints, prins = [], []
    for k in range(6):
        if k < tenor:
            i = bal * rate
            p = pay - i
            ints.append(i)
            prins.append(p)
            bal -= p
        else:
            ints.append(0.0)
            prins.append(0.0)
    return ints, prins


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

    s3i, s3p = emi_sched(P["emiRate"], 3)
    s6i, s6p = emi_sched(P["emiRate"], 6)
    bInt = [P["t3"] * s3i[k] + (1 - P["t3"]) * s6i[k] for k in range(6)]
    bPrin = [P["t3"] * s3p[k] + (1 - P["t3"]) * s6p[k] for k in range(6)]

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
            "emiOrig", "emiInt", "emiPrin", "emiDef", "emiOut", "floatA", "assets",
            "revConv", "revIchg", "revInt", "revTot", "revBal", "revRepaid", "revCarried", "revDq",
            "grt", "cof", "ncl", "fraud",
            "cac", "bureauC", "kycC", "svcC", "txnC", "collC", "payC", "fixC", "schemeC", "opex",
            "pretax", "ni", "cum", "ecl", "prov", "niStat", "cumStat", "cumOp",
            "profiles", "unitLoss", "grossAdd", "netActive", "blockedAcct", "goodAcct",
            "cumGross", "netAdd", "churnedCumAcct", "chargedOffCumAcct"]
    out = {k: np.zeros(T) for k in keys}
    out["ownOrig"] = own.copy(); out["newAcc"] = tot.copy(); out["omOrig"] = om.copy()

    dq = [0.0] * 6
    penPool = 0.0
    emiOut = 0.0
    eclPrev = 0.0
    emiOrigNetHist, emiOrigHist, dBlendHist, coHist = [], [], [], []
    fullpayShareByCohort = np.zeros(T)

    goodAcct = 0.0
    blkAcct = [0.0] * 6
    churnedCum = 0.0
    chargedOffCum = 0.0
    revBal = 0.0

    for t in range(1, T + 1):
        i = t - 1
        demandT = (ov.demand_path[i] if ov.demand_path is not None else 1.0) * P["demand"] * \
            (TS["demandMult"][i] if TS else 1.0)
        billed = billedOm = actives = activesOm = lossP0 = openSurv = 0.0
        for v in range(1, t + 1):
            age = t - v + 1
            surv = (1 - churn) ** max(0, age - P["churnStart"])
            a = tot[v - 1] * surv * act[age - 1]
            b = a * bil[age - 1] * ladder[age - 1] * sea[(t - 1) % 12] * demandT
            ulC0 = (ownShare[v - 1] * P["ulOwn"] + (1 - ownShare[v - 1]) * P["ulOpen"]) * \
                mat[age - 1] * cal[t - 1]
            billed += b; actives += a; lossP0 += b * ulC0; openSurv += tot[v - 1] * surv
            billedOm += b * (1 - ownShare[v - 1]); activesOm += a * (1 - ownShare[v - 1])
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

        # ---- Total credit exposure basis for dqIn (Milestone 3b) -----------------------
        # Through 3a, dqIn was founded on billed volume only, so the revolving balance was
        # charged nothing on the P&L no matter how large it grew. `opening` (this month's
        # revolving balance, still carrying LAST month's closing value at this point in the
        # loop — the account state machine and the revolving block below haven't touched it
        # yet) is real credit exposure too. Apply the SAME blended, timed-shock-adjusted
        # unit-loss rate that billed volume gets (lossP / billed) to that opening balance,
        # and fold the result into the SAME dqIn cascade — one basis, one rate, one inflow,
        # rather than a second loss mechanism living beside the first. dqIn is split into
        # its statement-sourced and balance-sourced components (dqInStmt / dqInBal) because
        # everything downstream that means "share of THIS statement" (planned EMI split, the
        # transactor/revolver residual split, fullpayShareByCohort, account-side pdqAcct)
        # must keep subtracting only dqInStmt — subtracting the combined dqIn there would
        # deduct balance-sourced money from statement volume it was never part of, i.e.
        # double-count it against dollars that were never billed this month.
        opening = revBal
        # Guard: if billed falls to 0, lossRateT floors to 0 and dqInBal stops accruing — the
        # revolving book runs off with no further loss attribution (riskless run-off).
        # Unreachable from the cockpit UI and realistic demand paths.
        lossRateT = lossP / billed if billed > 0 else 0.0   # blended unit-loss rate this month, post timed-shock
        lossPBal = opening * lossRateT
        dqDenom = (1 - P["phiC"] - P["phiE"]) + P["phiE"] * P["dCu"]
        dqInStmt = lossP / dqDenom
        dqInBal = lossPBal / dqDenom
        dqIn = dqInStmt + dqInBal
        dqShiftMult = 1 + ov.dq_shift
        dqInStmt *= dqShiftMult
        dqInBal *= dqShiftMult
        dqIn *= dqShiftMult
        if dqIn < 0:   # mirrors the old max(0.0, ...) floor
            dqIn = 0.0
            dqInStmt = 0.0
            dqInBal = 0.0

        # Cure hazards, time-varying under the timed shock. Suppressing cures is how blocked
        # customers exit permanently: fewer recover, the rest age through to charge-off.
        # Applied identically to money buckets and account buckets so the two stay in sync.
        hzCt = P["hzC"] * (TS["cureMult"][i] if TS else 1.0)
        hzEt = P["hzE"] * (TS["cureMult"][i] if TS else 1.0)

        # ---- Delinquency buckets (Milestone 3b: dqIn carries the balance-sourced share too) ----
        # No new P&L term is added here and nothing is double-counted: dqIn (statement- +
        # balance-sourced) is the ONLY money entering dq[0]. It ages through the existing six
        # buckets exactly as before and charges off via the existing co -> ncl = co - recov +
        # emiDef path below. The balance-sourced peso leaves revBal exactly once (as revDq,
        # in the revolving block further down) and enters dq[] exactly once (right here) —
        # one peso, one inflow, one eventual charge-off, AT DEFAULTS and across the
        # cockpit-reachable parameter range. This is NOT an unconditional guarantee: revDq
        # (below) clamps the outflow from revBal to revBalPre, so under extreme parameters
        # where dqInBal exceeds revBalPre, the clamp binds — more money enters dq[] here than
        # actually leaves revBal, and the one-peso identity degrades into a phantom loss.
        # Unreachable from the cockpit UI, Monte Carlo, or realistic demand paths.
        blkPrevBal = sum(dq)
        co = dq[5] * (1 - hzCt - hzEt)
        cureF = blkPrevBal * hzCt
        cureE = blkPrevBal * hzEt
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

        # EMI — planned splits off the STATEMENT only, so it must use dqInStmt (see comment above).
        planned = (stmt - dqInStmt) * P["plannedEmi"]
        emiOrig = (planned + cureE) * (1 + P["convFee"])
        dBlend = (P["dPl"] * planned + P["dCu"] * cureE) / (planned + cureE) if (planned + cureE) > 0 else P["dPl"]
        emiOrigHist.append(emiOrig); dBlendHist.append(dBlend); emiOrigNetHist.append(emiOrig * (1 - dBlend))
        emiInt = emiPrin = 0.0
        for k in range(1, 7):
            if t - k >= 1:
                emiInt += emiOrigNetHist[t - 1 - k] * bInt[k - 1]
                emiPrin += emiOrigNetHist[t - 1 - k] * bPrin[k - 1]
        emiDef = 0.0
        if t - 2 >= 1:
            emiDef += P["t3"] * emiOrigHist[t - 3] * dBlendHist[t - 3]
        if t - 3 >= 1:
            emiDef += (1 - P["t3"]) * emiOrigHist[t - 4] * dBlendHist[t - 4]
        emiOut = max(0.0, emiOut + emiOrig - emiPrin - emiDef)

        # ---- Revolving balance (Milestone 3b) -------------------------------------------
        # The statement still splits three ways: dqInStmt to delinquency, planned to the EMI
        # sub-book, and the residual (stmt - dqInStmt - planned) either paid in full
        # (transactor) or carried (revolver) per revolveRate — unchanged from 3a. Interest
        # capitalizes (joins the balance) and is itself subject to the payment split,
        # matching PH card billing. Minimum payment is respected: repaid >= minPay, where
        # minPay is max(minPayRate * outstanding, per-account floor) bounded by outstanding.
        # minPayFloor is a per-account peso amount, so it is scaled by revolverAccts — the
        # OPENING (prior month's closing) goodAcct * revolveRate (Milestone 3b, item 5):
        # actives (3a's basis) is only the TRANSACTING share and undercounts accounts that
        # carry a balance without transacting this month. goodAcct is used here, before the
        # account state machine (further down this loop) overwrites it for month t — at this
        # point it still holds the month t-1 closing value, which is what "opening" means.
        #
        # Balance-sourced delinquency: dqInBal pesos of the OPENING balance already entered
        # dq[0] above. revDq removes that same money from revBal — never re-derived,
        # published as its own output array — guarded so it can never exceed what's left
        # after this month's repayment, and revBal is floored at 0 as a second, redundant
        # safety net.
        #
        # Interest-reversal decision (deliberate, not implicit): interest accrued this month
        # (intBilled) is recognized as revenue this month regardless of whether the principal
        # it capitalizes into later goes delinquent. It is NOT reversed out of revenue
        # retroactively. Instead, because dqInBal is drawn from the OPENING balance (before
        # this month's interest/carry/repayment), any interest capitalized THIS month that is
        # never collected becomes part of the exposure base for a FUTURE month's dqInBal
        # draw, ages through dq[], and is written off via the existing co/ncl path then — the
        # same treatment as principal. This was chosen over revenue reversal because it
        # requires no new mechanism: the same single cascade that already prices statement
        # risk prices balance risk, one month lagged.
        intBilled = opening * P["apr"]
        carried = (stmt - dqInStmt - planned) * P["revolveRate"]
        outstanding = opening + intBilled + carried
        revolverAccts = goodAcct * P["revolveRate"]
        minPay = min(outstanding, max(P["minPayRate"] * outstanding, revolverAccts * P["minPayFloor"]))
        repaid = min(outstanding, max(minPay, P["payRate"] * outstanding))
        revBalPre = outstanding - repaid
        revDq = min(revBalPre, max(0.0, dqInBal))
        revBal = max(0.0, revBalPre - revDq)
        revInt = intBilled
        revRepaid = repaid
        revCarried = carried

        # revenue
        revConv = (planned + cureE) * P["convFee"]
        revIchg = billed * ((1 - P["intlShare"]) * P["ichgDom"] + P["intlShare"] * P["ichgIntl"])
        revTot = revConv + revIchg + emiInt + penColl + revInt

        # ---- Float / funding (Milestone 3b) ---------------------------------------------
        # floatA previously funded the WHOLE statement (stmt * floatm) for a flat floatm
        # months, overlapping with revBal once 3a added it as its own persistent,
        # compounding funded stock. Now floatA funds ONLY the transactor leg (the residual
        # not going to dq/EMI/revolve) — the revolver leg's funding need lives in revBal
        # instead, so it is not double-counted. graceDays (new, Milestone 3b) is the
        # structural basis: transactors are funded across the statement's grace window,
        # graceDays/30 months (30-day-month convention, consistent with this engine's
        # monthly granularity). floatm is NOT dropped — it is kept as a buffer multiplier on
        # top of the grace window (settlement slack, early/late payers), reconciling its role
        # rather than silently retiring an existing DEFAULTS key that Excel builder rows
        # still reference.
        transactorAmt = (stmt - dqInStmt - planned) * (1 - P["revolveRate"])
        # floatA can go negative under an extreme lossMult (dqInStmt + planned exceeding stmt)
        # — unreachable from the cockpit UI and realistic demand paths.
        floatA = transactorAmt * (P["graceDays"] / 30) * P["floatm"]
        dqTot = sum(dq)
        assets = floatA + dqTot + emiOut + revBal
        cof = assets * P["buf"] * P["cof"] / 12
        ncl = co - recov + emiDef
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
        pretax = revTot - grt - cof - ncl - fraud - opex
        ni = pretax - max(pretax, 0) * P["cit"]
        # eclRev (Milestone 3b, PLACEHOLDER coverage rate): revBal at this point is the
        # PERFORMING balance — the delinquent share already exited into dq[] above (see
        # revDq) and is covered by eclDQ instead, so this is not double-provisioning the
        # same peso.
        ecl = (dq[0] * P["eclDQ"][0] + dq[1] * P["eclDQ"][1] + dq[2] * P["eclDQ"][2] + dq[3] * P["eclDQ"][3] +
               dq[4] * P["eclDQ"][4] + dq[5] * P["eclDQ"][5] + emiOut * P["eclEmi"] + floatA * P["eclFloat"] +
               revBal * P["eclRev"])
        prov = ncl + ecl - eclPrev
        eclPrev = ecl
        ptS = revTot - grt - cof - prov - fraud - opex
        niStat = ptS - max(ptS, 0) * P["cit"]

        # ---- account state machine ----
        # delinquency inflow rate per transacting account = share of statement volume going
        # delinquent. Deliberately uses dqInStmt, not the combined dqIn (Milestone 3b): this
        # rate scales TRANSACTING accounts (transactingPre, this month's billed population)
        # into blocked accounts, so the numerator must stay statement-sourced too — the
        # balance-sourced share has no independent account-level basis here and is left to
        # the money-side cascade only (see revolverAccts above for the account-side
        # treatment of the revolving book). Not in the Milestone 3b brief's scope; flagged
        # in the report as a judgment call.
        pdqAcct = dqInStmt / stmt if stmt > 0 else 0.0
        transactingPre = goodAcct * actShare
        inflowAcct = transactingPre * pdqAcct
        blkPrev = sum(blkAcct)
        curesAcct = blkPrev * hzCt
        emiResAcct = blkPrev * hzEt
        coAcct = blkAcct[5] * (1 - hzCt - hzEt)
        for k in range(5, 0, -1):
            blkAcct[k] = blkAcct[k - 1] * (1 - hzCt - hzEt)
        blkAcct[0] = inflowAcct
        churnOutAcct = goodAcct * churn if t > P["churnStart"] else 0.0
        goodAcct = max(0.0, goodAcct + tot[i] - churnOutAcct - inflowAcct + curesAcct + emiResAcct)
        churnedCum += churnOutAcct
        chargedOffCum += coAcct
        blocked = sum(blkAcct)
        netActive = goodAcct * actShare

        # profiles: accounts aged >= 6 weighted by full-pay share. Uses dqInStmt
        # (Milestone 3b), not the combined dqIn — this is "share of THIS statement", same
        # reason as `planned`/`carried` above. Definition otherwise unchanged (Milestone 6
        # scope); see CLAUDE.md Milestone 3b state for the recorded broadening decision.
        fullpayShareByCohort[t - 1] = (stmt - dqInStmt - planned) / stmt if stmt > 0 else 0.0
        prof = 0.0
        for v in range(1, t - 5):
            prof += tot[v - 1] * (1 - churn) ** max(0, t - v + 1 - P["churnStart"]) * fullpayShareByCohort[v - 1]

        # write outputs
        vals = dict(billed=billed, billedOm=billedOm, actives=actives, activesOm=activesOm, stmt=stmt,
                    lossP=lossP, dqIn=dqIn, dqTot=dqTot, co=co, recov=recov, cureF=cureF, cureE=cureE,
                    penPool=penPool, penColl=penColl, emiOrig=emiOrig, emiInt=emiInt, emiPrin=emiPrin,
                    emiDef=emiDef, emiOut=emiOut, floatA=floatA, assets=assets, revConv=revConv,
                    revIchg=revIchg, revInt=revInt, revTot=revTot, revBal=revBal, revRepaid=revRepaid,
                    revCarried=revCarried, revDq=revDq, grt=grt, cof=cof, ncl=ncl, fraud=fraud, cac=cac,
                    bureauC=bureauC, kycC=kycC, svcC=svcC, txnC=txnC, collC=collC, payC=payC, fixC=fixC,
                    schemeC=schemeC,
                    opex=opex, pretax=pretax, ni=ni, ecl=ecl, prov=prov, niStat=niStat, profiles=prof,
                    unitLoss=(lossP / billed if billed > 0 else 0.0), grossAdd=tot[i], netActive=netActive,
                    blockedAcct=blocked, goodAcct=goodAcct, churnedCumAcct=churnedCum,
                    chargedOffCumAcct=chargedOffCum)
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
