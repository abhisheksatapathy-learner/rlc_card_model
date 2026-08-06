// RLC portfolio model — JS port of engine_v4 (portfolio-level, matches Excel Model tab logic)
const CURVES = {"act": [0.8, 0.68, 0.62, 0.6, 0.58, 0.56, 0.5533, 0.5467, 0.54, 0.5333, 0.5267, 0.52, 0.5167, 0.5133, 0.51, 0.5067, 0.5033, 0.5, 0.4967, 0.4933, 0.49, 0.4867, 0.4833, 0.48, 0.4783, 0.4767, 0.475, 0.4733, 0.4717, 0.47, 0.4683, 0.4667, 0.465, 0.4633, 0.4617, 0.46], "bil": [0.45, 0.5, 0.55, 0.5667, 0.5833, 0.6, 0.6033, 0.6067, 0.61, 0.6133, 0.6167, 0.62, 0.62, 0.62, 0.62, 0.62, 0.62, 0.62, 0.62, 0.62, 0.62, 0.62, 0.62, 0.62, 0.62, 0.62, 0.62, 0.62, 0.62, 0.62, 0.62, 0.62, 0.62, 0.62, 0.62, 0.62], "mat": [0.55, 0.75, 0.95, 1.05, 1.125, 1.2, 1.183, 1.167, 1.15, 1.1, 1.05, 1.0, 0.992, 0.983, 0.975, 0.967, 0.958, 0.95, 0.945, 0.94, 0.935, 0.93, 0.925, 0.92, 0.918, 0.917, 0.915, 0.913, 0.912, 0.91, 0.908, 0.907, 0.905, 0.903, 0.902, 0.9], "cal": [0.85, 0.86, 0.87, 0.88, 0.89, 0.9, 0.917, 0.933, 0.95, 0.967, 0.983, 1.0, 1.008, 1.017, 1.025, 1.033, 1.042, 1.05, 1.058, 1.067, 1.075, 1.083, 1.092, 1.1, 1.103, 1.107, 1.11, 1.113, 1.117, 1.12, 1.125, 1.13, 1.135, 1.14, 1.145, 1.15], "sea": [0.88, 0.92, 0.97, 0.98, 1.02, 1.06, 0.98, 1.0, 1.02, 1.04, 1.1, 1.28]};

const DEFAULTS = {
  // Card interchange (Milestone 2 — replaces the RLC's 8% processing fee at unchanged
  // product size). PLACEHOLDER values pending real scheme/network calibration.
  ichgDom: 0.0175, ichgIntl: 0.0120, intlShare: 0.06, schemeBps: 0.0013, schemeTxnFee: 1.50,
  floatm: 1.2, dst: 0.0075,
  emiRate: 0.03, convFee: 0.05, t3: 0.45, plannedEmi: 0.10, dPl: 0.04, dCu: 0.12,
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
  eclDQ: [0.25, 0.45, 0.60, 0.75, 0.85, 0.92], eclEmi: 0.06, eclFloat: 0.01,
  lossMult: 1.0,
  // cross-sell (feeder economics)
  premConv: 0.12, premLTV: 38000, premCACavoided: 3500, premDiscount: 0.15,
  // Revolving balance & interest income (Milestone 3a). apr sits AT the BSP Circular 1165
  // (19 Jan 2023) ceiling of 3%/month (36%/year) on unpaid outstanding credit card balance;
  // aprCap is that ceiling as an explicit parameter (BSP reviews it every 6 months) so it is
  // never a buried constant. Do not raise apr above aprCap without a regulatory check.
  apr: 0.03, aprCap: 0.03,
  // revolveRate is PLACEHOLDER — share of the non-delinquent, non-EMI statement carried
  // rather than paid in full. This is the model's headline sensitivity — the card
  // equivalent of the RLC's willingness-to-pay question — a placeholder pending pilot data.
  revolveRate: 0.42,
  // payRate is PLACEHOLDER — average monthly behavioural repayment rate on outstanding
  // revolving balance (exceeds the regulatory minimum).
  payRate: 0.28,
  minPayRate: 0.05, minPayFloor: 500,
};

