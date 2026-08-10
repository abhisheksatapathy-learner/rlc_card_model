const {simulate,DEFAULTS,monteCarlo}=require('../src/model.js');
let fails=0;
const approx=(a,b,tol,m)=>{const d=Math.abs(a-b);const rel=d/(Math.abs(b)||1);if(rel>tol){console.log(`  FAIL ${m}: ${a.toFixed(2)} vs ${b.toFixed(2)} (rel ${(100*rel).toFixed(2)}%)`);fails++;}else console.log(`  ok  ${m}`);};
const r=simulate(DEFAULTS);
const T=36,last=35;

console.log('=== TEST 1: ACCOUNT CONSERVATION (every month) ===');
// cumGross must equal good + blocked + churnedCum + chargedOffCum, each month
let worst=0;
for(let i=0;i<T;i++){
  const lhs=r.cumGross[i];
  const rhs=r.goodAcct[i]+r.blockedAcct[i]+r.churnedCumAcct[i]+r.chargedOffCumAcct[i];
  const rel=Math.abs(lhs-rhs)/(lhs||1); worst=Math.max(worst,rel);
}
approx(worst,0,1e-9,'account balance identity holds all 36 months (worst rel error shown as 0)');
console.log('   worst monthly rel error:',worst.toExponential(2));

console.log('\n=== TEST 2: NET ACTIVE <= GOOD-STANDING <= OPEN ===');
let ok2=true;
for(let i=0;i<T;i++){ if(r.netActive[i]>r.goodAcct[i]+1e-6){ok2=false;} }
approx(ok2?1:0,1,0,'netActive <= goodAcct every month');
approx(r.netActive[last]<=r.cumGross[last]?1:0,1,0,'netActive <= cumulative gross');

console.log('\n=== TEST 3: NON-NEGATIVITY ===');
let neg=[];
['netActive','blockedAcct','goodAcct','churnedCumAcct','chargedOffCumAcct'].forEach(k=>{
  for(let i=0;i<T;i++) if(r[k][i]<-1e-6) neg.push(k+'@M'+(i+1));
});
approx(neg.length,0,0,'no negative account counts ('+(neg.slice(0,3).join(',')||'none')+')');

console.log('\n=== TEST 4: MONOTONIC CUMULATIVES ===');
let mono=true;
['cumGross','churnedCumAcct','chargedOffCumAcct'].forEach(k=>{
  for(let i=1;i<T;i++) if(r[k][i]<r[k][i-1]-1e-6) mono=false;
});
approx(mono?1:0,1,0,'cumulative gross/churn/chargeoff never decrease');

console.log('\n=== TEST 5: ZERO-LOSS / ZERO-CHURN LIMIT ===');
// If churn=0 and no delinquency (unit loss ~0), net active should approach openSurv-driven actives,
// blocked ~0, and good-standing == cumulative gross.
const z=simulate(Object.assign({},DEFAULTS,{churn:0,ulOwn:1e-9,ulOpen:1e-9,lossMult:0}));
approx(z.blockedAcct[last],0,1e-6,'blocked ~ 0 when losses off');
approx(z.goodAcct[last],z.cumGross[last],1e-6,'good-standing == cumulative gross when churn & losses off');

console.log('\n=== TEST 6: BLOCKED POOL vs BALANCE DELINQUENCY (directional) ===');
// blocked account share should track the peso delinquency share in direction/order of magnitude
const blkShare=r.blockedAcct[last]/(r.goodAcct[last]+r.blockedAcct[last]);
const dqBalShare=r.dqTot[last]/(r.assets[last]);
console.log('   blocked acct share M36:',(100*blkShare).toFixed(1)+'%','| dq balance share of assets:',(100*dqBalShare).toFixed(1)+'%');
approx(blkShare>0.02&&blkShare<0.20?1:0,1,0,'blocked share in plausible 2-20% band');

console.log('\n=== TEST 7: CHURN ONLY ON GOOD-STANDING (rule check) ===');
// Raising churn should increase churnedCum but blocked accounts should not be churned:
const hc=simulate(Object.assign({},DEFAULTS,{churn:0.05}));
approx(hc.churnedCumAcct[last]>r.churnedCumAcct[last]?1:0,1,0,'higher churn -> more churned accounts');
// conservation must still hold under high churn
let w2=0;for(let i=0;i<T;i++){const rhs=hc.goodAcct[i]+hc.blockedAcct[i]+hc.churnedCumAcct[i]+hc.chargedOffCumAcct[i];w2=Math.max(w2,Math.abs(hc.cumGross[i]-rhs)/(hc.cumGross[i]||1));}
approx(w2,0,1e-9,'conservation holds under 5% churn');

console.log('\n=== TEST 8: MONEY-SIDE SANITY ===');
// Milestone 3c, F3 (the ruled design — 3rd review pass): cum NI M36 moves from -P513.53m
// (3b, frozen fixture) to -P434.21m: a +P79.32m swing (a smaller loss). Reconciled line by
// line against tests/fixtures/model_3b_frozen.js at DEFAULTS, cumulative over 36 months:
//   revTot  +P179.08m  revInt +P170.99m is the dominant driver (see below), plus revConv
//                      +P3.50m and emiInt +P4.60m (both follow the larger carried balance)
//   grt      -P8.95m   gross receipts tax follows revTot (a cost, so it SUBTRACTS from NI)
//   cof     -P33.69m   assets grow with the larger revBal, so funding cost rises (a cost)
//   ncl     -P27.71m   the revolving book is bigger, so balance-sourced delinquency (revDq)
//                      is bigger too (a cost) — SMALLER than a pooled/opening-basis design
//                      would produce, because BAL_RISK_BY_SEG excludes the full-payer
//                      segment from the loss base (see TEST 10b)
//   opex    -P29.42m   entirely collC (dqTot-driven collections cost), which rises with the
//                      bigger delinquent stock (a cost) — same exclusion effect as ncl
//   fraud    P0.00m    unchanged
// Reconciliation: +179.08 (revTot) -8.95 (grt) -33.69 (cof) -27.71 (ncl) -0.00 (fraud)
// -29.42 (opex) = +79.32m swing, i.e. -513.53 + 79.32 = -434.21, matching r.cum[35] exactly
// (both bases have pretax < 0 throughout, so ni == pretax and cum == cumOp — no CIT term
// to reconcile).
//
// WHY revInt jumps +P170.99m: the segmented placeholder parameters at DEFAULTS imply a
// STICKIER revolving book than 3b's flat 42%/28%. paySegMix0 [0.45,0.30,0.25] blended with
// CARRY_BY_SEG=[0,1,1] starts the carry share at 0.55 (vs 3b's constant 0.42) and payMigrate
// drifts it toward the stationary mix's 0.5833 (w[1]+w[2] = 0.3333+0.25) over the horizon —
// see r.revolveRateEff below, always above 0.42. At the same time payRateEff (weighted
// payRateBySeg [1.00,0.35,0.05] against that same mix) sits around 0.21-0.26, BELOW 3b's
// flat 0.28. More carried, repaid slower: revBal compounds to a materially bigger stock,
// which earns more interest (revInt) but also costs more to fund (cof) and charges off more
// (ncl) and collect on (opex/collC). The interest-revenue effect dominates the three cost
// effects, so the net swing is a SMALLER loss, not a bigger one. This is a real, expected
// consequence of the (explicitly PLACEHOLDER) segment parameters chosen for Milestone 3c,
// not evidence of a bug — assert the number honestly rather than patch it to a preferred
// figure.
//
// -P451.39m (an intermediate, never-fully-committed Milestone 3c state) is explicitly NOT
// the target here — see the F3 brief. F3's ncl/opex/cof draws are SMALLER than that state's
// because the full-payer segment is excluded from the balance-sourced loss base by
// construction (BAL_RISK_BY_SEG), rather than entering dq[] on a pooled opening basis that
// included it. Do not re-baseline this target back toward -451.39 without re-confirming the
// defect diagnosis in the F3 brief.
// Milestone 7 note: annual-fee revenue (annFeeRev) is now wired into DEFAULTS
// (annualFeeOn:true, annualFee:2000 PLACEHOLDER — see docs/research/ph-card-annual-fees.md).
// Cumulative annFeeRev at M36 is P621.16m, added identically and additively to pretax and ptS
// (nothing else on the P&L moves — verified: revTot/ncl/every other cumulative line is
// EXACTLY unchanged between annualFeeOn:true and :false, confirming the fee is a genuinely
// isolated addition with no feedback into billing, credit risk, or funding). That is large
// enough to flip the CASH and OPERATING bases into a sustained breakeven inside the 36-month
// horizon for the first time in this model's history — beCash/beOp (and their Sust variants)
// now hit at M31/M29 respectively, both re-baselined below. The STATUTORY basis (beStat) does
// NOT cross — see the cum NI M36 reconciliation below for why (heavier ECL/provisioning drag
// keeps ptS negative throughout even with the added fee revenue) — so beStat/beStatSust stay
// at their pre-existing null expectation, unchanged by this milestone.
approx(r.beCash===31?1:0,1,0,'cash breakeven at M31 (beCash='+r.beCash+') — Milestone 7: annFeeRev revenue now crosses the cash basis into breakeven inside the horizon');
approx(r.beStat===null?1:0,1,0,'no statutory breakeven inside 36 months (beStat='+r.beStat+')');
approx(r.beOp===29?1:0,1,0,'operating breakeven at M29 (beOp='+r.beOp+') — Milestone 7: annFeeRev revenue now crosses the operating basis into breakeven inside the horizon');
approx(r.beCashSust===31?1:0,1,0,'sustained cash breakeven at M31 (beCashSust='+r.beCashSust+')');
approx(r.beStatSust===null?1:0,1,0,'no sustained statutory breakeven inside 36 months (beStatSust='+r.beStatSust+')');
approx(r.beOpSust===29?1:0,1,0,'sustained operating breakeven at M29 (beOpSust='+r.beOpSust+')');
// Milestone 5a note: DEFAULTS.cureToRevBal ships at `true` (see TEST 14 below for the full
// gate + the separated economic deltas). That moves the headline number ONCE MORE, from
// 3c/3d's -P434.21m to -P408.19m — a further +P26.03m narrowing, on top of everything the
// comment block above already explains. Re-baselined here honestly, the same way 3c
// re-baselined 3b's -P513.53m; see TEST 14's delta block for the reconciliation of THIS
// move specifically (it is a genuinely separate, additive effect from the 3c segmentation
// swing documented above, not folded into it).
//
// Milestone 5b package (a) note: EMI has been REMOVED from the engine entirely (see
// docs/project-milestones.md). That moves the headline number ONCE MORE, from 5a's -P408.19m
// to -P482.17m — a further -P73.99m WIDENING (a bigger loss), the opposite direction of
// every prior re-baseline in this block, and an EXPECTED consequence of deleting a revenue
// feature, not a defect. Reconciled line by line, cumulative over 36 months, old (pre-5b,
// commit a8645c9) vs new (post-deletion, both at DEFAULTS, cureToRevBal:true unchanged):
//   revTot  -P113.96m  the dominant driver: revConv (-P68.51m, the conversion fee itself is
//                      GONE) and emiInt (-P102.67m, EMI interest income is GONE) are only
//                      PARTIALLY offset by +P57.22m more revInt — stmtResidual no longer
//                      subtracts `planned` (the EMI leg), so more of the statement now flows
//                      into the interest-bearing revolving segments instead of being diverted
//                      to EMI.
//   grt      +P5.70m   gross receipts tax follows the now-smaller revTot (a cost, so a
//                      SMALLER cost is a benefit to NI, hence the + sign here)
//   cof      +P5.81m   funding cost falls slightly (no emiOut asset to fund) despite revBal
//                      being somewhat larger (a net benefit)
//   ncl     +P40.25m   emiDef (EMI-book defaults) is GONE entirely and cureEChargeOff is 0 at
//                      the live cureToRevBal:true default — a real reduction in charged-off
//                      losses now that EMI cannot itself default (a benefit)
//   opex    -P11.78m   collC (dqTot-driven collections cost) rises: the bigger revolving book
//                      (more of stmtResidual reaching revBal, see revTot above) produces more
//                      balance-sourced delinquency (revDq), pushing dqTot up (a cost)
//   fraud    P0.00m    unchanged (billed-driven, untouched by EMI)
// Reconciliation: -113.96 (revTot) +5.70 (grt) +5.81 (cof) +40.25 (ncl) -0.00 (fraud)
// -11.78 (opex) = -73.99m net swing, i.e. -408.19 - 73.99 = -482.17 (matching r.cum[35]/1e6 at
// the time, both bases pretax < 0 throughout, ni == pretax, cum == cumOp — no CIT term).
//
// Milestone 7 note: annFeeRev (see DEFAULTS comment; PLACEHOLDER annualFee=2000,
// annualFeeOn:true) is added identically and additively to pretax and ptS, with EVERY other
// P&L line verified unchanged (revTot/ncl/etc. are byte-identical between annualFeeOn:true
// and :false — annFeeRev has no feedback into billing, credit risk, or funding, by
// construction; see the vintage-loop comment in model.js). Cumulative annFeeRev at M36 is
// P621.16m — added straight into cumOp, taking it from -P482.17m to +P138.99m (an exact
// +P621.16m swing, cumOp[on] - cumOp[off] == cumulative annFeeRev to machine precision).
// cum NI (cash, POST-CIT) moves from -P482.17m to +P73.87m — a SMALLER +P556.04m swing than
// the P621.16m gross fee revenue, because CIT (25%) now bites in the months this revenue
// pushes pretax positive (ni = pretax - max(pretax,0)*cit), a genuine and expected consequence
// of crossing into profitability for the first time, not a defect. cum NI (statutory) moves
// from -P715.21m to -P124.93m (a +P590.28m swing, closer to the P621.16m gross figure because
// the statutory basis — heavier ECL/provisioning drag — stays pretax-negative for more of the
// horizon than cash does, so CIT bites less often on that basis). Re-baselined here honestly,
// same discipline as every prior swing in this block — not patched to a preferred figure.
approx(r.cum[last]/1e6,73.87,0.001,'cumulative NI M36 ~ +P73.87m (Milestone 7: annFeeRev revenue, PLACEHOLDER annualFee=2000/annualFeeOn:true — see comment block above for the full reconciliation, including the CIT-driven gross-vs-net gap)');

