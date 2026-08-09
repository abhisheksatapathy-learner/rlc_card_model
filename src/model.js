// RLC portfolio model — JS port of engine_v4 (portfolio-level, matches Excel Model tab logic)
const CURVES = {"act": [0.8, 0.68, 0.62, 0.6, 0.58, 0.56, 0.5533, 0.5467, 0.54, 0.5333, 0.5267, 0.52, 0.5167, 0.5133, 0.51, 0.5067, 0.5033, 0.5, 0.4967, 0.4933, 0.49, 0.4867, 0.4833, 0.48, 0.4783, 0.4767, 0.475, 0.4733, 0.4717, 0.47, 0.4683, 0.4667, 0.465, 0.4633, 0.4617, 0.46], "bil": [0.45, 0.5, 0.55, 0.5667, 0.5833, 0.6, 0.6033, 0.6067, 0.61, 0.6133, 0.6167, 0.62, 0.62, 0.62, 0.62, 0.62, 0.62, 0.62, 0.62, 0.62, 0.62, 0.62, 0.62, 0.62, 0.62, 0.62, 0.62, 0.62, 0.62, 0.62, 0.62, 0.62, 0.62, 0.62, 0.62, 0.62], "mat": [0.55, 0.75, 0.95, 1.05, 1.125, 1.2, 1.183, 1.167, 1.15, 1.1, 1.05, 1.0, 0.992, 0.983, 0.975, 0.967, 0.958, 0.95, 0.945, 0.94, 0.935, 0.93, 0.925, 0.92, 0.918, 0.917, 0.915, 0.913, 0.912, 0.91, 0.908, 0.907, 0.905, 0.903, 0.902, 0.9], "cal": [0.85, 0.86, 0.87, 0.88, 0.89, 0.9, 0.917, 0.933, 0.95, 0.967, 0.983, 1.0, 1.008, 1.017, 1.025, 1.033, 1.042, 1.05, 1.058, 1.067, 1.075, 1.083, 1.092, 1.1, 1.103, 1.107, 1.11, 1.113, 1.117, 1.12, 1.125, 1.13, 1.135, 1.14, 1.145, 1.15], "sea": [0.88, 0.92, 0.97, 0.98, 1.02, 1.06, 0.98, 1.0, 1.02, 1.04, 1.1, 1.28]};

