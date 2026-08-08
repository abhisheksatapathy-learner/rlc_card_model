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
// Milestone 3b moves cum NI M36 from -P422.91m (3a) to -P513.53m: a -P90.63m swing.
// Reconciled line by line against the 3a engine at b360ee6, cumulative over 36 months:
//   opex   +P62.93m  entirely collections cost (collC), scaled by a larger dqTot
//   ncl    +P61.64m  the revolving book now carries credit cost; 3a charged it nothing
//   revTot -P38.68m  revInt -P56.37m (revDq drains the balance), net of convFee/emiInt gains
//   cof    -P70.69m  the float rework moved funding cost DOWN, not up: floatA funds only the
//                    transactor leg now, not the whole statement, so assets shrink
//   grt    -P1.93m   gross receipts tax follows revTot
//   fraud   P0.00m   unchanged
// Reconciliation: -38.68 (revTot) +1.93 (grt) +70.69 (cof) -61.64 (ncl) -62.93 (opex) = -90.63.
// Opex is the largest single driver of the increase; the float rework is the largest OFFSET.
// The direction is correct — 3a's coFromRev proxy booked no P&L cost for the revolving book
// at all, which was the bug (see CLAUDE.md Milestone 3b state). Assert the new number
// honestly rather than patch it to a preferred figure.
approx(r.beCash===null?1:0,1,0,'no cash breakeven inside 36 months (beCash='+r.beCash+')');
approx(r.beStat===null?1:0,1,0,'no statutory breakeven inside 36 months (beStat='+r.beStat+')');
approx(r.beOp===null?1:0,1,0,'no operating breakeven inside 36 months (beOp='+r.beOp+')');
approx(r.cum[last]/1e6,-513.53,0.001,'cumulative NI M36 ~ -P514m (balance-driven credit cost narrows 3a\'s interest-income gain)');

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
// The roll-forward above verifies assembly. These two assertions pin revDq and the
// statement-sourced remainder to their INDEPENDENT engine definitions, so a mis-scaled
// revDq — money that leaves revBal at a different rate from the rate at which it enters
// dq[], i.e. the double-count — fails here even though the roll-forward still balances.
//
// Reconstructed from the PUBLISHED r.unitLoss array, not from r.lossP/r.billed. model.js
// sets  out.unitLoss[i] = billed > 0 ? lossP / billed : 0,  which is the same expression,
// same billed>0 guard, as the engine's internal lossRateT — the rate it actually applies to
// the opening balance — with the timed-shock multiplier already folded into lossP. So
// r.unitLoss IS lossRateT: this is an exact reconstruction, not an approximation. Deriving
// the rate from r.lossP/r.billed instead would re-implement the guard rather than check it.
//
// Engine (model.js, Milestone 3b block):
//   lossPBal = opening * lossRateT;  dqInBal = lossPBal / dqDenom;
//   revDq    = Math.min(revBalPre, Math.max(0, dqInBal));
// `opening` is the PRIOR month's closing revBal (0 in month 1), the same convention prevBal
// uses above. revBalPre is the engine's outstanding-minus-repaid, rebuilt here from published
// terms as revBal[t-1] + revInt + revCarried - revRepaid — which does NOT involve revDq, so
// the clamp is reconstructed independently of the quantity under test. The min/max nesting
// and ordering below mirror the engine exactly. dqShiftMult is deliberately not modelled: it
// is 1 + (sh.dqShift||0) and sh.dqShift exists only in the optional shocks argument, which
// simulate(DEFAULTS) never passes (TEST 9 asserts that).
const dqDenom=(1-DEFAULTS.phiC-DEFAULTS.phiE)+DEFAULTS.phiE*DEFAULTS.dCu;
let worstDqBal=0,worstDqBalT=0,clampBinds=0;
for(let i=0;i<T;i++){
  const prevBal=i?r.revBal[i-1]:0;
  const revBalPre=prevBal+r.revInt[i]+r.revCarried[i]-r.revRepaid[i];
  const dqInBal=prevBal*r.unitLoss[i]/dqDenom;
  const expected=Math.min(revBalPre,Math.max(0,dqInBal));
  if(Math.abs(expected-dqInBal)>1e-9*(Math.abs(dqInBal)||1)) clampBinds++;
  const rel=Math.abs(r.revDq[i]-expected)/(Math.abs(expected)||1);
  if(rel>worstDqBal){worstDqBal=rel;worstDqBalT=i+1;}
}
approx(worstDqBal,0,1e-12,'revDq[t] == min(revBalPre, max(0, revBal[t-1]*unitLoss[t]/dqDenom)) every month');
console.log('   worst monthly rel error:',worstDqBal.toExponential(2),'at M'+worstDqBalT,'| revBalPre clamp binds in',clampBinds,'of',T,'months');