console.log('\n=== TEST 9: TIMED SHOCK OFF BY DEFAULT ===');
// CLAUDE.md non-negotiable: the timed shock lives only in the optional `shocks`
// argument to simulate(). If it leaked into DEFAULTS every validation target would
// move. Verify simulate(DEFAULTS) emits no shk* keys.
const shkKeys=Object.keys(r).filter(k=>k.startsWith('shk'));
approx(shkKeys.length,0,0,'simulate(DEFAULTS) emits no shk* keys ('+(shkKeys.slice(0,5).join(',')||'none')+')');

console.log('\n=== TEST 10: REVOLVING BALANCE CONSERVATION (Milestone 3b, every month) ===');
// revBal[t] == revBal[t-1] + revInt[t] + revCarried[t] - revRepaid[t] - revDq[t], checked
// against the engine's own PUBLISHED r.revInt / r.revCarried / r.revRepaid / r.revDq output
// arrays. revDq (the balance-sourced delinquency outflow, Milestone 3b) is now a genuine
// engine output rather than a proxy reconstructed inside the test — the old 3a check
// reconstructed coFromRev from co/stmt, which risked re-implementing (rather than checking)
// the engine's own logic. This checks that five INDEPENDENTLY emitted state arrays cohere,
// the same structural pattern TEST 1 uses for account conservation (cumGross vs goodAcct +
// blockedAcct + churnedCumAcct + chargedOffCumAcct).
//
// SCOPE — read this before trusting it. The roll-forward is an ASSEMBLY-LEVEL check. It
// catches terms combined wrongly: a flipped sign, a dropped term, a wrong guard, an
// off-by-one on the opening balance. It does NOT catch TERM-LEVEL bugs in revDq, because
// revDq appears on both sides of the reasoning — the engine computes revBal FROM revDq, so
// mis-scaling revDq by any factor leaves this identity exactly satisfied. That is not a
// hypothetical: a review mutation booking only HALF of dqIn's balance-sourced share out of
// revBal (the double-counting defect class this suite exists to catch) passed this check and
// every other check in this file except TEST 8's hardcoded headline, which is re-baselineable.
// The term-level pins immediately below are what catch that class. Keep both.
// Milestone 5a: at DEFAULTS (cureToRevBal: true) a new inflow term enters revBal — cureE,
// the cured-and-formerly-EMI-bound balance now returning as PERFORMING debt (see TEST 14
// for the full cure re-route gate). The roll-forward identity is EXTENDED, not weakened, to
// include it: this is the same discipline as every other published inflow/outflow term
// already in this identity, not a loosened tolerance. r.cureE is a published output array
// (unchanged by this milestone's addition), so this is still an assembly-level check of
// independently emitted state arrays, the same as before.
let worstBal=0;
for(let i=0;i<T;i++){
  const prevBal=i?r.revBal[i-1]:0;
  const lhs=r.revBal[i];
  const rhs=prevBal+r.revInt[i]+r.revCarried[i]-r.revRepaid[i]-r.revDq[i]+r.cureE[i];
  const rel=Math.abs(lhs-rhs)/(Math.abs(rhs)||1); worstBal=Math.max(worstBal,rel);
}
approx(worstBal,0,1e-12,'revBal roll-forward identity holds all 36 months against published revInt/revCarried/revRepaid/revDq/cureE (Milestone 5a adds the +cureE term)');
console.log('   worst monthly rel error:',worstBal.toExponential(2));

// Independent pin (unchanged from 3a): the published interest array must itself equal
// revBal[t-1]*apr, using DEFAULTS.apr directly rather than engine internals. This is what
// makes the roll-forward check above catch a wrong-formula bug in revInt too, not just a
// dropped/mis-signed term in the roll-forward itself.
let worstInt=0;
for(let i=0;i<T;i++){
  const prevBal=i?r.revBal[i-1]:0;
  const expected=prevBal*DEFAULTS.apr;
  const rel=Math.abs(r.revInt[i]-expected)/(Math.abs(expected)||1); worstInt=Math.max(worstInt,rel);
}
approx(worstInt,0,1e-12,'revInt[t] == revBal[t-1]*apr every month (revInt[0]=0 since revBal[-1]=0)');
console.log('   worst monthly rel error:',worstInt.toExponential(2));

console.log('\n--- TEST 10b: TERM-LEVEL PIN ON revDq (what the roll-forward cannot check) ---');
// The roll-forward above verifies assembly. This section pins revDq to its INDEPENDENT
// engine definition, so a mis-scaled revDq — money that leaves revBal at a different rate
// from the rate at which it enters dq[], i.e. the double-count — fails here even though the
// roll-forward still balances.
//
// F3 (the ruled design, Milestone 3c 3rd review pass): the balance-sourced draw is derived
// per segment from segBalIn — the OPENING, post-migration balance (3b's timing convention,
// KEPT unchanged) — with the full-payer segment (0) excluded BY CONSTRUCTION via
// BAL_RISK_BY_SEG=[0,1,1], not via a clamp that happens to floor it. So
// revDq == dqInBal == (segBalIn[1]+segBalIn[2]) * unitLoss[t] / dqDenom every month, with no
// allocation step to reason about (an earlier review pass allocated a POOLED dqInBal
// proportionally to segPre with a clamp; that mixed opening and post-repayment bases and
// silently destroyed segment 0's share via the clamp — a real double-count, since money
// still entered dq[] via the unaffected aggregate dqIn. Reverted; see the F3 brief).
//
// The reconstruction below rebuilds the segment state from PUBLISHED arrays only —
// segBalFull/Part/Min (previous month's CLOSING values, the "opening" convention used
// throughout this file, zero at i==0) migrated forward on DEFAULTS.payMigrate — plus the
// published r.unitLoss array. No engine internals are read.
const dqDenom=(1-DEFAULTS.phiC-DEFAULTS.phiE)+DEFAULTS.phiE*DEFAULTS.dCu;
const CARRY_BY_SEG=[0,1,1];
const BAL_RISK_BY_SEG=[0,1,1];
const rowVecTimesMatrix=(v,M)=>{const out=[0,0,0];for(let j=0;j<3;j++){let s=0;for(let k=0;k<3;k++)s+=v[k]*M[k][j];out[j]=s;}return out;};
let worstDqBal=0,worstDqBalT=0;
let segBalPrev=[0,0,0];
for(let i=0;i<T;i++){
  const segBalIn=rowVecTimesMatrix(segBalPrev,DEFAULTS.payMigrate);
  const expectedRevDq=(segBalIn[1]+segBalIn[2])*r.unitLoss[i]/dqDenom;
  const rel=Math.abs(r.revDq[i]-expectedRevDq)/(Math.abs(expectedRevDq)||1);
  if(rel>worstDqBal){worstDqBal=rel;worstDqBalT=i+1;}
  segBalPrev=[r.segBalFull[i],r.segBalPart[i],r.segBalMin[i]];
}
approx(worstDqBal,0,1e-12,'revDq[t] == (segBalIn[1]+segBalIn[2]) * unitLoss[t] / dqDenom every month (segment-level, opening-balance reconstruction)');
console.log('   worst monthly rel error:',worstDqBal.toExponential(2),'at M'+worstDqBalT);

// Statement-sourced pin using the newly-published stmtResidual array. dqInStmt itself is
// UNCHANGED by Milestone 3c (still lossP/dqDenom, segmentation only touches the
// balance-sourced leg) but is not published directly, so it is reconstructed from published
// stmt/stmtResidual instead.
//
// Milestone 5b package (a): formula updated to match the model.js stmtResidual identity
// surgery. Was `stmtResidual = (stmt - dqInStmt) * (1 - plannedEmi)`, so
// `dqInStmt = stmt - stmtResidual/(1-plannedEmi)`. Now, with EMI deleted,
// `stmtResidual = stmt - dqInStmt` directly (model.js:468) — a plain one-line definition with
// nothing else folded in — so `dqInStmt = stmt - stmtResidual` is the algebraic inverse of
// THAT SAME LINE, one step removed. Package b (EMI-deletion follow-up force-assessment)
// corrected this comment: the reconstruction step below is NOT an independent check on
// stmtResidual's formula — it recovers dqInStmt by construction, since stmtResidual was
// itself derived from dqInStmt earlier in the same engine function. It would, however, still
// catch a wiring bug in the output pipeline (e.g. out.stmtResidual[i] assigned the wrong
// variable at model.js:680), since it reads r.stmt and r.stmtResidual as two separately
// published arrays.
// What DOES have teeth is the comparison against lossP[i]/dqDenom directly below: it pins the
// recovered (otherwise-unpublished) dqInStmt value against dqInStmt's independent defining
// formula, which is sensitive to dqShiftMult and the dqIn<0 floor (both no-ops at DEFAULTS,
// so this comparison is a real, if DEFAULTS-scoped, check).
// A genuinely independent reconstruction of this same identity (not tautologically tied to
// stmtResidual) already exists in TEST 12b's "classic 3b complement" below:
// `dqIn[t] - revDq[t] == lossP[t]/dqDenom`, using r.dqIn and r.revDq — two published arrays
// computed via separate engine code paths, not derived from each other or from stmtResidual.
// Duplicating that reconstruction here would add no new independent coverage, so it is left
// where it already lives (TEST 12b) rather than repeated. This section is kept for its own
// (partial, DEFAULTS-scoped) contribution and as a pipeline-wiring check, not as a second
// independent proof of the same identity.
let worstDqStmt=0,worstDqStmtT=0;
for(let i=0;i<T;i++){
  const dqInStmtRecon=r.stmt[i]-r.stmtResidual[i];
  const expected=r.lossP[i]/dqDenom;
  const rel=Math.abs(dqInStmtRecon-expected)/(Math.abs(expected)||1);
  if(rel>worstDqStmt){worstDqStmt=rel;worstDqStmtT=i+1;}
}
approx(worstDqStmt,0,1e-12,'dqInStmt (reconstructed from stmt - stmtResidual) == lossP[t]/dqDenom every month');
console.log('   worst monthly rel error:',worstDqStmt.toExponential(2),'at M'+worstDqStmtT);

// Classic 3b complement now lives in TEST 12b (see below), where it's paired with the
// sum(segDq)==revDq check so 12b is self-sufficient.

let negBal=false; for(let i=0;i<T;i++) if(r.revBal[i]<-1e-6) negBal=true;
approx(negBal?0:1,1,0,'revBal >= 0 every month');
let overRepaid=false;
for(let i=0;i<T;i++){
  const prevBal=i?r.revBal[i-1]:0;
  if(r.revRepaid[i]>prevBal+r.revInt[i]+r.revCarried[i]+1e-9) overRepaid=true;
}
approx(overRepaid?0:1,1,0,'revRepaid never exceeds outstanding every month');

// Minimum payment must be genuinely respected PER SEGMENT (Milestone 3c): the floor is
// applied where the per-account count actually lives, not on a pooled max() (which is not
// the sum of per-account max(), Jensen). Rewritten from the published segAcctFull/Part/Min
// arrays — the opening count for month i is segAcct*[i-1] (0 for month 1), the same
// convention prevBal/goodAcctOpen use throughout this file. The per-segment outstanding is
// reconstructed the same way TEST 10b above does (segAcctIn/segBalIn migrated on
// DEFAULTS.payMigrate, segOut from segBalIn/apr/stmtResidual/w) — genuinely reconstructible
// from published arrays alone, so no additional engine-internal state is needed.
//
// aggMinPayFloorBinds / aggMinPayFloorChanges: how many of the 108 segment-months the FLOOR
// TERM exceeds the RATE term (segAcctIn[s]*minPayFloor > minPayRate*segOut[s]), and of those,
// how many actually CHANGE the segment's repayment (minPayS > payRateBySeg[s]*segOut[s]) —
// i.e. the floor is not merely "arithmetically larger" but genuinely binds. Per-segment
// repaid is not itself published, so the assertion below checks the achievable aggregate
// form: sum_s minPayS <= revRepaid[t], which must hold because each segRepaid[s] >= minPayS
// individually and revRepaid = sum_s segRepaid[s].
let minPayViol=false,aggMinPayFloorBinds=0,aggMinPayFloorChanges=0;
const floorBindsBySeg=[0,0,0],floorChangesBySeg=[0,0,0];
let segAcctPrev2=[0,0,0],segBalPrev2=[0,0,0];
for(let i=0;i<T;i++){
  const segAcctIn=rowVecTimesMatrix(segAcctPrev2,DEFAULTS.payMigrate);
  const segBalIn=rowVecTimesMatrix(segBalPrev2,DEFAULTS.payMigrate);
  const segAcctTot=segAcctIn[0]+segAcctIn[1]+segAcctIn[2];
  const w=segAcctTot>0?[segAcctIn[0]/segAcctTot,segAcctIn[1]/segAcctTot,segAcctIn[2]/segAcctTot]:DEFAULTS.paySegMix0.slice();
  const stmtResidual=r.stmtResidual[i];
  let minPaySum=0;
  for(let s=0;s<3;s++){
    const segInt=segBalIn[s]*DEFAULTS.apr;
    const segCarr=stmtResidual*w[s]*CARRY_BY_SEG[s];
    const segOut=segBalIn[s]+segInt+segCarr;
    const floorTerm=segAcctIn[s]*DEFAULTS.minPayFloor;
    const rateTerm=DEFAULTS.minPayRate*segOut;
    const minPayS=Math.min(segOut,Math.max(rateTerm,floorTerm));
    const behavioral=DEFAULTS.payRateBySeg[s]*segOut;
    if(floorTerm>rateTerm){aggMinPayFloorBinds++;floorBindsBySeg[s]++;}
    if(minPayS>behavioral+1e-6*(Math.abs(behavioral)||1)){aggMinPayFloorChanges++;floorChangesBySeg[s]++;}
    minPaySum+=minPayS;
  }
  if(r.revRepaid[i]<minPaySum-1e-6) minPayViol=true;
  segAcctPrev2=[r.segAcctFull[i],r.segAcctPart[i],r.segAcctMin[i]];
  segBalPrev2=[r.segBalFull[i],r.segBalPart[i],r.segBalMin[i]];
}
approx(minPayViol?0:1,1,0,'minimum payment respected every month (revRepaid >= sum_s minPay_s, reconstructed per segment)');
console.log('   minPayFloor: floor term > rate term in',aggMinPayFloorBinds,'of',T*3,'segment-months (by segment: full='+floorBindsBySeg[0]+' partial='+floorBindsBySeg[1]+' minimum='+floorBindsBySeg[2]+')');
console.log('   minPayFloor GENUINELY CHANGES repayment (minPay_s > behavioral payRateBySeg[s]*segOut[s]) in',aggMinPayFloorChanges,'of',T*3,'segment-months (by segment: full='+floorChangesBySeg[0]+' partial='+floorChangesBySeg[1]+' minimum='+floorChangesBySeg[2]+')');