const DEFAULTS = {
  // Card interchange (Milestone 2 — replaces the RLC's 8% processing fee at unchanged
  // product size). PLACEHOLDER values pending real scheme/network calibration.
  ichgDom: 0.0175, ichgIntl: 0.0120, intlShare: 0.06, schemeBps: 0.0013, schemeTxnFee: 1.50,
  floatm: 1.2, dst: 0.0075,
  // graceDays (Milestone 3b) — days a transactor's spend is funded before repayment, i.e.
  // the statement/payment grace window. Replaces floatm as the structural basis of floatA;
  // floatm is retained as a buffer multiplier on top of it (see the floatA comment below).
  graceDays: 21,
  // RETIRED AS INPUTS (Milestone 5b package a). EMI ("equated monthly instalment"
  // conversion) has been DELETED from the engine — it was a relic of the RLC
  // revolving-digital-credit fork with no place in a physical credit-card model. The engine
  // no longer reads emiRate, convFee, t3, or plannedEmi anywhere. Kept as DEFAULTS keys
  // (not deleted) following the floatm/revolveRate/payRate precedent — historical
  // Excel-builder rows and the Milestone 3b/5a decision record still reference them, and
  // deleting the keys entirely would silently shrink the DEFAULTS key set check.js CHECK 2
  // guards. See docs/project-milestones.md Milestone 5b for the removal record.
  emiRate: 0.03, convFee: 0.05, t3: 0.45, plannedEmi: 0.10,
  // dPl was the planned-EMI-leg default rate for dBlend (EMI's blended default rate) —
  // RETIRED alongside EMI, same reasoning as above.
  dPl: 0.04,
  // dCu is NOT retired — it is NOT EMI-specific. It still feeds dqDenom = (1 - phiC - phiE)
  // + phiE * dCu below, which is read every month regardless of EMI's existence.
  dCu: 0.12,
  ulOwn: 0.025, ulOpen: 0.04,
  phiC: 0.42, phiE: 0.18, hzC: 0.22, hzE: 0.09, rec: 0.08, recLag: 6,
  baseOwn: 4000000, owApply: 0.18, owKyc: 0.92, owCredit: 0.50, owApprove: 0.82, owActivate: 0.86, hazOwn: 0.055, ownRampMonths: 6, cacOwn: 75,
  baseOm: 8000000, omApply: 0.14, omKyc: 0.72, omCredit: 0.40, omApprove: 0.58, omActivate: 0.68, hazOm: 0.05, omStart: 6, omRampMonths: 12, costPerApp: 120, bureau: 60,
  churn: 0.012, churnStart: 4, demand: 1.0,
  limStart: 5000, limStep: 1.25, limElig: 0.50, limFreq: 3, limCap: 20000,
  cof: 0.07, buf: 1.05,
  svc: 22, txnCost: 3, txnPer: 4, collRate: 0.035, instapay: 9, kyc: 55,
  // fix* = FIXED operating cost (team, tech, overhead), not foreign exchange. fx* is
  // reserved for genuine FX from Milestone 4 onward — do not reuse it here.
  fixStart: 4000000, fixEnd: 12000000, fixRamp: 24,
  grt: 0.05, cit: 0.25,
  fraudOwn: 0.001, fraudOm: 0.004,
  eclDQ: [0.25, 0.45, 0.60, 0.75, 0.85, 0.92], eclFloat: 0.01,
  // eclEmi RETIRED (Milestone 5b package a) alongside EMI — no emiOut asset remains to
  // provision against. Kept as a DEFAULTS key, not deleted (same precedent as above).
  eclEmi: 0.06,
  // eclRev is PLACEHOLDER — stage-1 PFRS 9 coverage on the PERFORMING revolving balance
  // (revBal after the Milestone 3b delinquency outflow IS the performing balance; the
  // non-performing share already exits into dq[] and is covered by eclDQ instead). Set
  // materially higher than eclFloat because a revolving unsecured balance carries more
  // stage-1 risk than the float, pending real portfolio calibration.
  eclRev: 0.02,
  lossMult: 1.0,
  // cross-sell (feeder economics)
  premConv: 0.12, premLTV: 38000, premCACavoided: 3500, premDiscount: 0.15,
  // Revolving balance & interest income (Milestone 3a). apr sits AT the BSP Circular 1165
  // (19 Jan 2023) ceiling of 3%/month (36%/year) on unpaid outstanding credit card balance;
  // aprCap is that ceiling as an explicit parameter (BSP reviews it every 6 months) so it is
  // never a buried constant. Do not raise apr above aprCap without a regulatory check.
  apr: 0.03, aprCap: 0.03,
  // RETIRED AS INPUTS (Milestone 3c). The engine no longer reads either key: payment
  // behaviour is now segmented (paySegMix0 / payRateBySeg / payMigrate). Both are kept
  // rather than deleted — Excel builder rows, the 3a/3b comparison record, and the
  // DEFAULTS key set all reference them, the same precedent floatm set in 3b. The live
  // equivalents are published as DERIVED OUTPUTS: revolveRateEff and payRateEff.
  revolveRate: 0.42,
  payRate: 0.28,
  minPayRate: 0.05, minPayFloor: 500,
  // ---- Payment-behaviour segments (Milestone 3c) — ALL PLACEHOLDER pending pilot data ----
  // Three PERFORMING states: 0 = full (pays the statement in full), 1 = partial, 2 = minimum.
  // Delinquency is NOT a fourth state — it remains the dq[] six-bucket cascade's job.
  paySegMix0: [0.45, 0.30, 0.25],                 // mix at origination, month i=0 (M1)
  // ---- Origination mix drift (Milestone 8) — PLACEHOLDER, ships INERT ------------------
  // paySegMix0End is the mix at origination for the LAST origination month (i=35, M36). Every
  // calendar month i's new originations enter at effMix[s] = paySegMix0[s] +
  // (paySegMix0End[s]-paySegMix0[s]) * i/(T-1), a straight-line interpolation between the two
  // vectors across the 36-month horizon. At i=0 effMix == paySegMix0 exactly; at i=T-1=35
  // effMix == paySegMix0End exactly. paySegMix0End DEFAULTS to a byte-identical copy of
  // paySegMix0 by explicit decision: there is no sourced research indicating which direction
  // underwriting-quality mix should drift over an origination horizon (unlike rwdEarnRate,
  // where the gap was in redemption *value*; here the gap is in vintage-cohort composition
  // data, which no pilot has produced yet). Inventing a non-trivial default would fabricate a
  // finding. With paySegMix0End == paySegMix0, effMix[s] == paySegMix0[s] for every month by
  // construction (any convex combination of two identical vectors equals that vector) — this
  // is the same "ships inert, off-switch bit-identical" precedent as rwdEarnRate:0 and
  // cureToRevBal, verified empirically in tests/audit.js (TEST 17b).
  paySegMix0End: [0.45, 0.30, 0.25],
  payRateBySeg: [1.00, 0.35, 0.05],               // repayment rate on that segment's outstanding
                                                  // (minimum sits exactly at the regulatory minPayRate)
  payMigrate: [[0.85, 0.12, 0.03],                // row-stochastic monthly migration, rows = FROM state
               [0.15, 0.70, 0.15],
               [0.05, 0.20, 0.75]],
  // ---- Rewards (Milestone 3d) — earn-rate accrual against spend, PLACEHOLDER/UNCALIBRATED ----
  // Rewards cost is recognised monthly as earned on spend: eligibleSpend = billed *
  // rwdEligibleShare, rwd = eligibleSpend * rwdEarnRate. billed is the IDENTICAL spend base
  // revIchg (interchange) is computed on — reused directly, never recomputed in parallel, so
  // the two legs can never silently diverge (audit.js pins this). There is deliberately NO
  // redemption liability, NO breakage, and NO points inventory — this is a simplification,
  // not an oversight (implicitly assumes 100% redemption, which OVERSTATES cost, a known and
  // conservative direction of error). Cash outflow is recognised in the SAME month as the
  // accrual, so the cash and statutory bases stay coincident for this line — a genuine
  // redemption-liability milestone (deferred, not scheduled) would refine this timing.
  //
  // rwdEarnRate ships at 0 by EXPLICIT DECISION. docs/research/ph-card-rewards-benchmarks.md
  // sources earn rates for PH cards (they cluster around 1 point per PHP20-35) but NOT
  // per-point redemption value for any card, so no defensible effective cost rate is
  // derivable yet. Any non-zero default here would be a fabricated cost carrying false
  // precision into a launch decision. Zero is the honest placeholder until Section B of that
  // research doc is filled — the shipped baseline therefore STILL OMITS rewards cost and
  // must not be read as a complete P&L. Do not copy a number from the research doc into this
  // default; it would misrepresent sourced-earn-rate data as a calibrated effective cost.
  rwdEarnRate: 0,
  // rwdEligibleShare — share of billed spend that actually earns rewards (real card
  // programs exclude quasi-cash, government payments, utilities, balance transfers, etc.).
  // PLACEHOLDER at 1.0 = "no exclusions modelled yet", which is conservative in the COST
  // direction (overstates eligible spend, and therefore overstates rewards cost, rather than
  // understating it).
  rwdEligibleShare: 1.0,
  // ---- Cure re-route (Milestone 5a) ----------------------------------------------------
  // Historically (3b/3c/3d) a cured delinquent balance never returned to revBal and was
  // never booked as cash received: cureE (the EMI-hazard share, hzE, of last month's
  // closing dq[] buckets) fed emiOrig = (planned + cureE) * (1 + convFee), i.e. it was
  // implicitly CONVERTED TO EMI, while cureF (the hzC share) simply vanished from the
  // model with no booking at all (implicitly "paid off"). See docs/project-milestones.md,
  // Milestone 3b closing note, for the original decision and its explicit warning that
  // changing this needs RE-VERIFYING the shared-cascade no-double-count guarantee, not
  // just re-routing pesos.
  //
  // cureToRevBal: true (Master decision, Milestone 5a) changes ONLY the cureE leg: instead
  // of feeding emiOrig, cureE now returns to revBal as PERFORMING debt, entering the
  // `minimum` payment segment (segBal[2]/segAcct[2]) — a customer who has just cured is
  // behaviourally unlikely to be a full payer. It is NOT booked as cash received and NOT
  // charged off; it is still owed and still earns interest, exactly like any other
  // revolving balance, starting the following month (this month's segInt is computed on
  // the OPENING segBalIn, before cureE arrives — the same one-month seasoning lag 3b/3c
  // already use for every other balance-sourced flow). cureF's treatment is UNCHANGED by
  // this flag — it still vanishes with no booking; only the (former) EMI-conversion leg is
  // re-routed.
  //
  // ---- Milestone 5b package (a): EMI DELETED, cureToRevBal: false REDEFINED -------------
  // EMI itself has now been removed from the engine entirely (Milestone 5b package a — see
  // docs/project-milestones.md). cureToRevBal: false can therefore no longer feed cureE into
  // an EMI conversion that no longer exists. It is REDEFINED (not removed — the flag is kept)
  // as a genuinely conservative alternative scenario: cured balance does NOT return to
  // revBal; instead cureE exits the model via IMMEDIATE charge-off straight to ncl (see
  // cureEChargeOff in the loop body), with NO recovery lag — deliberately NOT routed through
  // co/coHist, so it can never earn a lagged P.rec recovery the way a normal charge-off does.
  // This makes cureToRevBal: false STRICTLY WORSE than true (cured money is written off
  // outright rather than becoming a performing, interest-earning balance), which is the
  // conservative direction the flag is meant to represent.
  //
  // cureToRevBal: false is THEREFORE NO LONGER BIT-IDENTICAL to any historical frozen engine
  // (it used to reproduce tests/fixtures/model_3d_frozen.js exactly — that gate is retired,
  // see audit.js TEST 14a and tests/reduction.js for the retirement notes; the frozen
  // fixtures themselves are left on disk unmodified as historical artifacts). true remains
  // the live default (Master decision, Milestone 5a).
  cureToRevBal: true,
  // ---- Annual fee (Milestone 7) — stock fee billed at account-year anniversaries -------
  // docs/research/ph-card-annual-fees.md sources primary-card annual fees directly off two
  // major PH issuers' own published fee tables (BPI, Security Bank) plus a qualitative
  // confirmation from a third (RCBC). Mass-market/entry-tier primary-card fees cluster
  // roughly PHP1,350-2,500/year (BPI Rewards Card 1,550; BPI Family 1,350; BPI Gold Rewards
  // 2,250; BPI Amore Cashback 2,050; Security Bank Classic 2,000; Security Bank Gold 2,500),
  // with premium tiers materially higher (BPI Platinum Rewards 4,000, BPI Signature 5,500,
  // Security Bank Platinum 4,000, Security Bank World 5,000) and a handful of fee-free
  // products at the bottom (BPI Free+/eCredit, Security Bank Wave/Next). annualFee is set to
  // 2,000 — the Security Bank Classic (entry) tier figure, close to the BPI mass-market
  // cluster's midpoint — as a PLACEHOLDER pending calibration to this product's actual
  // target tier; it is NOT a blended/weighted average across issuers or tiers (no tier mix
  // is assumed). Do not read this as a calibrated figure.
  annualFee: 2000,
  // annualFeeOn is the toggle distinguishing a fee-charging product configuration from a
  // fee-free one (product-owner requirement, Milestone 7). Defaulted TRUE: all three sourced
  // issuers (BPI, Security Bank, RCBC) charge an annual fee on their mass-market primary
  // cards after the first year; fee-free products exist at each issuer but are the minority
  // of the lineup (BPI Free+/eCredit; Security Bank Wave/Next), so charging is the realistic
  // baseline for a mass-market physical card, not the exception.
  annualFeeOn: true,
};