// Complement, bracketing dqIn from the other side: whatever dqIn books BEYOND revDq must be
// exactly the statement-sourced inflow lossP/dqDenom. Under-booking revDq leaves the same
// peso inside revBal while its delinquency already sits in dq[]; that surfaces here as a
// statement-sourced remainder that is too large. Holds while the clamp above does not bind
// (clampBinds == 0); if it ever binds, revDq is legitimately short of dqInBal and this
// assertion moves with it — read the clamp counter above before diagnosing a failure here.
let worstDqStmt=0,worstDqStmtT=0;
for(let i=0;i<T;i++){
  const expected=r.lossP[i]/dqDenom;
  const rel=Math.abs((r.dqIn[i]-r.revDq[i])-expected)/(Math.abs(expected)||1);
  if(rel>worstDqStmt){worstDqStmt=rel;worstDqStmtT=i+1;}
}
approx(worstDqStmt,0,1e-12,'dqIn[t] - revDq[t] == lossP[t]/dqDenom (statement-sourced inflow) every month');
console.log('   worst monthly rel error:',worstDqStmt.toExponential(2),'at M'+worstDqStmtT);

let negBal=false; for(let i=0;i<T;i++) if(r.revBal[i]<-1e-6) negBal=true;
approx(negBal?0:1,1,0,'revBal >= 0 every month');
let overRepaid=false;
for(let i=0;i<T;i++){
  const prevBal=i?r.revBal[i-1]:0;
  if(r.revRepaid[i]>prevBal+r.revInt[i]+r.revCarried[i]+1e-9) overRepaid=true;
}
approx(overRepaid?0:1,1,0,'revRepaid never exceeds outstanding every month');

// Minimum payment must be genuinely respected: repaid >= min(outstanding, max(minPayRate*outstanding, revolverAccts*minPayFloor)).
// revolverAccts (Milestone 3b, item 5) is now the OPENING (prior month's closing) goodAcct *
// revolveRate, not actives * revolveRate — actives is only the transacting share and
// undercounts accounts that carry a balance without transacting this month. r.goodAcct[i]
// is the CLOSING value for month i (=t), so the opening value for month t is r.goodAcct[i-1]
// (0 for month 1), the same convention used for prevBal above.
let minPayViol=false;
for(let i=0;i<T;i++){
  const prevBal=i?r.revBal[i-1]:0;
  const outstanding=prevBal+r.revInt[i]+r.revCarried[i];
  const goodAcctOpen=i?r.goodAcct[i-1]:0;
  const revolverAccts=goodAcctOpen*DEFAULTS.revolveRate;
  const minPay=Math.min(outstanding,Math.max(DEFAULTS.minPayRate*outstanding,revolverAccts*DEFAULTS.minPayFloor));
  if(r.revRepaid[i]<minPay-1e-6) minPayViol=true;
}
approx(minPayViol?0:1,1,0,'minimum payment respected every month (revRepaid >= minPay)');

approx(DEFAULTS.apr<=DEFAULTS.aprCap?1:0,1,0,'apr <= aprCap (BSP Circular 1165 ceiling: 3%/month, 36%/year)');