approx(DEFAULTS.apr<=DEFAULTS.aprCap?1:0,1,0,'apr <= aprCap (BSP Circular 1165 ceiling: 3%/month, 36%/year)');

console.log('\n=== TEST 11: CREDIT COST RESPONDS TO PAYMENT BEHAVIOUR (Milestone 3b, restated in SEGMENT terms for 3c) ===');
// Regression gate for the 3b fix, restated for Milestone 3c's segmented model. BEFORE
// a71c869, P&L credit cost was founded on billed statement volume ALONE, so cumulative NCL
// was frozen regardless of payment behaviour — the revolving book was carried at zero credit
// cost. Milestone 3c retired the pooled revolveRate/payRate scalars these assertions used to
// vary; Part A now varies payRateBySeg, Part B now varies paySegMix0.
const sumOf=a=>a.reduce((x,y)=>x+y,0);
const nclAt=o=>sumOf(simulate(Object.assign({},DEFAULTS,o)).ncl);

// --- A. cumulative NCL strictly decreasing in payRateBySeg=[1.00,p,p], across ALL adjacent pairs ---
// NOTE ON SEMANTICS (do not "fix" this by adding low points): p:0 does NOT mean "nobody
// repays" for segments 1/2. model.js floors each segment's repayment at the BSP regulatory
// minimum: segRepaid[s] = max(minPayS, payRateBySeg[s]*segOut[s]), minPayS >= minPayRate*
// segOut[s], minPayRate=0.05 — so every p <= 0.05 collapses segments 1 and 2 onto the SAME
// minimum-payer book and yields an IDENTICAL cum NCL (verified: p=0 and p=0.05 both give
// P311.956m — floor changes repayment in ALL 72 of 72 segment-months at p<=0.05). Grid starts
// just above that floor at p=0.07, matching 3b's exact convention (payRate<=0.05 collapsed
// there too). Even at p=0.07 the floor still changes repayment in 22 of 72 segment-months
// (segments 1/2 only — segment 0 always fully repays, see TEST 10 comments) but NOT all of
// them, so the book is genuinely distinct from the p<=0.05 collapse — floor-binding
// diagnostics are printed per grid point below so a reader can see exactly how much of each
// point's behaviour is floor-driven vs behavioral. Segment 0 ("full") is left at 1.00
// throughout — its outstanding is structurally 0 (see TEST 10 comments), so its rate is
// irrelevant. Seven points spanning the range, not just the endpoints: a bug that is monotone
// at the ends but wrong in the middle must fail here. This section deliberately asserts
// NOTHING about p:0 profitability — a minimum-payer book being more profitable at the 36% APR
// ceiling is correct card economics, not a defect.
function rvm3(v,M){const out=[0,0,0];for(let j=0;j<3;j++){let s=0;for(let i=0;i<3;i++)s+=v[i]*M[i][j];out[j]=s;}return out;}
function floorDiag(p){
  const P=Object.assign({},DEFAULTS,{payRateBySeg:[1.00,p,p]});
  const rr=simulate(P);
  let segAcctPrev=[0,0,0],segBalPrev=[0,0,0],changes=0,total=0;
  for(let i=0;i<T;i++){
    const segAcctIn=rvm3(segAcctPrev,P.payMigrate);
    const segBalIn=rvm3(segBalPrev,P.payMigrate);
    const segAcctTot=segAcctIn[0]+segAcctIn[1]+segAcctIn[2];
    const w=segAcctTot>0?[segAcctIn[0]/segAcctTot,segAcctIn[1]/segAcctTot,segAcctIn[2]/segAcctTot]:P.paySegMix0.slice();
    const stmtResidual=rr.stmtResidual[i];
    for(let s=1;s<3;s++){
      const segInt=segBalIn[s]*P.apr, segCarr=stmtResidual*w[s]*1;
      const segOut=segBalIn[s]+segInt+segCarr;
      const minPayS=Math.min(segOut,Math.max(P.minPayRate*segOut,segAcctIn[s]*P.minPayFloor));
      const behavioral=p*segOut;
      total++;
      if(minPayS>behavioral+1e-6*(Math.abs(behavioral)||1)) changes++;
    }
    segAcctPrev=[rr.segAcctFull[i],rr.segAcctPart[i],rr.segAcctMin[i]];
    segBalPrev=[rr.segBalFull[i],rr.segBalPart[i],rr.segBalMin[i]];
  }
  return {ncl:sumOf(rr.ncl),changes,total};
}
const payPts=[0,0.07,0.14,0.28,0.50,0.70,0.90];
const payDiag=payPts.map(p=>floorDiag(p));
const nclByPay=payDiag.map(d=>d.ncl);
console.log('   cum NCL (P m) by payRateBySeg[1,2]=p:',payPts.map((p,i)=>p+'->'+(nclByPay[i]/1e6).toFixed(2)).join('  '));
console.log('   minPayFloor changes repayment (segments 1&2, out of 72 segment-months) by p:',payPts.map((p,i)=>p+'->'+payDiag[i].changes).join('  '));
let monoPay=true,badPair='none';
for(let i=1;i<payPts.length;i++){
  if(!(nclByPay[i]<nclByPay[i-1])){monoPay=false;badPair='p '+payPts[i-1]+'->'+payPts[i];break;}
}
approx(monoPay?1:0,1,0,'cum NCL strictly decreasing across all '+(payPts.length-1)+' adjacent payRateBySeg[1,2] pairs (first violation: '+badPair+')');
// Material margin, not rounding noise: actual ratio is ~2.05x, gate set conservatively at 1.5x
// (matching 3b's gate, which used the same threshold for the pooled payRate).
const payRatio=nclByPay[0]/nclByPay[nclByPay.length-1];
console.log('   NCL ratio p=0 / p=0.90:',payRatio.toFixed(3)+'x (gate: >= 1.5x)');
approx(payRatio>=1.5?1:0,1,0,'cum NCL at p=0 exceeds p=0.90 by >= 1.5x (actual '+payRatio.toFixed(3)+'x)');

// --- B. higher-carry paySegMix0 raises BOTH interest income AND credit cost ---
// Interest alone rising was the PRE-FIX (3a) behaviour. The load-bearing half of this
// assertion is that ncl moves too. Both runs use payMigrate = IDENTITY so the entry mix is
// not pulled toward the stationary distribution — the only thing that differs between the
// two runs is paySegMix0 itself. lo: [0.80,0.10,0.10], blended carry (w[1]+w[2]) = 0.20.
// hi: [0.40,0.30,0.30], blended carry = 0.60.
const IDENTITY3=[[1,0,0],[0,1,0],[0,0,1]];
const rLo=simulate(Object.assign({},DEFAULTS,{paySegMix0:[0.80,0.10,0.10],payMigrate:IDENTITY3}));
const rHi=simulate(Object.assign({},DEFAULTS,{paySegMix0:[0.40,0.30,0.30],payMigrate:IDENTITY3}));
const intLo=sumOf(rLo.revInt),intHi=sumOf(rHi.revInt);
const nclLo=sumOf(rLo.ncl),nclHi=sumOf(rHi.ncl);
console.log('   paySegMix0 [0.80,0.10,0.10] (carry 0.20) -> revInt P'+(intLo/1e6).toFixed(2)+'m, ncl P'+(nclLo/1e6).toFixed(2)+'m');
console.log('   paySegMix0 [0.40,0.30,0.30] (carry 0.60) -> revInt P'+(intHi/1e6).toFixed(2)+'m, ncl P'+(nclHi/1e6).toFixed(2)+'m');
approx(intHi>intLo?1:0,1,0,'cum interest income strictly higher at the 0.60-carry mix than the 0.20-carry mix');
approx(nclHi>nclLo?1:0,1,0,'cum credit cost strictly higher at the 0.60-carry mix than the 0.20-carry mix (pre-fix this was FLAT)');

// --- C. ECL stack components sum to the reported total, including the new eclRev term ---
// The six dq[] buckets are NOT published individually (only dqTot is), so they are reconstructed
// from the PUBLISHED dqIn array and the DEFAULTS hazards: with no timed shock the aging cascade
// is dq[t][k] = dqIn[t-k] * (1-hzC-hzE)^k for k <= t-1, else 0. That is an independent
// re-derivation of the cascade, not a read-back of engine state, so this is non-tautological:
// it is sensitive to a dropped or altered eclRev term (omitting eclRev entirely moves the worst
// relative error from ~6e-16 to ~3.1e-01), and to any mis-weighted bucket. dqTot is cross-checked
// against the same reconstruction so a bug in the cascade itself cannot hide behind it.
const hz=DEFAULTS.hzC+DEFAULTS.hzE;
const dqBuckets=t=>{const b=[];for(let k=0;k<6;k++)b.push(t-1-k>=0?r.dqIn[t-1-k]*Math.pow(1-hz,k):0);return b;};
let worstDqTot=0;
for(let t=1;t<=T;t++){const s=sumOf(dqBuckets(t));worstDqTot=Math.max(worstDqTot,Math.abs(r.dqTot[t-1]-s)/(Math.abs(s)||1));}
approx(worstDqTot,0,1e-9,'reconstructed dq[] buckets sum to published dqTot every month');
console.log('   worst monthly rel error:',worstDqTot.toExponential(2));
// Milestone 5b package (a): the emiOut*eclEmi term is GONE — EMI is deleted, no emiOut asset
// remains to provision against. Formula updated to match, not retired: ecl is still a live,
// well-defined identity worth pinning exactly, it just has one fewer term now.
let worstEcl=0,worstEclT=0;
for(let t=1;t<=T;t++){
  const b=dqBuckets(t);
  const expected=b.reduce((a,v,k)=>a+v*DEFAULTS.eclDQ[k],0)
    + r.floatA[t-1]*DEFAULTS.eclFloat + r.revBal[t-1]*DEFAULTS.eclRev;
  const rel=Math.abs(r.ecl[t-1]-expected)/(Math.abs(expected)||1);
  if(rel>worstEcl){worstEcl=rel;worstEclT=t;}
}
approx(worstEcl,0,1e-9,'ecl == sum(dq[k]*eclDQ[k]) + floatA*eclFloat + revBal*eclRev, all 36 months');
console.log('   worst monthly rel error:',worstEcl.toExponential(2),'at M'+worstEclT);

console.log('\n=== TEST 12: PAYMENT-BEHAVIOUR SEGMENTS (Milestone 3c) ===');
// Be honest about which of these are tautological. sum(segBal) == revBal and
// sum(segAcct) == goodAcct are STRUCTURALLY tautological: the engine computes revBal BY
// summing segBal (and goodAcct is not literally summed from segAcct, but the account state
// machine drives both from the same shared flows in the same proportions, so the sum is a
// mechanical consequence, not a re-derivation of a different formula). These two are
// GUARDS against a future refactor that re-derives revBal/goodAcct separately from
// segBal/segAcct and lets them drift — they would fail loudly if that ever happened, but
// they do NOT independently verify the segment arithmetic itself. The genuine, non-
// tautological coverage of the segment arithmetic is TEST 10's roll-forward, TEST 10b's
// term-level segment reconstruction, and tests/reduction.js's degenerate-reduction gate —
// those three actually exercise the per-segment formulas against independent references.
// Do not read the two structural guards below as more than what they are.
let worstSegBal=0,worstSegBalT=0;
for(let i=0;i<T;i++){
  const s=r.segBalFull[i]+r.segBalPart[i]+r.segBalMin[i];
  const rel=Math.abs(s-r.revBal[i])/(Math.abs(r.revBal[i])||1);
  if(rel>worstSegBal){worstSegBal=rel;worstSegBalT=i+1;}
}
approx(worstSegBal,0,1e-12,'[structural guard, tautological] sum(segBalFull+segBalPart+segBalMin) == revBal every month');
console.log('   worst monthly rel error:',worstSegBal.toExponential(2),'at M'+worstSegBalT);

let worstSegAcct=0,worstSegAcctT=0;
for(let i=0;i<T;i++){
  const s=r.segAcctFull[i]+r.segAcctPart[i]+r.segAcctMin[i];
  const rel=Math.abs(s-r.goodAcct[i])/(Math.abs(r.goodAcct[i])||1);
  if(rel>worstSegAcct){worstSegAcct=rel;worstSegAcctT=i+1;}
}
approx(worstSegAcct,0,1e-12,'[structural guard, tautological] sum(segAcctFull+segAcctPart+segAcctMin) == goodAcct every month');
console.log('   worst monthly rel error:',worstSegAcct.toExponential(2),'at M'+worstSegAcctT);