function emiSched(rate, tenor) {
  const pay = rate / (1 - Math.pow(1 + rate, -tenor));
  let bal = 1; const ints = [], prins = [];
  for (let k = 0; k < 6; k++) {
    if (k < tenor) { const i = bal * rate, p = pay - i; ints.push(i); prins.push(p); bal -= p; }
    else { ints.push(0); prins.push(0); }
  }
  return { ints, prins };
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
  const s3 = emiSched(P.emiRate, 3), s6 = emiSched(P.emiRate, 6);
  const bInt = [], bPrin = [];
  for (let k = 0; k < 6; k++) { bInt.push(P.t3 * s3.ints[k] + (1 - P.t3) * s6.ints[k]); bPrin.push(P.t3 * s3.prins[k] + (1 - P.t3) * s6.prins[k]); }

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

  const M = k => new Array(T).fill(0);
  const out = { billed: M(), billedOm: M(), actives: M(), activesOm: M(), stmt: M(), lossP: M(), dqIn: M(),
    dqTot: M(), co: M(), recov: M(), cureF: M(), cureE: M(), penPool: M(), penColl: M(),
    emiOrig: M(), emiInt: M(), emiPrin: M(), emiDef: M(), emiOut: M(), floatA: M(), assets: M(),
    revConv: M(), revIchg: M(), revInt: M(), revTot: M(), revBal: M(), revRepaid: M(), revCarried: M(),
    grt: M(), cof: M(), ncl: M(), fraud: M(),
    cac: M(), bureauC: M(), kycC: M(), svcC: M(), txnC: M(), collC: M(), payC: M(), fixC: M(), schemeC: M(), opex: M(),
    pretax: M(), ni: M(), cum: M(), ecl: M(), prov: M(), niStat: M(), cumStat: M(),
    newAcc: tot.slice(), ownOrig: own, omOrig: om, profiles: M(), unitLoss: M(), cumOp: M(),
    grossAdd: M(), netActive: M(), blockedAcct: M(), goodAcct: M(), cumGross: M(), netAdd: M(),
    churnedCumAcct: M(), chargedOffCumAcct: M() };

  // account-level state machine (counts): good-standing <-> blocked, exits = churn + charge-off
  let goodAcct = 0; const blkAcct = [0, 0, 0, 0, 0, 0];
  let churnedCum = 0, chargedOffCum = 0;

  let dq = [0, 0, 0, 0, 0, 0], penPool = 0, emiOut = 0, eclPrev = 0, revBal = 0;
  const emiOrigNetHist = [], emiOrigHist = [], dBlendHist = [], coHist = [];
  const fullpayShareByCohort = new Array(T).fill(0);

  for (let t = 1; t <= T; t++) {
    const demandT = (sh.demandPath ? sh.demandPath[t - 1] : 1) * P.demand * (TS ? TS.demandMult[t - 1] : 1);
    let billed = 0, billedOm = 0, actives = 0, activesOm = 0, lossP0 = 0, openSurv = 0;
    for (let v = 1; v <= t; v++) {
      const age = t - v + 1;
      const surv = Math.pow(1 - churn, Math.max(0, age - P.churnStart));
      const act = tot[v - 1] * surv * CURVES.act[age - 1];
      const b = act * CURVES.bil[age - 1] * ladder[age - 1] * CURVES.sea[(t - 1) % 12] * demandT;
      const ulC0 = (ownShare[v - 1] * P.ulOwn + (1 - ownShare[v - 1]) * P.ulOpen) * CURVES.mat[age - 1] * CURVES.cal[t - 1];
      billed += b; actives += act; lossP0 += b * ulC0; openSurv += tot[v - 1] * surv;
      billedOm += b * (1 - ownShare[v - 1]); activesOm += act * (1 - ownShare[v - 1]);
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
    const actShare = openSurv > 0 ? actives / openSurv : 0;   // account-weighted transacting share
    const stmt = billed;
    let dqIn = lossP / ((1 - P.phiC - P.phiE) + P.phiE * P.dCu);
    dqIn = Math.max(0, dqIn * (1 + (sh.dqShift || 0)));

    // Cure hazards, time-varying under the timed shock. Suppressing cures IS the mechanism by which
    // blocked customers exit permanently: fewer recover, the rest age through to charge-off.
    // Applied identically to the money buckets and the account buckets so the two stay in sync.
    const hzCt = P.hzC * (TS ? TS.cureMult[t - 1] : 1);
    const hzEt = P.hzE * (TS ? TS.cureMult[t - 1] : 1);

    // delinquency aging
    const dqPrevTot = dq.reduce((a, b) => a + b, 0);
    const co = dq[5] * (1 - hzCt - hzEt);
    const cureF = dqPrevTot * hzCt, cureE = dqPrevTot * hzEt;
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

    // EMI
    const planned = (stmt - dqIn) * P.plannedEmi;
    const emiOrig = (planned + cureE) * (1 + P.convFee);
    const dBlend = (planned + cureE) > 0 ? (P.dPl * planned + P.dCu * cureE) / (planned + cureE) : P.dPl;
    emiOrigHist.push(emiOrig); dBlendHist.push(dBlend); emiOrigNetHist.push(emiOrig * (1 - dBlend));
    let emiInt = 0, emiPrin = 0;
    for (let k = 1; k <= 6; k++) if (t - k >= 1) { emiInt += emiOrigNetHist[t - 1 - k] * bInt[k - 1]; emiPrin += emiOrigNetHist[t - 1 - k] * bPrin[k - 1]; }
    let emiDef = 0;
    if (t - 2 >= 1) emiDef += P.t3 * emiOrigHist[t - 3] * dBlendHist[t - 3];
    if (t - 3 >= 1) emiDef += (1 - P.t3) * emiOrigHist[t - 4] * dBlendHist[t - 4];
    emiOut = Math.max(0, emiOut + emiOrig - emiPrin - emiDef);

    // ---- Revolving balance (Milestone 3a) ----------------------------------------------
    // The statement already splits three ways in this engine: dqIn goes to the delinquency
    // machinery, planned goes to the EMI sub-book, and the residual (stmt - dqIn - planned)
    // was previously assumed paid in full. The revolve split applies ONLY to that residual,
    // so no peso is counted twice: (1 - revolveRate) of the residual is the transactor share,
    // paid in full, generating no interest. Interest capitalizes (joins the balance) and is
    // itself subject to the payment split — this is how PH card billing works. Minimum
    // payment is respected: repaid >= minPay, where minPay is
    // max(minPayRate * outstanding, per-account floor) bounded by outstanding. minPayFloor is
    // a per-account peso amount in a portfolio-level model, so it is scaled by
    // actives * revolveRate (the revolving account count), not by all actives. coFromRev is
    // an INTERIM proxy: the revolving book is written down at the portfolio's current
    // statement charge-off intensity (co / stmt). It is a balance-side write-off only — it
    // books NO new P&L cost, because the existing co/ncl machinery already books that loss;
    // it will be replaced in Milestone 3b when dqIn is re-founded on balance. Interest is not
    // accrued on charged-off balances because coFromRev removes balance at the close of
    // month t, before month t+1 accrues. The floatA/revBal funding overlap and revolver ECL
    // are deliberately deferred to Milestone 3b — revBal enters assets (and cof) but not ecl.
    const opening = revBal;
    const intBilled = opening * P.apr;
    const carried = (stmt - dqIn - planned) * P.revolveRate;
    const outstanding = opening + intBilled + carried;
    const revolverAccts = actives * P.revolveRate;
    const minPay = Math.min(outstanding, Math.max(P.minPayRate * outstanding, revolverAccts * P.minPayFloor));
    const repaid = Math.min(outstanding, Math.max(minPay, P.payRate * outstanding));
    const revBalPre = outstanding - repaid;
    const coRate = stmt > 0 ? Math.min(1, Math.max(0, co / stmt)) : 0;
    const coFromRev = revBalPre * coRate;
    revBal = revBalPre - coFromRev;
    const revInt = intBilled;
    const revRepaid = repaid;
    const revCarried = carried;

    // revenue
    const revConv = (planned + cureE) * P.convFee;
    const revIchg = billed * ((1 - P.intlShare) * P.ichgDom + P.intlShare * P.ichgIntl);
    const revTot = revConv + revIchg + emiInt + penColl + revInt;

    // assets & costs
    const floatA = stmt * P.floatm;
    const dqTot = dq.reduce((a, b) => a + b, 0);
    const assets = floatA + dqTot + emiOut + revBal;
    const cof = assets * P.buf * P.cof / 12;
    const ncl = co - recov + emiDef;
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
    const pretax = revTot - grt - cof - ncl - fraud - opex;
    const ni = pretax - Math.max(pretax, 0) * P.cit;
    const ecl = dq.reduce((a, b, k) => a + b * P.eclDQ[k], 0) + emiOut * P.eclEmi + floatA * P.eclFloat;
    const prov = ncl + ecl - eclPrev; eclPrev = ecl;
    const ptS = revTot - grt - cof - prov - fraud - opex;
    const niStat = ptS - Math.max(ptS, 0) * P.cit;

    const i = t - 1;

    // ---- account-level net-active state machine ----
    // delinquency inflow rate per transacting account = share of statement volume going delinquent
    const pdqAcct = stmt > 0 ? dqIn / stmt : 0;
    const transactingPre = goodAcct * actShare;              // transacting good-standing accounts (billing)
    const inflowAcct = transactingPre * pdqAcct;             // accounts that miss payment this month -> blocked
    const blkPrev = blkAcct.reduce((a, b) => a + b, 0);
    const curesAcct = blkPrev * hzCt;                        // blocked -> good standing (cured)
    const emiResAcct = blkPrev * hzEt;                       // blocked -> good standing (resolved via EMI)
    const coAcct = blkAcct[5] * (1 - hzCt - hzEt);           // final bucket residual -> charge-off (exit)
    for (let k = 5; k >= 1; k--) blkAcct[k] = blkAcct[k - 1] * (1 - hzCt - hzEt);
    blkAcct[0] = inflowAcct;
    const churnOutAcct = t > P.churnStart ? goodAcct * churn : 0;   // churn on good-standing only, not blocked
    goodAcct = Math.max(0, goodAcct + tot[i] - churnOutAcct - inflowAcct + curesAcct + emiResAcct);
    churnedCum += churnOutAcct; chargedOffCum += coAcct;
    const blocked = blkAcct.reduce((a, b) => a + b, 0);
    const netActive = goodAcct * actShare;                   // net active = transacting good-standing users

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
    out.emiOrig[i] = emiOrig; out.emiInt[i] = emiInt; out.emiPrin[i] = emiPrin; out.emiDef[i] = emiDef; out.emiOut[i] = emiOut;
    out.floatA[i] = floatA; out.assets[i] = assets;
    out.revConv[i] = revConv; out.revIchg[i] = revIchg; out.revInt[i] = revInt; out.revTot[i] = revTot;
    out.revBal[i] = revBal; out.revRepaid[i] = revRepaid; out.revCarried[i] = revCarried;
    out.grt[i] = grt; out.cof[i] = cof; out.ncl[i] = ncl; out.fraud[i] = fraud;
    out.cac[i] = cac; out.bureauC[i] = bureauC; out.kycC[i] = kycC; out.svcC[i] = svcC; out.txnC[i] = txnC;
    out.collC[i] = collC; out.payC[i] = payC; out.fixC[i] = fixC; out.schemeC[i] = schemeC; out.opex[i] = opex;
    out.pretax[i] = pretax; out.ni[i] = ni; out.cum[i] = (i ? out.cum[i - 1] : 0) + ni;
    out.cumOp[i] = (i ? out.cumOp[i - 1] : 0) + pretax;
    out.ecl[i] = ecl; out.prov[i] = prov; out.niStat[i] = niStat; out.cumStat[i] = (i ? out.cumStat[i - 1] : 0) + niStat;
    out.unitLoss[i] = billed > 0 ? lossP / billed : 0;
    // cross-sell-ready: accounts aged >=6, weighted by full-pay share of statements
    fullpayShareByCohort[t - 1] = stmt > 0 ? (stmt - dqIn - planned) / stmt : 0;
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