console.log('\n=== TEST 11: CREDIT COST RESPONDS TO THE REVOLVING BOOK (Milestone 3b) ===');
// Regression gate for the 3b fix. BEFORE a71c869, P&L credit cost was founded on billed
// statement volume ALONE, so cumulative NCL was frozen bit-identical at ~P147.38m for EVERY
// value of payRate and revolveRate — the revolving book was carried at zero credit cost.
// These three assertions fail on that pre-fix engine and pass on the current one.
//
// NOTE ON payRate SEMANTICS (do not "fix" this by adding low points): payRate:0 does NOT mean
// "nobody repays". model.js floors repayment at the BSP regulatory minimum —
//   repaid = max(minPay, payRate*outstanding), minPay >= minPayRate*outstanding, minPayRate=0.05
// so every payRate <= 0.05 collapses onto the SAME minimum-payer book and yields an IDENTICAL
// NCL (verified: payRate 0 and payRate 0.05 both give P325.146m). Strict monotonicity therefore
// only holds for points above the floor, plus payRate:0 standing in for the floor itself. Every
// grid point below is either 0 or > 0.05 for exactly this reason. This section deliberately
// asserts NOTHING about payRate:0 profitability — a minimum-payer book being more profitable at
// the 36% APR ceiling is correct card economics, not a defect.
const sumOf=a=>a.reduce((x,y)=>x+y,0);
const nclAt=o=>sumOf(simulate(Object.assign({},DEFAULTS,o)).ncl);

// --- A. cumulative NCL strictly decreasing in payRate, across ALL adjacent pairs ---
// Seven points spanning the range, not just the endpoints: a bug that is monotone at the ends
// but wrong in the middle must fail here.
const payPts=[0,0.07,0.14,0.28,0.50,0.70,0.90];
const nclByPay=payPts.map(p=>nclAt({payRate:p}));
console.log('   cum NCL (P m) by payRate:',payPts.map((p,i)=>p+'->'+(nclByPay[i]/1e6).toFixed(2)).join('  '));
let monoPay=true,badPair='none';
for(let i=1;i<payPts.length;i++){
  if(!(nclByPay[i]<nclByPay[i-1])){monoPay=false;badPair='payRate '+payPts[i-1]+'->'+payPts[i];break;}
}
approx(monoPay?1:0,1,0,'cum NCL strictly decreasing across all '+(payPts.length-1)+' adjacent payRate pairs (first violation: '+badPair+')');
// Material margin, not rounding noise: actual ratio is ~2.16x, gate set conservatively at 1.5x.
const payRatio=nclByPay[0]/nclByPay[nclByPay.length-1];
console.log('   NCL ratio payRate 0 / payRate 0.90:',payRatio.toFixed(3)+'x (gate: >= 1.5x)');
approx(payRatio>=1.5?1:0,1,0,'cum NCL at payRate 0 exceeds payRate 0.90 by >= 1.5x (actual '+payRatio.toFixed(3)+'x)');

// --- B. higher revolveRate raises BOTH interest income AND credit cost ---
// Interest alone rising was the PRE-FIX behaviour (3a added revInt but charged the balance
// nothing). The load-bearing half of this assertion is that ncl moves too.
const rLo=simulate(Object.assign({},DEFAULTS,{revolveRate:0.20}));
const rHi=simulate(Object.assign({},DEFAULTS,{revolveRate:0.60}));
const intLo=sumOf(rLo.revInt),intHi=sumOf(rHi.revInt);
const nclLo=sumOf(rLo.ncl),nclHi=sumOf(rHi.ncl);
console.log('   revolveRate 0.20 -> revInt P'+(intLo/1e6).toFixed(2)+'m, ncl P'+(nclLo/1e6).toFixed(2)+'m');
console.log('   revolveRate 0.60 -> revInt P'+(intHi/1e6).toFixed(2)+'m, ncl P'+(nclHi/1e6).toFixed(2)+'m');
approx(intHi>intLo?1:0,1,0,'cum interest income strictly higher at revolveRate 0.60 than 0.20');
approx(nclHi>nclLo?1:0,1,0,'cum credit cost strictly higher at revolveRate 0.60 than 0.20 (pre-fix this was FLAT)');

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

console.log('\n'+(fails===0?'ALL CHECKS PASSED':fails+' CHECK(S) FAILED'));
process.exit(fails?1:0);