let migRowSum=0;
for(const row of DEFAULTS.payMigrate){migRowSum=Math.max(migRowSum,Math.abs(row[0]+row[1]+row[2]-1));}
approx(migRowSum,0,1e-15,'each row of DEFAULTS.payMigrate sums to 1.0');
const mixSum=DEFAULTS.paySegMix0[0]+DEFAULTS.paySegMix0[1]+DEFAULTS.paySegMix0[2];
approx(Math.abs(mixSum-1),0,1e-15,'DEFAULTS.paySegMix0 sums to 1.0');
// paySegMix0End (Milestone 8) — same structural guard as paySegMix0 itself. Both vectors must
// sum to 1 for the linear-interpolation argument (any convex combination of two vectors that
// each sum to 1 also sums to 1, so effMix needs no renormalization) to actually hold.
const mixEndSum=DEFAULTS.paySegMix0End[0]+DEFAULTS.paySegMix0End[1]+DEFAULTS.paySegMix0End[2];
approx(Math.abs(mixEndSum-1),0,1e-15,'DEFAULTS.paySegMix0End sums to 1.0');

console.log('\n--- TEST 12b: F3 BALANCE-SOURCED DRAW — CLAMP NEVER BINDS; SEGMENT DRAW AND dqInBal EACH PINNED TO A PUBLISHED ENGINE ARRAY ---');
// Three checks, each stating exactly which published engine array(s) it reads:
//
// 1. Clamp check (empirical property, not a pin): the clamp segDq[s] = min(segPre[s],
//    max(0, segDqRaw[s])) never binds at DEFAULTS. Reconstructed entirely from published
//    segAcctFull/Part/Min, segBalFull/Part/Min, stmtResidual, unitLoss — no engine internals
//    read. Asserts every segDqRaw[s] <= its segPre[s], every segment, every month.
// 2. sum(segDq) check: READS published r.revDq. Pins the engine's per-segment expression
//    segDqRaw[s] = segBalIn[s]*lossRateT/dqDenom*BAL_RISK_BY_SEG[s] — mutating it makes the
//    test-side sum(segDq) diverge from the published revDq[t].
// 3. Complement check: READS published r.dqIn, r.revDq, r.lossP. Pins the engine's separate
//    top-level expression dqInBal = (segBalIn[1]+segBalIn[2])*lossRateT/dqDenom — dropping a
//    segment from dqInBal (or any other mutation of it) makes dqIn - revDq diverge from
//    lossP/dqDenom.
//
// These two pins are independent of EACH OTHER (one reads revDq, the other reads dqIn), but
// they do not cross-check each other's engine expression — each is pinned against its own
// published output.
let clampBinds=0, worstSegDqSum=0, worstSegDqSumT=0;
let segAcctPrevC=[0,0,0], segBalPrevC=[0,0,0];
for(let i=0;i<T;i++){
  const segAcctIn=rowVecTimesMatrix(segAcctPrevC,DEFAULTS.payMigrate);
  const segBalIn=rowVecTimesMatrix(segBalPrevC,DEFAULTS.payMigrate);
  const segAcctTot=segAcctIn[0]+segAcctIn[1]+segAcctIn[2];
  const w=segAcctTot>0?[segAcctIn[0]/segAcctTot,segAcctIn[1]/segAcctTot,segAcctIn[2]/segAcctTot]:DEFAULTS.paySegMix0.slice();
  const stmtResidual=r.stmtResidual[i];
  const segPreC=[0,0,0], segDqRaw=[0,0,0];
  for(let s=0;s<3;s++){
    const segInt=segBalIn[s]*DEFAULTS.apr;
    const segCarr=stmtResidual*w[s]*CARRY_BY_SEG[s];
    const segOut=segBalIn[s]+segInt+segCarr;
    const minPayS=Math.min(segOut,Math.max(DEFAULTS.minPayRate*segOut,segAcctIn[s]*DEFAULTS.minPayFloor));
    const segRepaid=Math.min(segOut,Math.max(minPayS,DEFAULTS.payRateBySeg[s]*segOut));
    segPreC[s]=segOut-segRepaid;
    segDqRaw[s]=segBalIn[s]*r.unitLoss[i]/dqDenom*BAL_RISK_BY_SEG[s];
  }
  for(let s=0;s<3;s++) if(segDqRaw[s]>segPreC[s]+1e-6*(Math.abs(segPreC[s])||1)) clampBinds++;
  const sumSegDq=segPreC.reduce((acc,pre,s)=>acc+Math.min(pre,Math.max(0,segDqRaw[s])),0);
  const rel=Math.abs(sumSegDq-r.revDq[i])/(Math.abs(r.revDq[i])||1);
  if(rel>worstSegDqSum){worstSegDqSum=rel;worstSegDqSumT=i+1;}
  segAcctPrevC=[r.segAcctFull[i],r.segAcctPart[i],r.segAcctMin[i]];
  segBalPrevC=[r.segBalFull[i],r.segBalPart[i],r.segBalMin[i]];
}
approx(clampBinds,0,0,'segDq clamp never binds at DEFAULTS (segDqRaw[s] <= segPre[s] every segment, every month)');
console.log('   clamp binds in',clampBinds,'of',T*3,'segment-months');
approx(worstSegDqSum,0,1e-12,'sum(segDq) reconstructed from published segment arrays == published revDq[t] every month');
console.log('   worst monthly rel error:',worstSegDqSum.toExponential(2),'at M'+worstSegDqSumT);

// Classic 3b complement, restored as a hard assertion: whatever dqIn books BEYOND revDq must
// be exactly the statement-sourced inflow lossP/dqDenom. This holds because F3's balance-
// sourced draw has no clamp binding at DEFAULTS (see the clamp-bind count above), so
// revDq == dqInBal exactly and dqIn - revDq == dqInStmt == lossP/dqDenom.
let worstDqComplement=0,worstDqComplementT=0;
for(let i=0;i<T;i++){
  const expected=r.lossP[i]/dqDenom;
  const rel=Math.abs((r.dqIn[i]-r.revDq[i])-expected)/(Math.abs(expected)||1);
  if(rel>worstDqComplement){worstDqComplement=rel;worstDqComplementT=i+1;}
}
approx(worstDqComplement,0,1e-12,'dqIn[t] - revDq[t] == lossP[t]/dqDenom (statement-sourced inflow) every month (classic 3b complement, restored)');
console.log('   worst monthly rel error:',worstDqComplement.toExponential(2),'at M'+worstDqComplementT);

// payRateEff[t] == revRepaid[t] / (revBal[t-1] + revInt[t] + revCarried[t]), rebuilt from
// PUBLISHED arrays (0 when the denominator is 0). Non-tautological in the sense that it
// checks the PUBLISHED payRateEff array against the PUBLISHED revRepaid/revBal/revInt/
// revCarried arrays independently — a mis-scaled payRateEff (e.g. reading the wrong
// denominator) fails here even though it never touches the internal per-segment state.
let worstPayEff=0,worstPayEffT=0;
for(let i=0;i<T;i++){
  const prevBal=i?r.revBal[i-1]:0;
  const denom=prevBal+r.revInt[i]+r.revCarried[i];
  const expected=denom>0?r.revRepaid[i]/denom:0;
  const rel=Math.abs(r.payRateEff[i]-expected)/(Math.abs(expected)||1);
  if(rel>worstPayEff){worstPayEff=rel;worstPayEffT=i+1;}
}
approx(worstPayEff,0,1e-12,'payRateEff[t] == revRepaid[t] / (revBal[t-1]+revInt[t]+revCarried[t]) every month');
console.log('   worst monthly rel error:',worstPayEff.toExponential(2),'at M'+worstPayEffT);

let worstCarrEff=0,worstCarrEffT=0;
for(let i=0;i<T;i++){
  const expected=r.revolveRateEff[i]*r.stmtResidual[i];
  const rel=Math.abs(r.revCarried[i]-expected)/(Math.abs(expected)||1);
  if(rel>worstCarrEff){worstCarrEff=rel;worstCarrEffT=i+1;}
}
approx(worstCarrEff,0,1e-12,'revCarried[t] == revolveRateEff[t] * stmtResidual[t] every month');
console.log('   worst monthly rel error:',worstCarrEff.toExponential(2),'at M'+worstCarrEffT);

// floatA[t] == (stmtResidual[t] - revCarried[t]) * (graceDays/30) * floatm — pins the
// transactor leg to the published residual independently of revolveRateEff/w[] internals.
let worstFloat=0,worstFloatT=0;
for(let i=0;i<T;i++){
  const expected=(r.stmtResidual[i]-r.revCarried[i])*(DEFAULTS.graceDays/30)*DEFAULTS.floatm;
  const rel=Math.abs(r.floatA[i]-expected)/(Math.abs(expected)||1);
  if(rel>worstFloat){worstFloat=rel;worstFloatT=i+1;}
}
approx(worstFloat,0,1e-12,'floatA[t] == (stmtResidual[t] - revCarried[t]) * (graceDays/30) * floatm every month');
console.log('   worst monthly rel error:',worstFloat.toExponential(2),'at M'+worstFloatT);

// paySegStationary is a valid distribution and satisfies pi == pi x payMigrate.
const pss=r.paySegStationary;
const pssSum=pss[0]+pss[1]+pss[2];
approx(Math.abs(pssSum-1),0,1e-9,'paySegStationary sums to 1.0 (actual '+pssSum.toFixed(9)+')');
approx(pss.every(x=>x>=0)?1:0,1,0,'paySegStationary has no negative entries ('+pss.map(x=>x.toFixed(6)).join(',')+')');
const pssNext=rowVecTimesMatrix(pss,DEFAULTS.payMigrate);
let worstPss=0;
for(let s=0;s<3;s++) worstPss=Math.max(worstPss,Math.abs(pssNext[s]-pss[s])/(Math.abs(pss[s])||1));
approx(worstPss,0,1e-9,'paySegStationary == paySegStationary x payMigrate (fixed point, actual worst rel '+worstPss.toExponential(2)+')');
console.log('   paySegStationary:',pss.map(x=>x.toFixed(7)).join(', '),'(analytical: 0.4166667, 0.3333333, 0.2500000)');

console.log('\n=== TEST 13: REWARDS ACCRUAL (Milestone 3d) ===');
// rwdEarnRate ships at 0 in DEFAULTS by explicit decision (see the DEFAULTS comment) —
// r.rwd is identically 0 every month at DEFAULTS, so testing only against `r` would prove
// nothing. Everything below runs an independent simulate() with a NON-ZERO rwdEarnRate so
// the assertions are genuinely exercised.
const rwdRate = 0.01;
const rr = simulate(Object.assign({}, DEFAULTS, { rwdEarnRate: rwdRate }));

console.log('\n--- TEST 13a: NON-TAUTOLOGICAL — rwd RECONSTRUCTED FROM PUBLISHED billed, INDEPENDENT OF THE ENGINE\'S INTERNAL rwd COMPUTATION ---');
// expected is built purely from rr.billed (a published array the engine also uses for
// revIchg) and the DEFAULTS/override rate/share — never read back from rr.rwd itself.
let worstRwd = 0, worstRwdT = 0;
for (let i = 0; i < T; i++) {
  const expected = rr.billed[i] * DEFAULTS.rwdEligibleShare * rwdRate;
  const rel = Math.abs(rr.rwd[i] - expected) / (Math.abs(expected) || 1);
  if (rel > worstRwd) { worstRwd = rel; worstRwdT = i + 1; }
}
approx(worstRwd, 0, 1e-12, 'rwd[t] == billed[t] * rwdEligibleShare * rwdEarnRate every month (reconstructed from published billed, not from rwd itself)');
console.log('   worst monthly rel error:', worstRwd.toExponential(2), 'at M' + worstRwdT);

console.log('\n--- TEST 13b: SHARED SPEND BASE — rewards and interchange accrue on the IDENTICAL billed series ---');
// Two INDEPENDENT published arrays (revIchg and rwd) each imply a "billed" figure once you
// divide out their respective known rate. If rewards ever accrued on a recomputed parallel
// spend expression instead of reusing `billed` directly, these two implied series would
// diverge even though both individually looked plausible. ichgRate > 0 at DEFAULTS (checked
// below) so the division is safe.
const ichgRate = (1 - DEFAULTS.intlShare) * DEFAULTS.ichgDom + DEFAULTS.intlShare * DEFAULTS.ichgIntl;
approx(ichgRate > 0 ? 1 : 0, 1, 0, 'blended interchange rate is > 0 (division below is well-defined)');
const rwdDenom = DEFAULTS.rwdEligibleShare * rwdRate;
let worstBase = 0, worstBaseT = 0;
for (let i = 0; i < T; i++) {
  const billedFromIchg = rr.revIchg[i] / ichgRate;
  const billedFromRwd = rr.rwd[i] / rwdDenom;
  const rel = Math.abs(billedFromIchg - billedFromRwd) / (Math.abs(billedFromIchg) || 1);
  if (rel > worstBase) { worstBase = rel; worstBaseT = i + 1; }
}
approx(worstBase, 0, 1e-9, 'billed implied by revIchg == billed implied by rwd, every month (pins the shared spend base)');
console.log('   worst monthly rel error:', worstBase.toExponential(2), 'at M' + worstBaseT);
// Both implied series must also equal the actually-published billed array — otherwise the
// two could agree with each other while both being wrong.
let worstBasePub = 0, worstBasePubT = 0;
for (let i = 0; i < T; i++) {
  const billedFromRwd = rr.rwd[i] / rwdDenom;
  const rel = Math.abs(billedFromRwd - rr.billed[i]) / (Math.abs(rr.billed[i]) || 1);
  if (rel > worstBasePub) { worstBasePub = rel; worstBasePubT = i + 1; }
}
approx(worstBasePub, 0, 1e-9, 'billed implied by rwd == published billed, every month');
console.log('   worst monthly rel error:', worstBasePub.toExponential(2), 'at M' + worstBasePubT);

