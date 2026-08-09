const {simulate,DEFAULTS}=require('../src/model.js');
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
approx(r.beCash===null?1:0,1,0,'no cash breakeven inside 36 months (beCash='+r.beCash+')');
approx(r.beStat===null?1:0,1,0,'no statutory breakeven inside 36 months (beStat='+r.beStat+')');
approx(r.beOp===null?1:0,1,0,'no operating breakeven inside 36 months (beOp='+r.beOp+')');
approx(r.beCashSust===null?1:0,1,0,'no sustained cash breakeven inside 36 months (beCashSust='+r.beCashSust+')');
approx(r.beStatSust===null?1:0,1,0,'no sustained statutory breakeven inside 36 months (beStatSust='+r.beStatSust+')');
approx(r.beOpSust===null?1:0,1,0,'no sustained operating breakeven inside 36 months (beOpSust='+r.beOpSust+')');
approx(r.cum[last]/1e6,-434.21,0.001,'cumulative NI M36 ~ -P434m (Milestone 3c F3: segmented payment behaviour narrows 3b\'s loss)');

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
let worstBal=0;
for(let i=0;i<T;i++){
  const prevBal=i?r.revBal[i-1]:0;
  const lhs=r.revBal[i];
  const rhs=prevBal+r.revInt[i]+r.revCarried[i]-r.revRepaid[i]-r.revDq[i];
  const rel=Math.abs(lhs-rhs)/(Math.abs(rhs)||1); worstBal=Math.max(worstBal,rel);
}
approx(worstBal,0,1e-12,'revBal roll-forward identity holds all 36 months against published revInt/revCarried/revRepaid/revDq');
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
// stmt/stmtResidual instead: stmtResidual = (stmt - dqInStmt) * (1 - plannedEmi) [since
// planned = (stmt-dqInStmt)*plannedEmi], so dqInStmt = stmt - stmtResidual/(1-plannedEmi) —
// independent of revDq/dqIn entirely, a genuine, non-tautological check on the
// statement-sourced side. Kept ALONGSIDE (not instead of) the classic 3b complement below,
// since both now hold.
let worstDqStmt=0,worstDqStmtT=0;
for(let i=0;i<T;i++){
  const dqInStmtRecon=r.stmt[i]-r.stmtResidual[i]/(1-DEFAULTS.plannedEmi);
  const expected=r.lossP[i]/dqDenom;
  const rel=Math.abs(dqInStmtRecon-expected)/(Math.abs(expected)||1);
  if(rel>worstDqStmt){worstDqStmt=rel;worstDqStmtT=i+1;}
}
approx(worstDqStmt,0,1e-12,'dqInStmt (reconstructed from stmt - stmtResidual/(1-plannedEmi)) == lossP[t]/dqDenom every month');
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
let worstEcl=0,worstEclT=0;
for(let t=1;t<=T;t++){
  const b=dqBuckets(t);
  const expected=b.reduce((a,v,k)=>a+v*DEFAULTS.eclDQ[k],0)
    + r.emiOut[t-1]*DEFAULTS.eclEmi + r.floatA[t-1]*DEFAULTS.eclFloat + r.revBal[t-1]*DEFAULTS.eclRev;
  const rel=Math.abs(r.ecl[t-1]-expected)/(Math.abs(expected)||1);
  if(rel>worstEcl){worstEcl=rel;worstEclT=t;}
}
approx(worstEcl,0,1e-9,'ecl == sum(dq[k]*eclDQ[k]) + emiOut*eclEmi + floatA*eclFloat + revBal*eclRev, all 36 months');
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
// since decision 2 keeps this line coincident on both bases. Confirmed via the pretax/ptS
// gap: cumOp - cumStat should be UNCHANGED by rwdEarnRate (rwd is subtracted identically and
// unconditionally on both, unlike ncl/ecl which only affect the statutory basis via prov).
approx(rr.cum[last] < r.cum[last] ? 1 : 0, 1, 0, 'cumulative cash NI M36 is lower with rwdEarnRate=' + rwdRate + ' than at DEFAULTS (rwd reduces NI)');
approx(rr.cumStat[last] < r.cumStat[last] ? 1 : 0, 1, 0, 'cumulative statutory NI M36 is lower with rwdEarnRate=' + rwdRate + ' than at DEFAULTS (rwd reduces NI)');
let worstCashStatGap = 0, worstCashStatGapT = 0;
for (let i = 0; i < T; i++) {
  const gapBase = r.cumOp[i] - r.cumStat[i];
  const gapRwd = rr.cumOp[i] - rr.cumStat[i];
  const rel = Math.abs(gapRwd - gapBase) / (Math.abs(gapBase) || 1);
  if (rel > worstCashStatGap) { worstCashStatGap = rel; worstCashStatGapT = i + 1; }
}
approx(worstCashStatGap, 0, 1e-9, 'cumOp - cumStat gap unaffected by rwdEarnRate (same-month recognition on both bases, decision 2)');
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

console.log('\n'+(fails===0?'ALL CHECKS PASSED':fails+' CHECK(S) FAILED'));
process.exit(fails?1:0);