// Share of a segment's statement residual that is CARRIED rather than paid in full.
// This is the DEFINITION of the three states, not a tunable — a "full" payer carries
// nothing by definition. "partial" and "minimum" both carry the statement forward and are
// distinguished by how fast they then repay the balance (payRateBySeg), not by how much of
// the statement they carry.
const CARRY_BY_SEG = [0, 1, 1];

// Segments that can carry BALANCE-SOURCED credit risk. A full payer extinguishes its
// balance every month, so there is no balance left to roll into delinquency — its risk
// lives in dqInStmt (missing the statement outright, a separate path) and in payMigrate
// (ceasing to be a full payer). Charging it here too would double-count.
const BAL_RISK_BY_SEG = [0, 1, 1];

// out[j] = sum_i v[i]*M[i][j] — row vector times row-stochastic matrix.
function rowVecTimesMatrix(v, M) {
  const out = [0, 0, 0];
  for (let j = 0; j < 3; j++) {
    let s = 0;
    for (let i = 0; i < 3; i++) s += v[i] * M[i][j];
    out[j] = s;
  }
  return out;
}

// Stationary distribution of a 3x3 row-stochastic matrix via power iteration. Explicit
// nested loops (no vectorised ops) so JS and Python have identical floating-point operation
// order and parity stays bit-exact.
function stationaryDist(M) {
  let pi = [1 / 3, 1 / 3, 1 / 3];
  for (let iter = 0; iter < 10000; iter++) {
    const nxt = [0, 0, 0];
    for (let j = 0; j < 3; j++) {
      let s = 0;
      for (let i = 0; i < 3; i++) s += pi[i] * M[i][j];
      nxt[j] = s;
    }
    const s = nxt[0] + nxt[1] + nxt[2];
    if (s > 0) { pi = [nxt[0] / s, nxt[1] / s, nxt[2] / s]; } else { pi = nxt; }
  }
  return pi;
}

// ---- TIMED SHOCK ------------------------------------------------------------
// Generic shock intensity weight in [0,1] for month t:
//   before start -> 0 | onset months ramp 0->1 | hold months at 1 | recov months decay 1->0 | after -> 0
function shockW(t, start, onset, hold, recov) {
  if (t < start) return 0;
  const x = t - start;
  if (x < onset) return (x + 1) / (onset + 1);
  const y = x - onset;
  if (y < hold) return 1;
  const z = y - hold;
  if (z < recov) return 1 - (z + 1) / recov;
  return 0;
}
// Build the four per-month path arrays from a timed-shock config. Returns null when disabled,
// so simulate() behaves EXACTLY as before when no timed shock is supplied.
function buildTimed(cfg, T) {
  if (!cfg) return null;
  const w = (c) => { const a = new Array(T).fill(0); if (c && c.on) for (let t = 1; t <= T; t++) a[t - 1] = shockW(t, c.start, c.onset || 0, c.hold, c.recov); return a; };
  const anyOn = ["credit", "demand", "orig", "cure"].some(k => cfg[k] && cfg[k].on);
  if (!anyOn) return null;
  const out = { wCredit: w(cfg.credit), wDemand: w(cfg.demand), wOrig: w(cfg.orig), wCure: w(cfg.cure),
                creditOn: !!(cfg.credit && cfg.credit.on), peak: cfg.credit ? cfg.credit.peak : 0 };
  out.demandMult = new Array(T).fill(1); out.origMult = new Array(T).fill(1); out.cureMult = new Array(T).fill(1);
  for (let i = 0; i < T; i++) {
    if (cfg.demand && cfg.demand.on) out.demandMult[i] = 1 + (cfg.demand.trough - 1) * out.wDemand[i];
    if (cfg.orig && cfg.orig.on) {
      const floor = cfg.orig.floor != null ? cfg.orig.floor : 0;
      out.origMult[i] = 1 + (floor - 1) * out.wOrig[i];
      // post-crisis approval tightening (default 1 = off): applies from shock start onward
      const tg = cfg.orig.tighten != null ? cfg.orig.tighten : 1;
      if (tg !== 1 && (i + 1) >= cfg.orig.start) out.origMult[i] *= tg;
    }
    if (cfg.cure && cfg.cure.on) out.cureMult[i] = 1 + (cfg.cure.floor - 1) * out.wCure[i];
  }
  return out;
}