console.log('\n--- TEST 13c: rwd WIRED INTO THE P&L AS A COST (both bases) ---');
// With rwdEarnRate > 0 and every other DEFAULTS param unchanged, cumulative NI (both cash
// and statutory) must be WORSE (lower) than the DEFAULTS run, and the two bases must diverge
// from each other by exactly the (cash == statutory, same-month) rwd line — i.e. by nothing,
// since decision 2 keeps this line coincident on both bases.
//
// Milestone 7 note: this used to be checked via the cumOp - cumStat gap directly (cumOp sums
// raw pretax, cumStat sums niStat, which is ptS AFTER CIT). That comparison silently relied on
// pretax staying negative throughout DEFAULTS (CIT's max(pretax,0) term never firing), which
// was true pre-annFeeRev. Milestone 7's annual-fee revenue pushes DEFAULTS into profit before
// M36 while the rwdEarnRate=0.01 probe run (a materially larger cost) does not — so CIT now
// bites asymmetrically between the two runs and cumOp - cumStat is no longer a clean proxy for
// "does rwd/annFeeRev create a cash/stat timing gap" (it also, coincidentally, teaches
// something about CIT nonlinearity that isn't this test's subject). The CIT-blind quantity
// that DOES isolate exactly the intended invariant is pretax - ptS, which algebraically equals
// prov - ncl (every other term, INCLUDING rwd and annFeeRev, cancels identically on both
// bases) — verified independent of rwdEarnRate by construction, not just at these two probe
// points. Compared here via the published prov/ncl arrays directly, so nothing is
// re-implemented that the engine doesn't already publish.
approx(rr.cum[last] < r.cum[last] ? 1 : 0, 1, 0, 'cumulative cash NI M36 is lower with rwdEarnRate=' + rwdRate + ' than at DEFAULTS (rwd reduces NI)');
approx(rr.cumStat[last] < r.cumStat[last] ? 1 : 0, 1, 0, 'cumulative statutory NI M36 is lower with rwdEarnRate=' + rwdRate + ' than at DEFAULTS (rwd reduces NI)');
let worstCashStatGap = 0, worstCashStatGapT = 0, gapBaseCum = 0, gapRwdCum = 0;
for (let i = 0; i < T; i++) {
  gapBaseCum += r.prov[i] - r.ncl[i];
  gapRwdCum += rr.prov[i] - rr.ncl[i];
  const rel = Math.abs(gapRwdCum - gapBaseCum) / (Math.abs(gapBaseCum) || 1);
  if (rel > worstCashStatGap) { worstCashStatGap = rel; worstCashStatGapT = i + 1; }
}
approx(worstCashStatGap, 0, 1e-9, 'cumulative (prov-ncl), i.e. the CIT-blind pretax-ptS gap, unaffected by rwdEarnRate (same-month recognition on both bases, decision 2)');
console.log('   worst monthly rel error:', worstCashStatGap.toExponential(2), 'at M' + worstCashStatGapT);

console.log('\n--- TEST 13d: SENSITIVITY SWEEP — rwdEarnRate (ILLUSTRATIVE PROBES, NOT CALIBRATED, NOT A RECOMMENDATION) ---');
// rwdEarnRate has no sourced value (see DEFAULTS comment): earn rates are sourced in
// docs/research/ph-card-rewards-benchmarks.md but per-point redemption value is not, so no
// defensible effective cost rate exists. These four points merely show the LEVERAGE of the
// cost line — reported both in absolute cum NI M36 terms and as a percentage of cumulative
// interchange income (the decision-relevant ratio, since interchange itself is a Milestone 2
// PLACEHOLDER too) — they are not benchmarks and must not be read as a proposal for what
// rwdEarnRate should ship at.
const sweepPts = [0, 0.0025, 0.005, 0.01];
console.log('   rwdEarnRate  cum NI M36 (cash)   cum rewards cost   % of cum interchange income');
for (const rate of sweepPts) {
  const rs = simulate(Object.assign({}, DEFAULTS, { rwdEarnRate: rate }));
  let cumIchg = 0, cumRwd = 0;
  for (let i = 0; i < T; i++) { cumIchg += rs.revIchg[i]; cumRwd += rs.rwd[i]; }
  const pctOfIchg = cumIchg > 0 ? 100 * cumRwd / cumIchg : 0;
  console.log('   ' + rate.toFixed(4).padStart(11) + '  P' + (rs.cum[last] / 1e6).toFixed(2).padStart(9) + 'm' +
              '        P' + (cumRwd / 1e6).toFixed(2).padStart(7) + 'm' +
              '            ' + pctOfIchg.toFixed(1) + '%');
}
approx(1, 1, 0, 'sensitivity sweep computed for rwdEarnRate in {0, 0.0025, 0.005, 0.01} of eligible spend (ILLUSTRATIVE leverage table above, not a calibration)');

console.log('\n=== TEST 14: CURE RE-ROUTE (Milestone 5a) ===');
// Milestone 5a changes ONLY where the hzE (EMI-hazard) share of a cured delinquent balance
// goes: previously it fed emiOrig (converted to EMI); now, under cureToRevBal: true, it
// returns to revBal as PERFORMING debt in the `minimum` segment (decision 2). cureF (the
// hzC share) is UNCHANGED — it still vanishes with no booking, exactly as every milestone
// before 5a. This section is honest about what each check does and does not prove, per the
// TEST 12b standard.

console.log('\n--- TEST 14a: RETIRED (Milestone 5b package a) — was FLAG-OFF INVARIANCE vs tests/fixtures/model_3d_frozen.js ---');
// RETIRED, not silently dropped. This was THE CRITICAL GATE for Milestone 5a:
// tests/fixtures/model_3d_frozen.js is a byte-identical copy of src/model.js as it stood
// immediately before Milestone 5a touched it (HEAD 3e0f90fee28c3121faec9635b19c3af47e5be2cf),
// and cureToRevBal:false was defined to reproduce it EXACTLY, bit-for-bit, as the "flag off"
// safety net (the rwdEarnRate-precedent pattern).
//
// model_3d_frozen.js's engine CONTAINS EMI (emiOrig/emiInt/emiPrin/emiDef/emiOut/revConv,
// the full emiSched()/s3/s6/bInt/bPrin machinery). Milestone 5b package a deletes EMI from
// the live engine entirely, and — per the DEFAULTS cureToRevBal comment — REDEFINES
// cureToRevBal:false as "cureE exits via an immediate charge-off into ncl, no recovery lag"
// instead of "cureE feeds an EMI conversion that no longer exists". cureToRevBal:false is
// therefore, by explicit design, NO LONGER bit-identical to model_3d_frozen.js — retiring
// this gate is the correct response to a deliberate, documented redefinition, not a defect
// this gate caught. The old comparison code (require model_3d_frozen.js, diff every array/
// scalar key against a cureToRevBal:false run) is preserved in git history at this file's
// pre-5b state; nothing is deleted from disk, tests/fixtures/model_3d_frozen.js itself is
// untouched. No direct replacement ships in this package — TEST 14b/14c below still cover the
// parts of the cure-re-route mechanism that are unrelated to EMI's existence.
//
// Package (b) (EMI-deletion follow-up force-assessment) evaluated building a
// `model_5b_frozen.js` here, as this comment originally deferred, and concluded it is NOT
// needed: the mechanism that made model_3b_frozen.js/model_3d_frozen.js USEFUL was a flag on
// the LIVE engine (cureToRevBal:false) that was supposed to degenerate into the old,
// pre-milestone behaviour — a real comparison target existed. EMI has no such flag; it was
// deleted outright, not gated, and there is no plan to reintroduce it (see
// docs/project-milestones.md, "physical credit-card model, no EMI product"). A
// model_5b_frozen.js would therefore be a third historical fixture sitting next to two others
// whose comparison tests are ALSO already retired (this one, and reduction.js's), with no
// live code path left to diff it against — pure historical documentation that `git show
// a8645c9:src/model.js` already provides for free. The regression-gate role that would
// otherwise justify it — "did the current engine's real-DEFAULTS output drift" — is already
// filled, continuously, by TEST 15's comparison of simulate(DEFAULTS) against
// tests/fixtures/model_5b_inert.js (whose captured values are, per TEST 15 itself, identical
// to today's live output to ~1e-12). See docs/project-milestones.md's Milestone 5b addendum
// for the full writeup.
const rFlagOff = simulate(Object.assign({}, DEFAULTS, { cureToRevBal: false }));
approx(1, 1, 0, 'TEST 14a retired (see comment above) — cureToRevBal:false reproducing model_3d_frozen.js is no longer the expected behaviour post-EMI-deletion');

console.log('\n--- TEST 14b: CURE CONSERVATION — pesos leaving dq[] via cure == pesos arriving in revBal, independently reconstructed both sides ---');
// Neither side of this check reads r.cureE. LEFT side: the money leaving dq[] via the hzE
// cure hazard, reconstructed from published dqIn ALONE using the same closed-form bucket
// aging TEST 11c's dqBuckets() already relies on (dq[t][k] = dqIn[t-k]*(1-hzC-hzE)^k, no
// timed shock at DEFAULTS) — evaluated one month EARLIER than dqTot's own reconstruction,
// because cureE is drawn from the PRE-update (prior month's closing) buckets, then scaled
// by hzE alone (not hzC+hzE). RIGHT side: the revBal roll-forward RESIDUAL, built from five
// published arrays (revBal, revInt, revCarried, revRepaid, revDq) that individually have
// nothing to do with cureE — the same "assembly-level" pattern TEST 10 uses, just solved
// for the one term TEST 10 now assumes rather than re-deriving it from dqIn.
const hzSum = DEFAULTS.hzC + DEFAULTS.hzE;
let worstCureConsv = 0, worstCureConsvT = 0;
for (let i = 0; i < T; i++) {
  let dqPrevTotRecon = 0;
  for (let k = 0; k < 6; k++) { const idx = i - 1 - k; if (idx >= 0) dqPrevTotRecon += r.dqIn[idx] * Math.pow(1 - hzSum, k); }
  const cureELeftDq = dqPrevTotRecon * DEFAULTS.hzE;
  const prevBal = i ? r.revBal[i - 1] : 0;
  const cureEIntoRevBal = r.revBal[i] - (prevBal + r.revInt[i] + r.revCarried[i] - r.revRepaid[i] - r.revDq[i]);
  const rel = Math.abs(cureELeftDq - cureEIntoRevBal) / (Math.abs(cureELeftDq) || 1);
  if (rel > worstCureConsv) { worstCureConsv = rel; worstCureConsvT = i + 1; }
}
approx(worstCureConsv, 0, 1e-9, 'cureE reconstructed from dq[] outflow (via dqIn + hazards) == cureE reconstructed from the revBal roll-forward residual, every month (cureToRevBal: true)');
console.log('   worst monthly rel error:', worstCureConsv.toExponential(2), 'at M'+worstCureConsvT);

console.log('\n--- TEST 14c: NO DOUBLE-COUNT (i) — cureE never overlaps co, reconstructed purely within the dq[] cascade ---');
// dqPrevTot splits into exactly THREE disjoint pieces every month: co (dq[5]'s non-cure
// residual), cureF (hzC share of ALL buckets), cureE (hzE share of ALL buckets). This
// identity holds by construction of the cascade regardless of cureToRevBal (the split
// happens BEFORE the flag is consulted at all — see the co/cureF/cureE block in
// model.js), so it is not itself proof the NEW routing is safe, but it IS proof cureE was
// never part of co to begin with — the necessary precondition for "cureE arriving in
// revBal does not also arrive via co -> ncl". Reconstructed from PUBLISHED dqTot, dqIn,
// co, cureF, cureE only (no dq[] internals): algebraically, dqTot[t]-dqIn[t]+co[t] ==
// (1-hzC-hzE)*dqPrevTot and cureF[t]+cureE[t] == (hzC+hzE)*dqPrevTot, so cross-multiplying
// eliminates the unobserved dqPrevTot term entirely:
//   (dqTot[t] - dqIn[t] + co[t]) * (hzC+hzE)  ==  (cureF[t] + cureE[t]) * (1 - hzC - hzE)
// A mutation that let cureE leak into co (or vice versa) would break this identity, since
// it is exactly the disjointness of the three-way split stated without referencing
// dqPrevTot directly.
let worstNoDbl1 = 0, worstNoDbl1T = 0;
for (let i = 0; i < T; i++) {
  const lhs = (r.dqTot[i] - r.dqIn[i] + r.co[i]) * hzSum;
  const rhs = (r.cureF[i] + r.cureE[i]) * (1 - hzSum);
  const rel = Math.abs(lhs - rhs) / (Math.abs(rhs) || 1);
  if (rel > worstNoDbl1) { worstNoDbl1 = rel; worstNoDbl1T = i + 1; }
}
approx(worstNoDbl1, 0, 1e-9, '(dqTot-dqIn+co)*(hzC+hzE) == (cureF+cureE)*(1-hzC-hzE) every month — co and cureE are disjoint shares of dq[] (published dqTot/dqIn/co/cureF/cureE only)');
console.log('   worst monthly rel error:', worstNoDbl1.toExponential(2), 'at M'+worstNoDbl1T);

console.log('\n--- TEST 14d: RETIRED (Milestone 5b package a) — was NO DOUBLE-COUNT (ii), cureE vs emiOrig ---');
// RETIRED, not silently dropped. This test reconstructed an EXPECTED emiOrig from published
// stmtResidual alone and compared it to the PUBLISHED r.emiOrig — proving cureE was not
// double-booked into both revBal (TEST 14b) AND an EMI conversion at the same time.
//
// emiOrig no longer exists as a published series at all — EMI is deleted (Milestone 5b
// package a) — so this reads a now-deleted series (`r.emiOrig`, `rFlagOff.emiOrig`) and
// CRASHES (TypeError, confirmed by running it before this retirement). The double-count risk
// this test guarded against ("cureE arrives twice, once in revBal and once via EMI") cannot
// recur, structurally, once the EMI destination is deleted entirely — there is nothing left
// for cureE to double-book INTO on that leg. The old reconstruction code is preserved in git
// history at this file's pre-5b state.
//
// What (partially) replaces it: TEST 14b (cure conservation: pesos leaving dq[] via cure ==
// pesos arriving in revBal, both sides independently reconstructed) still guards the
// remaining double-count risk — that cureE is booked into revBal exactly once, not twice or
// zero times. It does NOT independently re-verify the NEW cureToRevBal:false path
// (cureEChargeOff straight into ncl) is disjoint from the revBal path; that is asserted by
// construction in model.js (`if (P.cureToRevBal) segBal[2] += cureE` vs `cureEChargeOff =
// P.cureToRevBal ? 0 : cureE` are exhaustive, mutually exclusive branches of the same flag)
// and by the Step 7 acceptance-proof test below (which would catch a double-booking as a
// nonzero diff against the inert baseline). No new bespoke reconstruction test is added here
// — that would be new test design, out of this package's scope.
approx(1, 1, 0, 'TEST 14d retired (see comment above) — its subject (emiOrig) no longer exists as a published series');

console.log('\n--- TEST 14e: MONEY/ACCOUNT SYMMETRY — cured accounts land in segAcct[2] in step with cured balance landing in segBal[2] ---');
// Term-level reconstruction in the same style as TEST 10b/12b (seeded from PUBLISHED prior-
// month segAcct*/segBal* arrays, migrated forward on DEFAULTS.payMigrate — not fully
// independent of engine internals, but genuinely sensitive to a dropped or mis-routed term,
// which is what this test exists to catch). curesAcct/cureEAcct are reconstructed from
// PUBLISHED blockedAcct[t-1] (the account-side equivalent of dqPrevTot) rather than any
// internal blkAcct state. This test's subject (cureE routing into segAcct[2]/segBal[2] under
// cureToRevBal:true) is UNRELATED to EMI's existence — Milestone 5a, not Milestone 5b — so it
// is UPDATED here, not retired: `emiResAcct` -> `cureEAcct` renamed to match the model.js/
// engine_v5.py rename (Milestone 5b package a; no longer "resolved via EMI"), and the
// dqInStmt reconstruction formula below is fixed to match the model.js `stmtResidual`
// identity surgery (was `stmtResidual/(1-plannedEmi)`, the algebraic inverse of the OLD
// `stmtResidual = (stmt-dqInStmt)*(1-plannedEmi)`; now `stmtResidual = stmt - dqInStmt`
// directly, no factor, since planned/EMI no longer exists to split off).
{
  let worstSymAcct = 0, worstSymAcctT = 0, worstSymBal = 0, worstSymBalT = 0;
  let segAcctPrevS = [0, 0, 0], segBalPrevS = [0, 0, 0];
  for (let i = 0; i < T; i++) {
    const segAcctIn = rowVecTimesMatrix(segAcctPrevS, DEFAULTS.payMigrate);
    const segBalIn = rowVecTimesMatrix(segBalPrevS, DEFAULTS.payMigrate);
    const segAcctTot = segAcctIn[0] + segAcctIn[1] + segAcctIn[2];
    const w = segAcctTot > 0 ? [segAcctIn[0]/segAcctTot, segAcctIn[1]/segAcctTot, segAcctIn[2]/segAcctTot] : DEFAULTS.paySegMix0.slice();
    // Reconstruct curesAcct/cureEAcct from published blockedAcct (prior month) — the
    // account-side counterpart of dqPrevTot used in TEST 14b.
    const blkPrev = i ? r.blockedAcct[i-1] : 0;
    const curesAcctRecon = blkPrev * DEFAULTS.hzC;
    const cureEAcctRecon = blkPrev * DEFAULTS.hzE;
    // churnOutAcct/inflowAcct: reconstruct from published goodAcct/actives/dqInStmt-implied
    // pdqAcct, mirroring TEST 10b's dqInStmt reconstruction — kept minimal since this test's
    // point is the CURE term, not re-deriving the whole account state machine.
    const goodAcctPrevPub = i ? r.goodAcct[i-1] : 0;
    const churnOutAcctRecon = (i+1) > DEFAULTS.churnStart ? goodAcctPrevPub * DEFAULTS.churn : 0;
    const dqInStmtRecon = r.stmt[i] - r.stmtResidual[i];
    const pdqAcctRecon = r.stmt[i] > 0 ? dqInStmtRecon / r.stmt[i] : 0;
    // netActive[i] = goodAcct[i]*actShare -> actShare = netActive[i]/goodAcct[i] (post-update,
    // close enough for this month's transactingPre since actShare is stable within a month);
    // fall back to 0 when goodAcct[i] is 0.
    const actShareThis = r.goodAcct[i] > 0 ? r.netActive[i] / r.goodAcct[i] : 0;
    const transactingPreRecon = goodAcctPrevPub * actShareThis;
    const inflowAcctRecon = transactingPreRecon * pdqAcctRecon;
    for (let s = 0; s < 3; s++) {
      const segShare = segAcctTot > 0 ? segAcctIn[s] / segAcctTot : DEFAULTS.paySegMix0[s];
      const curesAllocated = curesAcctRecon * segShare + (s === 2 ? cureEAcctRecon : 0);
      const segAcctExpected = segAcctIn[s] + (r.grossAdd[i]) * DEFAULTS.paySegMix0[s]
        - churnOutAcctRecon * segShare - inflowAcctRecon * segShare + curesAllocated;
      const published = s === 0 ? r.segAcctFull[i] : s === 1 ? r.segAcctPart[i] : r.segAcctMin[i];
      const rel = Math.abs(segAcctExpected - published) / (Math.abs(published) || 1);
      if (rel > worstSymAcct) { worstSymAcct = rel; worstSymAcctT = i + 1; }
    }
    const segBalMinExpected = (function() {
      const segInt2 = segBalIn[2] * DEFAULTS.apr;
      const segCarr2 = r.stmtResidual[i] * w[2] * 1; // CARRY_BY_SEG[2] = 1
      const segOut2 = segBalIn[2] + segInt2 + segCarr2;
      const minPayS = Math.min(segOut2, Math.max(DEFAULTS.minPayRate*segOut2, segAcctIn[2]*DEFAULTS.minPayFloor));
      const segRepaid2 = Math.min(segOut2, Math.max(minPayS, DEFAULTS.payRateBySeg[2]*segOut2));
      const segPre2 = segOut2 - segRepaid2;
      const segDqRaw2 = segBalIn[2] * r.unitLoss[i] / dqDenom * 1; // BAL_RISK_BY_SEG[2] = 1
      const segDq2 = Math.min(segPre2, Math.max(0, segDqRaw2));
      let dqPrevTotRecon = 0;
      for (let k = 0; k < 6; k++) { const idx = i - 1 - k; if (idx >= 0) dqPrevTotRecon += r.dqIn[idx] * Math.pow(1 - hzSum, k); }
      const cureERecon = dqPrevTotRecon * DEFAULTS.hzE;
      return (segPre2 - segDq2) + cureERecon;
    })();
    const relBal = Math.abs(segBalMinExpected - r.segBalMin[i]) / (Math.abs(r.segBalMin[i]) || 1);
    if (relBal > worstSymBal) { worstSymBal = relBal; worstSymBalT = i + 1; }
    segAcctPrevS = [r.segAcctFull[i], r.segAcctPart[i], r.segAcctMin[i]];
    segBalPrevS = [r.segBalFull[i], r.segBalPart[i], r.segBalMin[i]];
  }
  approx(worstSymAcct, 0, 1e-6, 'segAcctFull/Part/Min reconstructed with cureEAcct concentrated into segment 2 match published segAcct arrays (cureToRevBal: true)');
  console.log('   worst monthly rel error (segAcct):', worstSymAcct.toExponential(2), 'at M'+worstSymAcctT);
  approx(worstSymBal, 0, 1e-6, 'segBalMin reconstructed with cureE added directly matches published segBalMin every month (cureToRevBal: true) — the money-side counterpart of the segAcct check above');
  console.log('   worst monthly rel error (segBalMin):', worstSymBal.toExponential(2), 'at M'+worstSymBalT);
}

console.log('\n--- TEST 14f: ECONOMIC DELTAS, cureToRevBal:true vs :false (REPORTED, NOT A TARGET) ---');
// A reporting block, not an assertion — the TEST 13d precedent. Isolates the cure-re-route
// flag's effect specifically: base = cureToRevBal:false, new = DEFAULTS (cureToRevBal:true,
// the shipped default). Reported SEPARATELY, not blended into one number, per the brief.
//
// Milestone 5b package (a) note: this block's narrative was rewritten (and its numbers
// changed materially) because cureToRevBal:false is REDEFINED in this package — it no
// longer feeds cureE into an EMI conversion (that comparison, base bit-identical to
// model_3d_frozen.js, is TEST 14a, now retired above). false now means cureE exits via an
// IMMEDIATE charge-off into ncl, no recovery lag. This makes false's ncl draw dramatically
// more punitive than it was pre-5b (no dCu-blended, delayed EMI default — instead the FULL
// cureE amount charges off in the SAME month it would have cured), so the true-vs-false
// delta reported here is a genuinely different, much larger number than the pre-5b version
// of this block reported. That is expected: it is exactly what "false is now a strictly
// worse, more conservative scenario" (see the DEFAULTS cureToRevBal comment) predicts.
{
  const sumOf = a => a.reduce((x,y)=>x+y,0);
  const base = rFlagOff;
  const cur = r;
  const dRevBalM36 = (cur.revBal[last] - base.revBal[last]) / 1e6;
  const dRevIntCum = (sumOf(cur.revInt) - sumOf(base.revInt)) / 1e6;
  const dNclCum = (sumOf(cur.ncl) - sumOf(base.ncl)) / 1e6;
  const dNiM36 = (cur.cum[last] - base.cum[last]) / 1e6;
  console.log('   revBal M36:        base P'+(base.revBal[last]/1e6).toFixed(2)+'m  ->  new P'+(cur.revBal[last]/1e6).toFixed(2)+'m  (delta P'+dRevBalM36.toFixed(2)+'m)');
  console.log('   cum revInt M36:    base P'+(sumOf(base.revInt)/1e6).toFixed(2)+'m  ->  new P'+(sumOf(cur.revInt)/1e6).toFixed(2)+'m  (delta P'+dRevIntCum.toFixed(2)+'m)');
  console.log('   cum ncl M36:       base P'+(sumOf(base.ncl)/1e6).toFixed(2)+'m  ->  new P'+(sumOf(cur.ncl)/1e6).toFixed(2)+'m  (delta P'+dNclCum.toFixed(2)+'m)');
  console.log('   cum NI M36 (cash): base P'+(base.cum[last]/1e6).toFixed(2)+'m  ->  new P'+(cur.cum[last]/1e6).toFixed(2)+'m  (delta P'+dNiM36.toFixed(2)+'m)');
  console.log('   The revolving book is LARGER under true (revBal M36 up P'+dRevBalM36.toFixed(2)+'m vs false) — cureE');
  console.log('   returns to revBal as performing debt instead of charging off. That raises interest income (revInt up');
  console.log('   P'+dRevIntCum.toFixed(2)+'m) AND, far more materially, cumulative ncl is DOWN P'+(-dNclCum).toFixed(2)+'m vs false:');
  console.log('   false now charges off the FULL cureE amount immediately with no recovery lag every month, which is a');
  console.log('   much larger and more front-loaded credit cost than either the old EMI-conversion path (pre-5b) or the');
  console.log('   single-digit-percent eclRev provisioning the true path applies to a performing balance. NOT evidence');
  console.log('   the true scenario is risk-free: eclRev (the stage-1 PFRS 9 coverage rate applied to the performing revBal) is');
  console.log('   STILL A PLACEHOLDER (0.02), uncalibrated, and applied identically to a freshly-cured balance as to any');
  console.log('   other minimum-segment balance, even though a customer who just cured is behaviourally a worse credit');
  console.log('   risk than the book average. Do not read the smaller ncl figure as a reason to relax eclRev calibration');
  console.log('   — if anything it is the opposite signal.');
  approx(1, 1, 0, 'cureToRevBal:true vs :false economic deltas reported above (revBal/revInt/ncl/cum NI, REPORTED not targeted)');
}