function simulate(P, shocks) {
  // shocks (optional): {lossMult, demandPath[36], dqShift, churnMult, timed:{credit,demand,orig,cure}}
  const T = 36;
  const sh = shocks || {};
  const baseLossMult = (sh.lossMult || 1) * P.lossMult;
  const TS = buildTimed(sh.timed, T);
  const churn = P.churn * (sh.churnMult || 1);

  // originations — both channels: finite pool from six-stage funnel, worked through monthly
  const poolOwn = P.baseOwn * P.owApply * P.owKyc * P.owCredit * P.owApprove * P.owActivate;
  const poolOm  = P.baseOm  * P.omApply * P.omKyc * P.omCredit * P.omApprove * P.omActivate;
  const own = [], om = [];
  let remO = poolOwn, remM = poolOm;
  for (let t = 1; t <= T; t++) {
    const oM = TS ? TS.origMult[t - 1] : 1;   // timed origination pause / re-ramp
    const rampO = Math.min(1, t / P.ownRampMonths);
    const o = remO * P.hazOwn * rampO * oM; own.push(o); remO -= o;
    if (t < P.omStart) { om.push(0); }
    else {
      const rampM = Math.min(1, (t - P.omStart + 1) / P.omRampMonths);
      const m = remM * P.hazOm * rampM * oM; om.push(m); remM -= m;
    }
  }
  const tot = own.map((o, i) => o + om[i]);
  const ownShare = tot.map((d, i) => d > 0 ? own[i] / d : 1);

  // limit ladder (two-segment with cap)
  const ladder = [];
  for (let age = 1; age <= T; age++) {
    const n = Math.floor(age / P.limFreq);
    ladder.push(P.limElig * Math.min(P.limCap, P.limStart * Math.pow(P.limStep, n)) + (1 - P.limElig) * P.limStart);
  }

  // per-activated costs derived from funnel stage rates
  const cacOm = P.costPerApp / (P.omKyc * P.omCredit * P.omApprove * P.omActivate);
  const appsOwn = 1 / (P.owKyc * P.owCredit * P.owApprove * P.owActivate);
  const appsOm  = 1 / (P.omKyc * P.omCredit * P.omApprove * P.omActivate);
  const bureauPerOwn = 1 / (P.owCredit * P.owApprove * P.owActivate);   // bureau pulled at credit-check entry (KYC-passed)
  const bureauPerOm  = 1 / (P.omCredit * P.omApprove * P.omActivate);

  // Stationary distribution of payMigrate — a calibration anchor, not consumed by the
  // monthly loop. Computed once, outside the loop.
  const paySegStationary = stationaryDist(P.payMigrate);

  const M = k => new Array(T).fill(0);
  const out = { billed: M(), billedOm: M(), actives: M(), activesOm: M(), stmt: M(), lossP: M(), dqIn: M(),
    dqTot: M(), co: M(), recov: M(), cureF: M(), cureE: M(), penPool: M(), penColl: M(),
    floatA: M(), assets: M(),
    revIchg: M(), revInt: M(), revTot: M(), revBal: M(), revRepaid: M(), revCarried: M(), revDq: M(),
    grt: M(), cof: M(), ncl: M(), fraud: M(), rwd: M(), annFeeRev: M(),
    cac: M(), bureauC: M(), kycC: M(), svcC: M(), txnC: M(), collC: M(), payC: M(), fixC: M(), schemeC: M(), opex: M(),
    pretax: M(), ni: M(), cum: M(), ecl: M(), prov: M(), niStat: M(), cumStat: M(),
    newAcc: tot.slice(), ownOrig: own, omOrig: om, profiles: M(), unitLoss: M(), cumOp: M(),
    grossAdd: M(), netActive: M(), blockedAcct: M(), goodAcct: M(), cumGross: M(), netAdd: M(),
    churnedCumAcct: M(), chargedOffCumAcct: M(),
    // ---- Payment-behaviour segments (Milestone 3c) ----
    segAcctFull: M(), segAcctPart: M(), segAcctMin: M(), segBalFull: M(), segBalPart: M(), segBalMin: M(),
    revolveRateEff: M(), payRateEff: M(), stmtResidual: M() };
  out.paySegStationary = paySegStationary;

  // account-level state machine (counts): good-standing <-> blocked, exits = churn + charge-off
  let goodAcct = 0; const blkAcct = [0, 0, 0, 0, 0, 0];
  let churnedCum = 0, chargedOffCum = 0;

  let dq = [0, 0, 0, 0, 0, 0], penPool = 0, eclPrev = 0, revBal = 0;
  // segAcct/segBal (Milestone 3c) — good-standing accounts / revolving balance partitioned
  // by payment segment. segAcct is a partition of goodAcct; segBal is a partition of revBal.
  let segAcct = [0, 0, 0], segBal = [0, 0, 0];
  const coHist = [];
  const fullpayShareByCohort = new Array(T).fill(0);

  for (let t = 1; t <= T; t++) {
    const demandT = (sh.demandPath ? sh.demandPath[t - 1] : 1) * P.demand * (TS ? TS.demandMult[t - 1] : 1);
    // ---- Origination mix drift (Milestone 8) — effective mix for THIS month's new originations
    // effMix[s] linearly interpolates paySegMix0 -> paySegMix0End across the 36-month horizon
    // (i=0..T-1). At DEFAULTS (paySegMix0End == paySegMix0) this reduces to paySegMix0[s]
    // identically every month by construction (see DEFAULTS comment). Computed once per
    // calendar month here, ahead of every usage site below (the w-fallback, the segShare
    // fallback, and the origination injection into segAcct further down this loop).
    const effMix = [0, 1, 2].map(s => P.paySegMix0[s] + (P.paySegMix0End[s] - P.paySegMix0[s]) * (t - 1) / (T - 1));
    let billed = 0, billedOm = 0, actives = 0, activesOm = 0, lossP0 = 0, openSurv = 0, annFeeRev = 0;
    for (let v = 1; v <= t; v++) {
      const age = t - v + 1;
      const surv = Math.pow(1 - churn, Math.max(0, age - P.churnStart));
      const act = tot[v - 1] * surv * CURVES.act[age - 1];
      const b = act * CURVES.bil[age - 1] * ladder[age - 1] * CURVES.sea[(t - 1) % 12] * demandT;
      const ulC0 = (ownShare[v - 1] * P.ulOwn + (1 - ownShare[v - 1]) * P.ulOpen) * CURVES.mat[age - 1] * CURVES.cal[t - 1];
      billed += b; actives += act; lossP0 += b * ulC0; openSurv += tot[v - 1] * surv;
      billedOm += b * (1 - ownShare[v - 1]); activesOm += act * (1 - ownShare[v - 1]);
      // ---- Annual fee (Milestone 7) — charged ONCE per vintage at each 12-month account-age
      // anniversary (12, 24, 36), i.e. NOT at origination (age 1) — this mirrors the sourced
      // first-year-waiver pattern common across PH issuers (see DEFAULTS comment and
      // docs/research/ph-card-annual-fees.md) and is the billing timing the task brief itself
      // specifies. Population base is tot[v-1]*surv — the SAME vintage-level, churn-survived
      // account count already computed above for `act`, but WITHOUT the further CURVES.act
      // dampening: this is a stock fee billed on every account still on the books, not a
      // usage fee scaled by transacting/billing activity. It deliberately does NOT exclude
      // blocked/delinquent-but-not-charged-off accounts (real issuers bill open accounts
      // regardless of delinquency status, since it's a stock fee, not a usage fee) — `surv`
      // is churn survival only, so delinquent-but-open accounts of this vintage are still
      // counted here. It also does not separately net out this vintage's charged-off share,
      // because charge-off is tracked only in the portfolio-level account state machine
      // (goodAcct/blkAcct below), not per-vintage — the same structural approximation the
      // existing act/billed/lossP0 lines above already make. A genuine per-vintage
      // good-standing count is a larger refactor, out of scope here.
      if (P.annualFeeOn && (age === 12 || age === 24 || age === 36)) {
        annFeeRev += tot[v - 1] * surv * P.annualFee;
      }
    }
    // Time-varying loss multiplier. Unit loss scales LINEARLY with the multiplier (billing side is
    // independent of losses), so a target LEVEL can be hit exactly in one pass: mult = level / ul0.
    const ul0 = billed > 0 ? lossP0 / billed : 0;
    let lossMultT = baseLossMult;
    if (TS && TS.creditOn && TS.wCredit[t - 1] > 0 && ul0 > 0) {
      const baseLevel = ul0 * baseLossMult;
      const level = baseLevel + (TS.peak - baseLevel) * TS.wCredit[t - 1];
      lossMultT = level / ul0;
    }
    const lossP = lossP0 * lossMultT;
    // Guard: if billed falls to 0, lossRateT floors to 0 and every segment's balance-sourced
    // draw (below) stops accruing — the revolving book runs off with no further loss
    // attribution (riskless run-off). Unreachable from the cockpit UI and realistic demand
    // paths.
    const lossRateT = billed > 0 ? lossP / billed : 0;   // blended unit-loss rate this month, post timed-shock
    const actShare = openSurv > 0 ? actives / openSurv : 0;   // account-weighted transacting share
    const stmt = billed;

    // ---- Segmented payment behaviour (Milestone 3c): migrate the opening state ------------
    // Hoisted here — the ONE structural change from 3b's statement order (F3, Milestone 3c
    // 3rd review pass). The balance-sourced delinquency draw below is derived from segBalIn,
    // the OPENING, post-migration segment balance, which depends only on last month's
    // segAcct/segBal and this month's payMigrate — nothing else in the loop. segAcct/segBal
    // still hold month t-1's CLOSING values here — the account state machine (further down
    // this loop) hasn't touched them yet. Rows of payMigrate are stochastic, so
    // sum(segBalIn) == last month's revBal exactly.
    const segAcctIn = rowVecTimesMatrix(segAcct, P.payMigrate);
    const segBalIn = rowVecTimesMatrix(segBal, P.payMigrate);
    // Segment weights — account shares of the opening, post-migration performing book. Falls
    // back to effMix (Milestone 8; == paySegMix0 at DEFAULTS) when the book is empty (month 1),
    // which is what makes month 1 reduce exactly to 3b's constant revolveRate at DEFAULTS.
    const segAcctTot = segAcctIn[0] + segAcctIn[1] + segAcctIn[2];
    const w = segAcctTot > 0
      ? [segAcctIn[0] / segAcctTot, segAcctIn[1] / segAcctTot, segAcctIn[2] / segAcctTot]
      : [effMix[0], effMix[1], effMix[2]];

    // dqDenom / dqInStmt depend only on billed/lossP — never on the revolving balance.
    const dqDenom = (1 - P.phiC - P.phiE) + P.phiE * P.dCu;
    let dqInStmt = lossP / dqDenom;

    // ---- Balance-sourced delinquency (Milestone 3c, F3 — the ruled design) ----------------
    // A full payer ("full", segment 0) extinguishes its balance every month, so it has no
    // balance left to roll into delinquency. Its credit risk lives in two OTHER places,
    // unaffected by this block: dqInStmt (it misses the statement outright — a separate path,
    // above) and payMigrate (it stops being a full payer next month). Charging it a
    // balance-sourced draw here too would double-count. BAL_RISK_BY_SEG (module scope, next
    // to CARRY_BY_SEG) excludes it BY CONSTRUCTION — not via a clamp that happens to floor it
    // at zero.
    //
    // Basis is OPENING balance (segBalIn, this month's post-migration balance, before this
    // month's repayment) — 3b's deliberate timing convention (one-month seasoning lag),
    // KEPT here unchanged. A post-repayment (segPre) basis was tried in an earlier review pass
    // and reverted: it silently changed 3b's timing semantics inside what was meant to be a
    // pure segmentation refactor. Re-basing to post-repayment is a real, separate modelling
    // question — deferred to Milestone 3d, not decided here.
    //
    // segDqRaw is written per segment, and dqInBal is written AGAIN as its own top-level
    // expression — deliberately not sum(segDqRaw) — because audit.js TEST 12b pins the two
    // SEPARATELY, not against each other: sum(segDq) is checked against the published
    // revDq, and dqInBal is checked against the published dqIn via the complement
    // dqIn - revDq == lossP/dqDenom. Do not "simplify" this into a single sum.
    const segDqRaw = [0, 0, 0];
    for (let s = 0; s < 3; s++) segDqRaw[s] = segBalIn[s] * lossRateT / dqDenom * BAL_RISK_BY_SEG[s];
    let dqInBal = (segBalIn[1] + segBalIn[2]) * lossRateT / dqDenom;
    let dqIn = dqInStmt + dqInBal;
    // dqShiftMult (Monte Carlo only — 0 at DEFAULTS, see TEST 9) is applied to both legs and
    // to each segment's raw draw, so revDq (== sum(segDq)) keeps matching dqInBal exactly even
    // under a shock.
    const dqShiftMult = 1 + (sh.dqShift || 0);
    dqInStmt *= dqShiftMult; dqInBal *= dqShiftMult; dqIn *= dqShiftMult;
    segDqRaw[0] *= dqShiftMult; segDqRaw[1] *= dqShiftMult; segDqRaw[2] *= dqShiftMult;
    if (dqIn < 0) { dqIn = 0; dqInStmt = 0; dqInBal = 0; segDqRaw[0] = 0; segDqRaw[1] = 0; segDqRaw[2] = 0; }   // mirrors the old Math.max(0, ...) floor, extended per segment

    // Cure hazards, time-varying under the timed shock. Suppressing cures IS the mechanism by which
    // blocked customers exit permanently: fewer recover, the rest age through to charge-off.
    // Applied identically to the money buckets and the account buckets so the two stay in sync.
    const hzCt = P.hzC * (TS ? TS.cureMult[t - 1] : 1);
    const hzEt = P.hzE * (TS ? TS.cureMult[t - 1] : 1);

    // co/cureF/cureE read the PRE-update dq[] (last month's closing buckets) and do not
    // depend on this month's inflow at all — 3b's position, restored (F3 needs no reorder here).
    const dqPrevTot = dq.reduce((a, b) => a + b, 0);
    const co = dq[5] * (1 - hzCt - hzEt);
    const cureF = dqPrevTot * hzCt, cureE = dqPrevTot * hzEt;
    // ---- Cure re-route, cureToRevBal:false leg (Milestone 5b package a) ------------------
    // See the DEFAULTS cureToRevBal comment for the full redefinition. At cureToRevBal:false
    // cureE exits the model here as an IMMEDIATE charge-off straight into ncl below, with NO
    // recovery lag (deliberately NOT routed through co/coHist, so it never earns a lagged
    // P.rec recovery the way co does). At cureToRevBal:true this is 0 — cureE instead enters
    // segBal[2] further below, as PERFORMING debt.
    const cureEChargeOff = P.cureToRevBal ? 0 : cureE;

    // ---- Delinquency aging ----------------------------------------------------------------
    // No new P&L term is added here and nothing is double-counted: dqIn (statement- +
    // balance-sourced) is the ONLY money entering dq[0]. It ages through the existing six
    // buckets exactly as before and charges off via the existing co -> ncl = co - recov +
    // emiDef path below.
    const nd = [dqIn, 0, 0, 0, 0, 0];
    for (let k = 5; k >= 1; k--) nd[k] = dq[k - 1] * (1 - hzCt - hzEt);
    dq = nd;
    // Late fees arrive in Milestone 4, penalty APR in Milestone 3. P.pen/P.retro no longer
    // exist (referencing them would give NaN here) — penPool/penColl compute to a literal
    // zero, but the output arrays are kept so the key set stays stable.
    const penColl = 0;
    penPool = 0;
    coHist.push(co);
    const recov = t > P.recLag ? coHist[t - 1 - P.recLag] * P.rec : 0;

    // ---- Revolving balance (Milestone 3c: segmented payment behaviour) -------------------
    // Payment behaviour used to be two scalars (revolveRate/payRate) on a POOLED balance.
    // Real card payment behaviour is strongly bimodal, and a portfolio-level max() for the
    // minimum payment is not the sum of per-account max() (Jensen) — a pooled floor is
    // wrong, not just imprecise. Three PERFORMING states (full/partial/minimum) now migrate
    // monthly on a row-stochastic 3x3 matrix and are repaid at per-segment rates. Delinquency
    // is NOT a fourth state — it stays the dq[] six-bucket cascade's job; accounts leave the
    // performing matrix into dq[0] via the existing inflowAcct path and re-enter on cure.
    //
    // segAcctIn/segBalIn/segAcctTot/w were hoisted above (see comment there); this block picks
    // up from the per-segment arithmetic. stmtResidual is the residual not going to
    // delinquency — computed once, reused here and for transactorAmt below (Milestone 3c
    // also publishes it as its own output array). Previously also excluded the EMI leg
    // (`- planned`); EMI is deleted (Milestone 5b package a), so the whole non-delinquent
    // statement now flows through the revolving segments.
    const stmtResidual = stmt - dqInStmt;
    const segInt = [0, 0, 0], segCarr = [0, 0, 0], segOut = [0, 0, 0], segRepaid = [0, 0, 0], segPre = [0, 0, 0], segDq = [0, 0, 0];
    for (let s = 0; s < 3; s++) {
      segInt[s] = segBalIn[s] * P.apr;
      segCarr[s] = stmtResidual * w[s] * CARRY_BY_SEG[s];
      segOut[s] = segBalIn[s] + segInt[s] + segCarr[s];
      // Minimum payment PER SEGMENT. This is the point of the refactor: a portfolio-level
      // max() is not the sum of per-account max() (Jensen), so the floor is now applied
      // where the per-account count actually lives. Bounded by segOut[s], so a zero-balance
      // segment can never be made to pay.
      const minPayS = Math.min(segOut[s], Math.max(P.minPayRate * segOut[s], segAcctIn[s] * P.minPayFloor));
      segRepaid[s] = Math.min(segOut[s], Math.max(minPayS, P.payRateBySeg[s] * segOut[s]));
      segPre[s] = segOut[s] - segRepaid[s];
    }
    // segDq[s] draws against segDqRaw (opening-balance basis, computed above) but is clamped
    // to segPre[s] — the balance that actually SURVIVES this month's repayment — as a guard.
    // At DEFAULTS this never binds (TEST 12 asserts 0 of 108 segment-months): segDqRaw[s] is
    // bounded by segBalIn[s]*lossRateT/dqDenom, well under segPre[s] across the
    // cockpit-reachable parameter range. Kept anyway because "cannot bind" is an asserted
    // empirical property of DEFAULTS, not a proof, and the clamp is cheap insurance against it
    // ever doing so under some future parameterisation.
    for (let s = 0; s < 3; s++) {
      segDq[s] = Math.min(segPre[s], Math.max(0, segDqRaw[s]));
      segBal[s] = segPre[s] - segDq[s];
    }
    // ---- Cure re-route (Milestone 5a; EMI leg redefined Milestone 5b package a) ---------
    // cureE (the hzE-hazard share of last month's closing dq[] buckets, computed above
    // alongside cureF/co, BEFORE this month's dqIn even enters dq[]) leaves the dq[]
    // cascade exactly once — via the (1-hzCt-hzEt) aging factor applied to every bucket
    // when nd[] was built earlier in this loop, identically regardless of this flag. What
    // changes is where it lands. At cureToRevBal: false it was historically fed into EMI
    // (pre-5b); EMI is now deleted, so it instead becomes cureEChargeOff above (an
    // immediate charge-off straight into ncl, computed right after cureE) and is NOT added
    // here. At cureToRevBal: true it is added HERE, once, directly into segBal[2] (the
    // `minimum` segment, decision 2) as newly PERFORMING debt — not booked as cash
    // received, not charged off, still owed and still earning interest starting next month
    // via segBalIn's payMigrate carry-forward. It cannot also be in cureEChargeOff (zeroed
    // above under this same flag), so it enters revBal exactly once and never
    // simultaneously flows through the co -> ncl charge-off path (co is drawn only from
    // dq[5]'s non-cure residual — see the co/cureF/cureE block above — so cureE was never
    // part of co in the first place, flag or no flag).
    if (P.cureToRevBal) segBal[2] += cureE;
    const intBilled = segInt[0] + segInt[1] + segInt[2];
    const carried = segCarr[0] + segCarr[1] + segCarr[2];
    const outstanding = segOut[0] + segOut[1] + segOut[2];
    const repaid = segRepaid[0] + segRepaid[1] + segRepaid[2];
    const revDq = segDq[0] + segDq[1] + segDq[2];
    revBal = segBal[0] + segBal[1] + segBal[2];
    const revInt = intBilled;
    const revRepaid = repaid;
    const revCarried = carried;
    // Derived outputs replacing the retired revolveRate/payRate scalars.
    const revolveRateEff = stmtResidual !== 0 ? carried / stmtResidual : 0;
    const payRateEff = outstanding > 0 ? repaid / outstanding : 0;

    // revenue
    // revConv (the EMI conversion-fee revenue) is REMOVED (Milestone 5b package a) along
    // with EMI itself — there is no volume left converting to EMI to charge a fee on. This
    // is a genuine revenue loss versus the pre-5b engine; reported, not offset.
    const revIchg = billed * ((1 - P.intlShare) * P.ichgDom + P.intlShare * P.ichgIntl);
    const revTot = revIchg + penColl + revInt;

    // ---- Rewards (Milestone 3d) — earn-rate accrual against spend ------------------------
    // eligibleSpend reuses `billed` DIRECTLY — the exact same spend base revIchg above is
    // computed on — never a recomputed parallel expression. If the two ever diverged the
    // net-interchange economics would be silently meaningless; audit.js pins the two bases
    // equal every month. No redemption liability/breakage/points inventory (see DEFAULTS
    // comment): rwd is booked as both the accrual and the cash outflow in this SAME month.
    const eligibleSpend = billed * P.rwdEligibleShare;
    const rwd = eligibleSpend * P.rwdEarnRate;

    // assets & costs
    // ---- Float / funding (Milestone 3b) --------------------------------------------------
    // floatA previously funded the WHOLE statement (stmt * floatm) for a flat floatm months,
    // overlapping with revBal once 3a added it as its own persistent, compounding funded
    // stock. Now floatA funds ONLY the transactor leg (the residual not going to dq/revolve
    // — EMI no longer exists as a third destination, Milestone 5b package a) — the
    // revolver leg's funding need lives in revBal instead, so it is not double-counted.
    // graceDays (new, Milestone 3b) is the structural basis: transactors are
    // funded across the statement's grace window, graceDays/30 months (30-day-month
    // convention, consistent with this engine's monthly granularity). floatm is NOT dropped —
    // it is kept as a buffer multiplier on top of the grace window (settlement slack, early/
    // late payers), reconciling its role rather than silently retiring an existing DEFAULTS
    // key that Excel builder rows still reference.
    // transactorAmt (Milestone 3c) is the non-carrying share of stmtResidual — structurally
    // the full-payer share, since CARRY_BY_SEG[0] = 0.
    const transactorAmt = stmtResidual * (w[0] * (1 - CARRY_BY_SEG[0]) + w[1] * (1 - CARRY_BY_SEG[1]) + w[2] * (1 - CARRY_BY_SEG[2]));
    // floatA can go negative under an extreme lossMult (dqInStmt + planned exceeding stmt) —
    // unreachable from the cockpit UI and realistic demand paths.
    const floatA = transactorAmt * (P.graceDays / 30) * P.floatm;
    const dqTot = dq.reduce((a, b) => a + b, 0);
    const assets = floatA + dqTot + revBal;
    const cof = assets * P.buf * P.cof / 12;
    // ncl: emiDef (EMI-book defaults) is GONE (Milestone 5b package a); cureEChargeOff (the
    // cureToRevBal:false redefinition, see the DEFAULTS comment) replaces it as the only
    // term besides co - recov, and is 0 under the live default (cureToRevBal:true).
    const ncl = co - recov + cureEChargeOff;
    const fraud = (billed - billedOm) * P.fraudOwn + billedOm * P.fraudOm;
    const cac = own[t - 1] * P.cacOwn + om[t - 1] * cacOm;
    const bureauC = own[t - 1] * bureauPerOwn * P.bureau + om[t - 1] * bureauPerOm * P.bureau;
    const kycC = tot[t - 1] * P.kyc;
    const svcC = actives * P.svc, txnC = actives * P.txnPer * P.txnCost;
    const collC = dqTot * P.collRate, payC = activesOm * P.instapay;
    const fixC = P.fixStart + (P.fixEnd - P.fixStart) * Math.min((t - 1) / P.fixRamp, 1);
    const schemeC = billed * P.schemeBps + actives * P.txnPer * P.schemeTxnFee;
    const opex = cac + bureauC + kycC + svcC + txnC + collC + payC + fixC + schemeC;
    const grt = revTot * P.grt;
    // rwd (Milestone 3d) is a cost line, symmetric with fraud — same-month cash and
    // statutory recognition (decision 2), so it is subtracted identically in both pretax
    // and ptS below with no separate ecl/prov treatment.
    // annFeeRev (Milestone 7) is a revenue line, added the SAME way rwd is subtracted —
    // same-month cash recognition in both pretax and ptS, no ECL/provisioning wrinkle (it is
    // billed and collected in the same month it is charged, with no delinquency modelled on
    // the fee itself). It is deliberately kept OUT of revTot (and therefore out of the grt
    // gross-receipts-tax base) — mirroring how rwd sits outside revTot rather than being
    // netted into it — a simplification, not a claim that annual fees are legally GRT-exempt
    // in reality; flagged as a judgment call in the Milestone 7 handoff.
    const pretax = revTot - grt - cof - ncl - fraud - opex - rwd + annFeeRev;
    const ni = pretax - Math.max(pretax, 0) * P.cit;
    // eclRev (Milestone 3b, PLACEHOLDER coverage rate): revBal at this point is the
    // PERFORMING balance — the delinquent share already exited into dq[] above (see revDq)
    // and is covered by eclDQ instead, so this is not double-provisioning the same peso.
    // The emiOut * P.eclEmi term is GONE (Milestone 5b package a) — no emiOut asset remains.
    const ecl = dq.reduce((a, b, k) => a + b * P.eclDQ[k], 0) + floatA * P.eclFloat + revBal * P.eclRev;
    const prov = ncl + ecl - eclPrev; eclPrev = ecl;
    const ptS = revTot - grt - cof - prov - fraud - opex - rwd + annFeeRev;
    const niStat = ptS - Math.max(ptS, 0) * P.cit;

    const i = t - 1;

    // ---- account-level net-active state machine ----
    // delinquency inflow rate per transacting account = share of statement volume going delinquent.
    // Deliberately uses dqInStmt, not the combined dqIn (Milestone 3b): this rate scales
    // TRANSACTING accounts (transactingPre, this month's billed population) into blocked
    // accounts, so the numerator must stay statement-sourced too — the balance-sourced share
    // has no independent account-level basis here and is left to the money-side cascade only
    // (see segAcctIn below for the account-side treatment of the revolving book). Not
    // in the Milestone 3b brief's scope; flagged in the report as a judgment call.
    const pdqAcct = stmt > 0 ? dqInStmt / stmt : 0;
    const transactingPre = goodAcct * actShare;              // transacting good-standing accounts (billing)
    const inflowAcct = transactingPre * pdqAcct;             // accounts that miss payment this month -> blocked
    const blkPrev = blkAcct.reduce((a, b) => a + b, 0);
    const curesAcct = blkPrev * hzCt;                        // blocked -> good standing (cured)
    // cureEAcct (renamed from emiResAcct — Milestone 5b package a; EMI is gone, this is no
    // longer "resolved via EMI"): the hzE-hazard blocked accounts, the SAME population whose
    // money leg is cureE/cureEChargeOff above. Under cureToRevBal:true it still returns to
    // good standing (added into goodAcct below, routed into segAcct[2] further down — money/
    // account symmetry with segBal[2] += cureE). Under cureToRevBal:false it now exits via
    // charge-off instead (coAcct below), mirroring cureEChargeOff on the money side, and is
    // NOT added to goodAcct.
    const cureEAcct = blkPrev * hzEt;
    const coAcctDq = blkAcct[5] * (1 - hzCt - hzEt);          // final bucket residual -> charge-off (exit)
    const coAcct = coAcctDq + (P.cureToRevBal ? 0 : cureEAcct);   // + cureEAcct charge-off under the false redefinition
    for (let k = 5; k >= 1; k--) blkAcct[k] = blkAcct[k - 1] * (1 - hzCt - hzEt);
    blkAcct[0] = inflowAcct;
    const churnOutAcct = t > P.churnStart ? goodAcct * churn : 0;   // churn on good-standing only, not blocked
    goodAcct = Math.max(0, goodAcct + tot[i] - churnOutAcct - inflowAcct + curesAcct + (P.cureToRevBal ? cureEAcct : 0));
    churnedCum += churnOutAcct; chargedOffCum += coAcct;
    const blocked = blkAcct.reduce((a, b) => a + b, 0);
    const netActive = goodAcct * actShare;                   // net active = transacting good-standing users

    // segAcct is a partition of goodAcct (Milestone 3c). Every flow the aggregate state
    // machine applies is applied here too: new originations enter at effMix (Milestone 8;
    // == paySegMix0 at DEFAULTS, since paySegMix0End defaults to a copy of paySegMix0), and
    // churn / delinquency inflow / cures are allocated proportionally to the opening performing
    // mix (segment-specific credit risk is Milestone 3d). Because effMix sums to 1 for every
    // month (any convex combination of two vectors that each sum to 1 also sums to 1 — no
    // renormalization needed) and every other flow is proportional, sum(segAcct) == goodAcct
    // holds structurally — audit.js pins it rather than the engine renormalizing, so a genuine
    // divergence fails LOUDLY instead of being silently rescaled. The one way it can diverge is
    // goodAcct's Math.max(0, ...) clamp binding; that is a real event worth failing on, not
    // something to paper over. Do NOT renormalize segAcct to goodAcct, and do NOT add a
    // per-segment Math.max(0, ...) clamp — it would silently break the partition.
    // ---- Cure re-route, account side (Milestone 5a; redefined Milestone 5b package a) ----
    // curesAcct (hzC-hazard blocked accounts, unaffected by this flag — cureF's treatment
    // is unchanged) is still allocated proportionally to the opening performing mix, same
    // as every milestone before 5a. cureEAcct (hzE-hazard blocked accounts — the SAME
    // population whose money, cureE, now returns to revBal) is routed specifically into
    // segAcct[2] (`minimum`) when cureToRevBal is true, in step with segBal[2] += cureE
    // above (decision 3, money/account symmetry) — rather than pro-rata across all three
    // segments. Under cureToRevBal:false (Milestone 5b redefinition), cureEAcct does NOT
    // return to good standing at all (it charged off above, into coAcct) — so it is NOT
    // allocated into segAcct here either, keeping sum(segAcct) == goodAcct structurally true
    // in both branches (audit.js TEST 12's structural guard): the true branch adds cureEAcct
    // to both goodAcct and segAcct[2]; the false branch adds it to neither.
    for (let s = 0; s < 3; s++) {
      const segShare = segAcctTot > 0 ? segAcctIn[s] / segAcctTot : effMix[s];
      const curesAllocated = P.cureToRevBal
        ? curesAcct * segShare + (s === 2 ? cureEAcct : 0)
        : curesAcct * segShare;
      segAcct[s] = segAcctIn[s] + tot[i] * effMix[s]
                 - churnOutAcct * segShare - inflowAcct * segShare
                 + curesAllocated;
    }

    out.grossAdd[i] = tot[i];
    out.cumGross[i] = (i ? out.cumGross[i - 1] : 0) + tot[i];
    out.netActive[i] = netActive;
    out.blockedAcct[i] = blocked;
    out.goodAcct[i] = goodAcct;
    out.churnedCumAcct[i] = churnedCum;
    out.chargedOffCumAcct[i] = chargedOffCum;
    out.netAdd[i] = netActive - (i ? out.netActive[i - 1] : 0);

    Object.assign(out, {});
    out.billed[i] = billed; out.billedOm[i] = billedOm; out.actives[i] = actives; out.activesOm[i] = activesOm;
    out.stmt[i] = stmt; out.lossP[i] = lossP; out.dqIn[i] = dqIn; out.dqTot[i] = dqTot;
    out.co[i] = co; out.recov[i] = recov; out.cureF[i] = cureF; out.cureE[i] = cureE;
    out.penPool[i] = penPool; out.penColl[i] = penColl;
    out.floatA[i] = floatA; out.assets[i] = assets;
    out.revIchg[i] = revIchg; out.revInt[i] = revInt; out.revTot[i] = revTot;
    out.revBal[i] = revBal; out.revRepaid[i] = revRepaid; out.revCarried[i] = revCarried; out.revDq[i] = revDq;
    out.segAcctFull[i] = segAcct[0]; out.segAcctPart[i] = segAcct[1]; out.segAcctMin[i] = segAcct[2];
    out.segBalFull[i] = segBal[0]; out.segBalPart[i] = segBal[1]; out.segBalMin[i] = segBal[2];
    out.revolveRateEff[i] = revolveRateEff; out.payRateEff[i] = payRateEff; out.stmtResidual[i] = stmtResidual;
    out.grt[i] = grt; out.cof[i] = cof; out.ncl[i] = ncl; out.fraud[i] = fraud; out.rwd[i] = rwd; out.annFeeRev[i] = annFeeRev;
    out.cac[i] = cac; out.bureauC[i] = bureauC; out.kycC[i] = kycC; out.svcC[i] = svcC; out.txnC[i] = txnC;
    out.collC[i] = collC; out.payC[i] = payC; out.fixC[i] = fixC; out.schemeC[i] = schemeC; out.opex[i] = opex;
    out.pretax[i] = pretax; out.ni[i] = ni; out.cum[i] = (i ? out.cum[i - 1] : 0) + ni;
    out.cumOp[i] = (i ? out.cumOp[i - 1] : 0) + pretax;
    out.ecl[i] = ecl; out.prov[i] = prov; out.niStat[i] = niStat; out.cumStat[i] = (i ? out.cumStat[i - 1] : 0) + niStat;
    out.unitLoss[i] = billed > 0 ? lossP / billed : 0;
    // cross-sell-ready: accounts aged >=6, weighted by full-pay share of statements.
    // Uses dqInStmt (Milestone 3b), not the combined dqIn — this is "share of THIS
    // statement", same reason as `carried` above. Definition otherwise unchanged (Milestone
    // 6 scope); see CLAUDE.md Milestone 3b state for the recorded broadening decision.
    // Previously also subtracted `planned` (the EMI leg); EMI is deleted (Milestone 5b
    // package a), so this reduces to stmtResidual / stmt exactly.
    fullpayShareByCohort[t - 1] = stmt > 0 ? stmtResidual / stmt : 0;
    let prof = 0;
    for (let v = 1; v <= t - 6; v++) prof += tot[v - 1] * Math.pow(1 - churn, Math.max(0, t - v + 1 - P.churnStart)) * fullpayShareByCohort[v - 1];
    out.profiles[i] = prof;
  }

  const beIdx = arr => { for (let i = 0; i < T; i++) if (arr[i] > 0) return i + 1; return null; };
  // Sustained crossing: the month after which cumulative profit stays positive for the rest of the
  // horizon. Under a timed shock cumulative NI can cross, fall back below zero, then recover — so the
  // first crossing alone is misleading.
  const beSust = arr => { for (let i = T - 1; i >= 0; i--) { if (arr[i] <= 0) return (i + 2 <= T) ? i + 2 : null; } return 1; };
  out.beCash = beIdx(out.cum); out.beStat = beIdx(out.cumStat); out.beOp = beIdx(out.cumOp);
  out.beCashSust = beSust(out.cum); out.beStatSust = beSust(out.cumStat); out.beOpSust = beSust(out.cumOp);
  if (TS) { out.shkCredit = TS.wCredit; out.shkDemandMult = TS.demandMult; out.shkOrigMult = TS.origMult; out.shkCureMult = TS.cureMult; }
  out.peakDD = Math.min(...out.cum); out.peakDDStat = Math.min(...out.cumStat);
  out.cacOm = cacOm; out.appsOwn = appsOwn; out.appsOm = appsOm;
  out.poolOwn = poolOwn; out.poolOm = poolOm; out.bureauPerOwn = bureauPerOwn; out.bureauPerOm = bureauPerOm;
  return out;
}

// Monte Carlo
function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function gauss(rng) { let u = 0, v = 0; while (u === 0) u = rng(); while (v === 0) v = rng(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }
function monteCarlo(P, n, seed) {
  const rng = mulberry32(seed || 42), runs = [];
  for (let s = 0; s < n; s++) {
    const demandPath = []; let x = 0;
    for (let t = 0; t < 36; t++) { x = 0.6 * x + gauss(rng) * 0.05; demandPath.push(Math.min(1.3, Math.max(0.7, 1 + x))); }
    const shocks = { lossMult: Math.exp(gauss(rng) * 0.25), demandPath, dqShift: gauss(rng) * 0.06, churnMult: Math.exp(gauss(rng) * 0.15) };
    runs.push(simulate(P, shocks));
  }
  return runs;
}

if (typeof module !== "undefined") module.exports = { simulate, monteCarlo, DEFAULTS, CURVES };