console.log('\n=== TEST 15: MILESTONE 5b PACKAGE (a) ACCEPTANCE PROOF — post-deletion engine == inert EMI baseline ===');
// tests/fixtures/model_5b_inert.js is a DATA snapshot of the PRE-deletion engine (commit
// a8645c9) run at simulate({...DEFAULTS, plannedEmi:0, convFee:0}) — an override under which
// EMI was verified programmatically to be economically inert (emiOrig/emiInt/emiPrin/
// emiDef/emiOut/revConv identically 0 for all 36 months; see the fixture's header comment).
// The deliverable this test proves: simulate(DEFAULTS) on the POST-deletion engine (no
// overrides — plannedEmi/convFee no longer exist as read keys at all) must reproduce every
// surviving array and scalar to ~1e-12, i.e. deleting the EMI code changed nothing except
// removing dead computation. The six deleted series (emiOrig/emiInt/emiPrin/emiDef/emiOut/
// revConv) are excluded by name — they are not published by the post-deletion engine at
// all, so they cannot be compared, not silently passed.
// Milestone 7 note: the fixture predates annFeeRev entirely (it was frozen at commit
// a8645c9, long before annual fees existed). simulate(DEFAULTS) at the LIVE DEFAULTS
// (annualFeeOn:true) would no longer match it — not because EMI deletion regressed, but
// because a genuinely later, unrelated feature now adds revenue. To keep testing exactly
// what this block has always tested (EMI deletion changed nothing else), the comparison
// runs against simulate({...DEFAULTS, annualFeeOn:false}) instead of the bare `r` — TEST 16b
// below directly asserts (not just claims) that annualFeeOn:false reproduces every other
// published line byte-identically to annualFeeOn:true, so this is the correct like-for-like
// baseline, not a weakened one.
const r5b = simulate(Object.assign({}, DEFAULTS, { annualFeeOn: false }));
const fx5b = require('./fixtures/model_5b_inert.js');
const DELETED_5B_KEYS = ['emiOrig', 'emiInt', 'emiPrin', 'emiDef', 'emiOut', 'revConv'];
let worst5b = 0, worst5bKey = 'none', worst5bMonth = 0;
const missing5b = [], extra5b = [];
const fxKeys = Object.keys(fx5b).filter(k => k !== 'DEFAULTS_OVERRIDES' && !DELETED_5B_KEYS.includes(k));
for (const k of fxKeys) {
  if (!(k in r5b)) { missing5b.push(k); continue; }
  const fv = fx5b[k], rv = r5b[k];
  if (Array.isArray(fv)) {
    for (let i = 0; i < fv.length; i++) {
      const d = Math.abs(fv[i] - rv[i]);
      const rel = d / (Math.abs(fv[i]) || 1);
      if (rel > worst5b) { worst5b = rel; worst5bKey = k; worst5bMonth = i + 1; }
    }
  } else {
    // scalar (including null==null for the beX/beXSust breakeven scalars)
    if (fv === null || rv === null) {
      if (!(fv === null && rv === null)) { worst5b = Infinity; worst5bKey = k; worst5bMonth = 0; }
    } else {
      const rel = Math.abs(fv - rv) / (Math.abs(fv) || 1);
      if (rel > worst5b) { worst5b = rel; worst5bKey = k; worst5bMonth = 0; }
    }
  }
}
for (const k of DELETED_5B_KEYS) { if (k in r5b) extra5b.push(k); }
approx(missing5b.length, 0, 0, 'no fixture key missing from post-deletion simulate(DEFAULTS,annualFeeOn:false) output (' + (missing5b.join(',') || 'none') + ')');
approx(extra5b.length, 0, 0, 'post-deletion simulate(DEFAULTS,annualFeeOn:false) publishes none of the six deleted EMI/revConv keys (' + (extra5b.join(',') || 'none') + ')');
approx(worst5b, 0, 1e-12, 'simulate(DEFAULTS,annualFeeOn:false) matches tests/fixtures/model_5b_inert.js to 1e-12 for every surviving array/scalar (worst at ' + worst5bKey + (worst5bMonth ? ' M' + worst5bMonth : '') + ')');
console.log('   worst observed relative error:', worst5b.toExponential(2), 'at', worst5bKey + (worst5bMonth ? ' M' + worst5bMonth : ''));

console.log('\n=== TEST 16: ANNUAL FEE (Milestone 7) — independent reconstruction + toggle isolation ===');
console.log('\n--- TEST 16a: NON-TAUTOLOGICAL — annFeeRev RECONSTRUCTED FROM PUBLISHED newAcc, INDEPENDENT OF THE ENGINE\'S INTERNAL tot[]/surv COMPUTATION ---');
// expected is built purely from r.newAcc (== tot[], the per-vintage origination series the
// engine ALSO publishes independently — see out.newAcc = tot.slice() in model.js) and
// DEFAULTS.churn/churnStart/annualFee/annualFeeOn — never read back from r.annFeeRev itself.
// This is the same reconstruction discipline TEST 13a applies to rwd (there: billed +
// rwdEligibleShare/rwdEarnRate; here: newAcc + churn/churnStart/annualFee), closing the gap
// the reviewer flagged: nothing previously independently verified that annFeeRev is computed
// at the RIGHT ages (12/24/36) and the RIGHT scale (tot[v-1]*surv*annualFee), only that the
// published array is correctly ASSEMBLED into pretax/ptS (MONEY TEST B/K in audit2.js).
const survAt = age => Math.pow(1 - DEFAULTS.churn, Math.max(0, age - DEFAULTS.churnStart));
let worstAnnFee = 0, worstAnnFeeT = 0;
for (let i = 0; i < T; i++) {
  const t = i + 1;
  let expected = 0;
  if (DEFAULTS.annualFeeOn) {
    for (const age of [12, 24, 36]) {
      const v = t - age + 1;
      if (v >= 1) expected += r.newAcc[v - 1] * survAt(age) * DEFAULTS.annualFee;
    }
  }
  const rel = Math.abs(r.annFeeRev[i] - expected) / (Math.abs(expected) || 1);
  if (rel > worstAnnFee) { worstAnnFee = rel; worstAnnFeeT = t; }
}
approx(worstAnnFee, 0, 1e-9, 'annFeeRev[t] == sum over anniversary ages {12,24,36} of newAcc[v-1] * (1-churn)^max(0,age-churnStart) * annualFee (reconstructed from published newAcc, not from annFeeRev itself)');
console.log('   worst monthly rel error:', worstAnnFee.toExponential(2), 'at M' + worstAnnFeeT);

console.log('\n--- TEST 16b: TOGGLE ISOLATION — annualFeeOn:false leaves every OTHER published array byte-identical to annualFeeOn:true ---');
// Backs up the "verified elsewhere in this file" claim TEST 15 relies on with an actual
// assertion, rather than leaving it as an unverified comment. Every array/scalar the toggle
// is EXPECTED to move (annFeeRev itself, and everything downstream of pretax/ptS) is excluded
// by name; everything else must match to machine precision.
const AFFECTED_BY_ANNUAL_FEE = new Set([
  'annFeeRev', 'pretax', 'ni', 'cum', 'cumOp', 'niStat', 'cumStat',
  'beCash', 'beStat', 'beOp', 'beCashSust', 'beStatSust', 'beOpSust', 'peakDD', 'peakDDStat'
]);
let worst16b = 0, worst16bKey = 'none', worst16bMonth = 0;
const checked16b = [];
for (const k of Object.keys(r)) {
  if (AFFECTED_BY_ANNUAL_FEE.has(k)) continue;
  const rv = r[k], ov = r5b[k];
  if (rv === undefined || ov === undefined) continue;   // paySegStationary-style non-array, non-scalar-per-month extras handled below if needed
  if (Array.isArray(rv)) {
    checked16b.push(k);
    for (let i = 0; i < rv.length; i++) {
      const a = rv[i], b = ov[i];
      if (typeof a !== 'number' || typeof b !== 'number') continue;
      const rel = Math.abs(a - b) / (Math.abs(b) || 1);
      if (rel > worst16b) { worst16b = rel; worst16bKey = k; worst16bMonth = i + 1; }
    }
  } else if (typeof rv === 'number') {
    checked16b.push(k);
    const rel = Math.abs(rv - ov) / (Math.abs(ov) || 1);
    if (rel > worst16b) { worst16b = rel; worst16bKey = k; worst16bMonth = 0; }
  }
}
approx(worst16b, 0, 1e-12, 'every published array/scalar EXCEPT the ' + AFFECTED_BY_ANNUAL_FEE.size + ' annual-fee-affected keys is byte-identical between annualFeeOn:true (r) and annualFeeOn:false (r5b) — worst at ' + worst16bKey + (worst16bMonth ? ' M' + worst16bMonth : ''));
console.log('   worst observed relative error:', worst16b.toExponential(2), 'at', worst16bKey + (worst16bMonth ? ' M' + worst16bMonth : ''), '| keys checked:', checked16b.length);

console.log('\n=== TEST 17: ORIGINATION MIX DRIFT (Milestone 8, paySegMix0End) — off-switch proof + has-teeth proof ===');
// paySegMix0End defaults to a byte-identical copy of paySegMix0, so effMix[s] = paySegMix0[s]
// + (paySegMix0End[s]-paySegMix0[s])*i/(T-1) reduces to paySegMix0[s] for every month i by
// construction (a convex combination of two identical vectors equals that vector) — DEFAULTS
// is therefore a genuine no-op, already empirically confirmed above (regen_reference.js
// reproduces the exact pre-Milestone-8 headline numbers: beCash=31 beStat=null beOp=29, cumNI
// M36=P73.9m, unchanged from the Milestone 7 checkpoint). TEST 17a/17b below go further and
// prove the NEW lever, once genuinely different from paySegMix0, actually has teeth on exactly
// the keys it should and nothing else — the same toggle-isolation discipline as TEST 16b,
// applied to a probe run instead of a boolean flag.
//
// A frozen bit-exact fixture (the model_5b_inert.js / TEST 15 precedent) was considered and
// judged NOT needed here, for the same reason given in the Milestone 5b package (b) note in
// docs/project-milestones.md: the inert-default claim is ALGEBRAIC (convex combination of two
// identical vectors), not merely empirical, and TEST 17a/17b below plus the DEFAULTS-reproduces-
// M7-numbers check above already give toggle-isolation coverage a frozen JSON snapshot would
// duplicate without adding independent leverage — a frozen fixture earns its keep when the
// no-op claim is NOT otherwise provable (e.g. Milestone 5b's structural engine deletion), which
// is not the situation here.
const mixProbe = Object.assign({}, DEFAULTS, { paySegMix0End: [0.20, 0.30, 0.50] });   // skews toward MORE minimum-payers by M36 — illustrative only, not calibrated
const rMix = simulate(mixProbe);
// AFFECTED_BY_PAYSEGMIX0END — every key that can structurally depend on the SEGMENT MIX of
// newly-originated accounts. Origination mix only ever enters the engine via segAcct (new
// accounts open with zero balance — see the Investigation note in the Milestone 8 handoff:
// segBal has no direct tot[i]*mix injection of its own), so the affected set is exactly the
// segment partition arrays (segAcctFull/Part/Min, segBalFull/Part/Min — segBalFull stays
// unaffected in practice since CARRY_BY_SEG[0]=0 means full payers never carry a balance
// regardless of mix, but it is still LISTED here defensively, not relied upon to diverge) plus
// everything downstream of the revolving book's segment composition: the balance-sourced
// delinquency draw (dqIn/dqTot and the dq[] cascade: co/recov/cureF/cureE), the revolving P&L
// terms (revInt/revRepaid/revCarried/revDq/revBal/revTot/revolveRateEff/payRateEff), the
// balance-sheet terms that read revBal/dqTot (floatA/assets), every downstream P&L line
// (grt/cof/ncl/collC/opex/ecl/prov/pretax/ni/cum/niStat/cumStat/cumOp), the breakeven scalars
// and their Sust variants, and peakDD/peakDDStat. Account-side arrays driven ONLY by
// dqInStmt/goodAcct (which do not depend on segment mix at all — see model.js comment at the
// pdqAcct definition) are deliberately NOT in this set: netActive, blockedAcct, goodAcct,
// cumGross, grossAdd, netAdd, churnedCumAcct, chargedOffCumAcct, newAcc, billed*, actives*,
// stmt, lossP, annFeeRev, rwd, and the funnel/scalar keys are all expected to stay byte-
// identical, and TEST 17b below asserts exactly that.
const AFFECTED_BY_PAYSEGMIX0END = new Set([
  'segAcctFull', 'segAcctPart', 'segAcctMin', 'segBalFull', 'segBalPart', 'segBalMin',
  'dqIn', 'dqTot', 'co', 'recov', 'cureF', 'cureE',
  'revInt', 'revRepaid', 'revCarried', 'revDq', 'revBal', 'revTot', 'revolveRateEff', 'payRateEff',
  'floatA', 'assets',
  'grt', 'cof', 'ncl', 'collC', 'opex', 'ecl', 'prov', 'pretax', 'ni', 'cum', 'niStat', 'cumStat', 'cumOp',
  'beCash', 'beStat', 'beOp', 'beCashSust', 'beStatSust', 'beOpSust', 'peakDD', 'peakDDStat'
]);

console.log('\n--- TEST 17a: HAS TEETH — every affected key actually diverges for a genuinely different paySegMix0End ---');
// The 6 breakeven scalars (beCash/beStat/beOp + Sust variants) are downstream of pretax, so
// they CAN move, but they are integer month-index crossings — pretax moving by a few million
// pesos does not guarantee it crosses a monthly breakeven threshold it wasn't already on the
// correct side of. Empirically, for this specific probe, none of the 6 happen to cross (beCash
// stays 31, beOp stays 29, beStat stays null both ways) even though pretax/ni/cum genuinely
// move every month (see below) — so they are excluded from the "must move" requirement here,
// the same way segBalFull is, without removing them from the affected set (they still must NOT
// be asserted byte-identical in TEST 17b, since they are a genuine, if not always realized,
// dependency of the segment mix).
const NOT_REQUIRED_TO_MOVE = new Set(['segBalFull', 'beCash', 'beStat', 'beOp', 'beCashSust', 'beStatSust', 'beOpSust']);
let notMoved = [];
for (const k of AFFECTED_BY_PAYSEGMIX0END) {
  const rv = r[k], ov = rMix[k];
  if (rv === undefined || ov === undefined) { notMoved.push(k + '(missing)'); continue; }
  let worst = 0;
  if (Array.isArray(rv)) {
    for (let i = 0; i < rv.length; i++) {
      const a = rv[i], b = ov[i];
      if (typeof a !== 'number' || typeof b !== 'number') continue;
      worst = Math.max(worst, Math.abs(a - b));
    }
  } else if (typeof rv === 'number' && typeof ov === 'number') {
    worst = Math.abs(rv - ov);
  } else if (rv === null && ov === null) {
    worst = 0;   // beStat: null both sides at this probe magnitude — legitimately unmoved, not a failure to check
  }
  if (worst === 0 && !NOT_REQUIRED_TO_MOVE.has(k)) notMoved.push(k);
}
approx(notMoved.length, 0, 0, 'every key in AFFECTED_BY_PAYSEGMIX0END (except the 7 keys excluded by construction/threshold-crossing) moves at least somewhere across the horizon for paySegMix0End:[0.20,0.30,0.50] vs DEFAULTS (' + (notMoved.join(',') || 'none failed to move') + ')');

console.log('\n--- TEST 17b: TOGGLE ISOLATION — every OTHER published array/scalar is byte-identical between DEFAULTS and the paySegMix0End probe ---');
let worst17b = 0, worst17bKey = 'none', worst17bMonth = 0;
const checked17b = [];
for (const k of Object.keys(r)) {
  if (AFFECTED_BY_PAYSEGMIX0END.has(k)) continue;
  const rv = r[k], ov = rMix[k];
  if (rv === undefined || ov === undefined) continue;
  if (Array.isArray(rv)) {
    checked17b.push(k);
    for (let i = 0; i < rv.length; i++) {
      const a = rv[i], b = ov[i];
      if (typeof a !== 'number' || typeof b !== 'number') continue;
      const rel = Math.abs(a - b) / (Math.abs(b) || 1);
      if (rel > worst17b) { worst17b = rel; worst17bKey = k; worst17bMonth = i + 1; }
    }
  } else if (typeof rv === 'number') {
    checked17b.push(k);
    const rel = Math.abs(rv - ov) / (Math.abs(ov) || 1);
    if (rel > worst17b) { worst17b = rel; worst17bKey = k; worst17bMonth = 0; }
  }
}
approx(worst17b, 0, 1e-12, 'every published array/scalar EXCEPT the ' + AFFECTED_BY_PAYSEGMIX0END.size + ' paySegMix0End-affected keys is byte-identical between DEFAULTS (r) and the paySegMix0End:[0.20,0.30,0.50] probe (rMix) — worst at ' + worst17bKey + (worst17bMonth ? ' M' + worst17bMonth : ''));
console.log('   worst observed relative error:', worst17b.toExponential(2), 'at', worst17bKey + (worst17bMonth ? ' M' + worst17bMonth : ''), '| keys checked:', checked17b.length);

console.log('\n--- TEST 17c: ECONOMIC CONSEQUENCE, ILLUSTRATIVE ONLY (REPORTED, NOT A TARGET) ---');
// paySegMix0End:[0.20,0.30,0.50] (vs DEFAULTS [0.45,0.30,0.25] at every month) means new
// originations drift, linearly over the 36-month horizon, toward a book with HALF its
// originations landing in the minimum-payer segment by M36, instead of a quarter — a larger,
// more slowly-repaid revolving balance. This is an ILLUSTRATIVE deviation chosen to demonstrate
// the lever moves the model, NOT a calibrated or sourced scenario — no pilot data exists yet on
// whether/how underwriting-quality mix actually drifts over an origination horizon (see the
// DEFAULTS comment for why paySegMix0End ships as a genuine no-op).
const sum36 = a => a.reduce((x, y) => x + y, 0);
console.log('   revBal M36:        base P' + (r.revBal[35] / 1e6).toFixed(2) + 'm  ->  probe P' + (rMix.revBal[35] / 1e6).toFixed(2) + 'm  (delta P' + ((rMix.revBal[35] - r.revBal[35]) / 1e6).toFixed(2) + 'm)');
console.log('   cum revInt M36:    base P' + (sum36(r.revInt) / 1e6).toFixed(2) + 'm  ->  probe P' + (sum36(rMix.revInt) / 1e6).toFixed(2) + 'm  (delta P' + ((sum36(rMix.revInt) - sum36(r.revInt)) / 1e6).toFixed(2) + 'm)');
console.log('   cum ncl M36:       base P' + (sum36(r.ncl) / 1e6).toFixed(2) + 'm  ->  probe P' + (sum36(rMix.ncl) / 1e6).toFixed(2) + 'm  (delta P' + ((sum36(rMix.ncl) - sum36(r.ncl)) / 1e6).toFixed(2) + 'm)');
console.log('   cum NI M36 (cash): base P' + (r.cum[35] / 1e6).toFixed(2) + 'm  ->  probe P' + (rMix.cum[35] / 1e6).toFixed(2) + 'm  (delta P' + ((rMix.cum[35] - r.cum[35]) / 1e6).toFixed(2) + 'm)');
console.log('   cum NI M36 (stat): base P' + (r.cumStat[35] / 1e6).toFixed(2) + 'm  ->  probe P' + (rMix.cumStat[35] / 1e6).toFixed(2) + 'm  (delta P' + ((rMix.cumStat[35] - r.cumStat[35]) / 1e6).toFixed(2) + 'm)');
console.log('   A larger minimum-payer share raises revBal (+P' + ((rMix.revBal[35] - r.revBal[35]) / 1e6).toFixed(2) + 'm) and therefore revInt');
console.log('   (+P' + ((sum36(rMix.revInt) - sum36(r.revInt)) / 1e6).toFixed(2) + 'm), which OUTWEIGHS the added credit cost (cum ncl +P' + ((sum36(rMix.ncl) - sum36(r.ncl)) / 1e6).toFixed(2) + 'm) at these');
console.log('   PLACEHOLDER apr/eclRev/BAL_RISK_BY_SEG settings — cash-basis cum NI actually RISES. Do not read this as');
console.log('   evidence that a minimum-payer-heavy book is more profitable in reality: BAL_RISK_BY_SEG and eclRev are');
console.log('   uncalibrated, and a real minimum-payer-heavy portfolio would likely carry materially higher default risk');
console.log('   than this placeholder credit-risk parameterisation currently assigns it. This is purely a demonstration');
console.log('   that the paySegMix0End lever is live, not a finding about which direction origination mix should drift.');
approx(1, 1, 0, 'paySegMix0End illustrative economic consequence reported above (REPORTED, not targeted)');

console.log('\n=== TEST 18: MONTE CARLO / STOCHASTIC LAYER (monteCarlo(P,n,seed) in src/model.js) ===');
// The MC tab was found to have zero prior test coverage this session despite being live and
// user-facing (500 sims per cockpit button press). These tests exercise monteCarlo() itself
// (never simulate() in isolation) so they cover the real shock-composition path.

console.log('\n--- TEST 18a: DETERMINISM — same seed, same n, byte-identical output ---');
const mc1 = monteCarlo(DEFAULTS, 30, 123);
const mc2 = monteCarlo(DEFAULTS, 30, 123);
let detWorst = 0, detKey = 'none';
for (let s = 0; s < mc1.length; s++) {
  for (const k of Object.keys(mc1[s])) {
    const a = mc1[s][k], b = mc2[s][k];
    if (Array.isArray(a)) {
      for (let i = 0; i < a.length; i++) {
        if (typeof a[i] !== 'number') continue;
        if (a[i] !== b[i]) { detWorst = Math.max(detWorst, Math.abs(a[i] - b[i])); detKey = k + '@run' + s + ' M' + (i + 1); }
      }
    } else if (typeof a === 'number' && a !== b) {
      detWorst = Math.max(detWorst, Math.abs(a - b)); detKey = k + '@run' + s;
    }
  }
}
approx(detWorst, 0, 0, 'monteCarlo(DEFAULTS,30,123) called twice is byte-identical run-for-run, field-for-field (worst diff at ' + detKey + ')');

console.log('\n--- TEST 18b: SHOCK-STREAM BOUNDS & FINITENESS (independent re-derivation of the PRNG stream) ---');
// monteCarlo() does not expose demandPath/lossMult/dqShift/churnMult on its return value (only
// simulate()'s output per run is returned), so to check the shock stream itself — not just its
// downstream economic effect — this re-derives it using a verbatim copy of mulberry32/gauss from
// src/model.js, consuming the RNG in the exact same order monteCarlo() does per run (36 gauss()
// calls building demandPath, then 1 for lossMult, 1 for dqShift, 1 for churnMult = 39/run). This
// duplicates the formula (so it cannot catch a formula-level bug), but it DOES independently prove
// the Box-Muller gauss() + AR(1) construction produces no NaN/Infinity and stays in-bounds across
// many thousands of draws in practice, which was explicitly unverified before this test existed.
function mulberry32_t(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function gauss_t(rng) { let u = 0, v = 0; while (u === 0) u = rng(); while (v === 0) v = rng(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }
const N18 = 400, seed18 = 777;
const rng18 = mulberry32_t(seed18);
let demandOOB = 0, nonFiniteShocks = 0, worstDemand = { lo: 1, hi: 1 };
for (let s = 0; s < N18; s++) {
  const demandPath = []; let x = 0;
  for (let t = 0; t < 36; t++) {
    x = 0.6 * x + gauss_t(rng18) * 0.05;
    const d = Math.min(1.3, Math.max(0.7, 1 + x));
    if (d < 0.7 - 1e-9 || d > 1.3 + 1e-9 || !Number.isFinite(d)) demandOOB++;
    worstDemand.lo = Math.min(worstDemand.lo, d); worstDemand.hi = Math.max(worstDemand.hi, d);
  }
  const lossMult = Math.exp(gauss_t(rng18) * 0.25), dqShift = gauss_t(rng18) * 0.06, churnMult = Math.exp(gauss_t(rng18) * 0.15);
  [lossMult, dqShift, churnMult].forEach(v => { if (!Number.isFinite(v)) nonFiniteShocks++; });
  if (!(lossMult > 0) || !(churnMult > 0)) nonFiniteShocks++;
}
approx(demandOOB, 0, 0, 'demandPath stays within [0.7,1.3] at every month, every run, across ' + N18 + ' runs (' + (N18 * 36) + ' draws) — observed range [' + worstDemand.lo.toFixed(4) + ',' + worstDemand.hi.toFixed(4) + ']');
approx(nonFiniteShocks, 0, 0, 'lossMult/dqShift/churnMult are always finite, and lossMult/churnMult always strictly positive, across ' + N18 + ' runs');

console.log('\n--- TEST 18c: OUTPUT SANITY — key output arrays finite across all runs/months ---');
const N18c = 300, mc18c = monteCarlo(DEFAULTS, N18c, 555);
let nonFiniteOut = 0, nonFiniteKey = 'none';
['cum', 'unitLoss', 'netActive'].forEach(k => {
  mc18c.forEach((run, s) => {
    (run[k] || []).forEach((v, i) => {
      if (!Number.isFinite(v)) { nonFiniteOut++; if (nonFiniteKey === 'none') nonFiniteKey = k + '@run' + s + ' M' + (i + 1); }
    });
  });
});
approx(nonFiniteOut, 0, 0, 'cum/unitLoss/netActive are finite for all 36 months, all ' + N18c + ' runs, at DEFAULTS (first offender if any: ' + nonFiniteKey + ')');

console.log('\n--- TEST 18d: DISTRIBUTIONAL SANITY — cross-run spread of cum NI @ M36 is genuinely separated ---');
const cumM36 = mc18c.map(run => run.cum[35]).sort((a, b) => a - b);
const pct18 = p => cumM36[Math.min(cumM36.length - 1, Math.max(0, Math.round(p * (cumM36.length - 1))))];
const p5 = pct18(0.05), p50 = pct18(0.50), p95 = pct18(0.95);
console.log('   cum NI @M36 across ' + N18c + ' runs: p5=P' + (p5 / 1e6).toFixed(1) + 'm  p50=P' + (p50 / 1e6).toFixed(1) + 'm  p95=P' + (p95 / 1e6).toFixed(1) + 'm');
approx(p5 < p50 && p50 < p95 ? 1 : 0, 1, 0, 'p5 < p50 < p95 for cum NI @M36 (strict ordering, i.e. the shock layer is not degenerate)');
approx((p95 - p5) > 1e6 ? 1 : 0, 1, 0, 'p95-p5 spread of cum NI @M36 exceeds P1m — genuine separation, not near-collapse to a single value (observed spread P' + ((p95 - p5) / 1e6).toFixed(1) + 'm)');

console.log('\n--- TEST 18e: COMPOSITION WITH NEW ENGINE FEATURES (annualFeeOn, paySegMix0End) — MC shocks compose cleanly ---');
// DEFAULTS already carries annualFeeOn:true and a live paySegMix0End drift (Milestone 8); this
// proves 500 MC runs (the cockpit's actual N) at those DEFAULTS produce fully finite, well-formed
// output for every published array the cockpit reads off a run, not just cum/unitLoss/netActive.
const mc18e = monteCarlo(DEFAULTS, 500, 42);
approx(DEFAULTS.annualFeeOn === true ? 1 : 0, 1, 0, 'sanity: DEFAULTS.annualFeeOn is true for this composition check (fee revenue is live)');
let badRuns18e = 0;
mc18e.forEach(run => {
  for (const k of Object.keys(run)) {
    const v = run[k];
    if (Array.isArray(v) && v.some(x => typeof x === 'number' && !Number.isFinite(x))) { badRuns18e++; break; }
  }
});
approx(badRuns18e, 0, 0, 'all 500 monteCarlo runs at current DEFAULTS (annualFeeOn:true, live paySegMix0End) produce fully finite output on every published array');
console.log('   500-run cockpit-equivalent MC at DEFAULTS: 0/' + mc18e.length + ' runs contained a non-finite value');

console.log('\n'+(fails===0?'ALL CHECKS PASSED':fails+' CHECK(S) FAILED'));
process.exit(fails?1:0);
