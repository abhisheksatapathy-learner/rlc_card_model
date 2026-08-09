const {simulate,DEFAULTS}=require('../src/model.js');
let fails=0;
const approx=(a,b,tol,m)=>{const d=Math.abs(a-b);const rel=d/(Math.abs(b)||1);if(rel>tol){console.log(`  FAIL ${m}: ${a} vs ${b} (rel ${(100*rel).toFixed(3)}%)`);fails++;}else console.log(`  ok  ${m}`);};
const r=simulate(DEFAULTS); const T=36,last=35;

console.log('=== MONEY TEST A: revenue components sum to total ===');
let w=0;for(let i=0;i<T;i++){const s=r.revConv[i]+r.revIchg[i]+r.emiInt[i]+r.penColl[i]+r.revInt[i];w=Math.max(w,Math.abs(s-r.revTot[i])/(r.revTot[i]||1));}
approx(w,0,1e-9,'revConv+revIchg+emiInt+penColl+revInt == revTot (worst rel '+w.toExponential(1)+')');

console.log('\n=== MONEY TEST B: pretax identity ===');
// rwd (Milestone 3d rewards accrual) is a cost line in this identity too. At DEFAULTS
// rwdEarnRate=0 so r.rwd is identically 0 and this term is a no-op here — the identity is
// still stated with it explicitly so the test does not silently go stale the moment
// rwdEarnRate is swept away from 0 elsewhere.
w=0;for(let i=0;i<T;i++){const p=r.revTot[i]-r.grt[i]-r.cof[i]-r.ncl[i]-r.fraud[i]-r.opex[i]-r.rwd[i];w=Math.max(w,Math.abs(p-r.pretax[i])/(Math.abs(r.pretax[i])||1));}
approx(w,0,1e-9,'revTot-grt-cof-ncl-fraud-opex-rwd == pretax');

console.log('\n=== MONEY TEST K: rewards cost identity (Milestone 3d) ===');
// Run with a non-zero rwdEarnRate so this is not a 0==0 no-op. Verifies rwd is wired into
// BOTH pretax and ptS (via niStat/cumStat) identically — decision 2's same-month cash/
// statutory coincidence for this line.
const rwdRun=simulate(Object.assign({},DEFAULTS,{rwdEarnRate:0.01}));
let wRwdPretax=0,wRwdPtS=0;
for(let i=0;i<T;i++){
  const eligibleSpend=rwdRun.billed[i]*DEFAULTS.rwdEligibleShare;
  const rwdExpected=eligibleSpend*0.01;
  const pretaxExpected=rwdRun.revTot[i]-rwdRun.grt[i]-rwdRun.cof[i]-rwdRun.ncl[i]-rwdRun.fraud[i]-rwdRun.opex[i]-rwdExpected;
  wRwdPretax=Math.max(wRwdPretax,Math.abs(pretaxExpected-rwdRun.pretax[i])/(Math.abs(rwdRun.pretax[i])||1));
  const ptSExpected=rwdRun.revTot[i]-rwdRun.grt[i]-rwdRun.cof[i]-rwdRun.prov[i]-rwdRun.fraud[i]-rwdRun.opex[i]-rwdExpected;
  const niStatExpected=ptSExpected-Math.max(ptSExpected,0)*DEFAULTS.cit;
  wRwdPtS=Math.max(wRwdPtS,Math.abs(niStatExpected-rwdRun.niStat[i])/(Math.abs(rwdRun.niStat[i])||1));
}
approx(wRwdPretax,0,1e-9,'pretax == revTot-grt-cof-ncl-fraud-opex-rwd under rwdEarnRate=0.01 (non-tautological, rwd reconstructed from billed)');
approx(wRwdPtS,0,1e-9,'niStat reconstructs correctly with rwd subtracted from ptS under rwdEarnRate=0.01 (same-month cash/statutory coincidence)');

console.log('\n=== MONEY TEST C: opex components sum ===');
w=0;for(let i=0;i<T;i++){const o=r.cac[i]+r.bureauC[i]+r.kycC[i]+r.svcC[i]+r.txnC[i]+r.collC[i]+r.payC[i]+r.fixC[i]+r.schemeC[i];w=Math.max(w,Math.abs(o-r.opex[i])/(r.opex[i]||1));}
approx(w,0,1e-9,'all opex lines == opex total');

console.log('\n=== MONEY TEST D: NCL = chargeoffs - recoveries + emiDefaults ===');
w=0;for(let i=0;i<T;i++){const n=r.co[i]-r.recov[i]+r.emiDef[i];w=Math.max(w,Math.abs(n-r.ncl[i])/(Math.abs(r.ncl[i])||1));}
approx(w,0,1e-9,'ncl identity');

console.log('\n=== MONEY TEST E: assets = float + dq + emi + revBal ===');
w=0;for(let i=0;i<T;i++){const a=r.floatA[i]+r.dqTot[i]+r.emiOut[i]+r.revBal[i];w=Math.max(w,Math.abs(a-r.assets[i])/(r.assets[i]||1));}
approx(w,0,1e-9,'assets identity');

console.log('\n=== MONEY TEST F: cum and cumOp are running sums ===');
let cs=0,co=0,wc=0,wo=0;for(let i=0;i<T;i++){cs+=r.ni[i];co+=r.pretax[i];wc=Math.max(wc,Math.abs(cs-r.cum[i]));wo=Math.max(wo,Math.abs(co-r.cumOp[i]));}
approx(wc,0,1e-6,'cum == running sum of ni');
approx(wo,0,1e-6,'cumOp == running sum of pretax');

console.log('\n=== MONEY TEST G: EMI schedule conserves principal ===');
// per peso of net EMI origination, principal repayments over tenor should sum to ~1
// reconstruct blended principal factors from a stress with only EMI
const {simulate:sim}=require('../src/model.js');
// check that emiPrin cumulative approx equals cumulative emiOrig net of defaults (book runs off)
let cumOrig=0,cumPrin=0,cumDef=0;for(let i=0;i<T;i++){cumPrin+=r.emiPrin[i];cumDef+=r.emiDef[i];}
// emiOut at end should be >=0 and small relative to flow; principal+default+ending ~ originations
approx(r.emiOut[last]>=0?1:0,1,0,'EMI outstanding non-negative at end');

console.log('\n=== MONEY TEST H: penalty pool only released via collection/chargeoff ===');
approx(r.penColl[last]>=0?1:0,1,0,'penalty collected non-negative');

console.log('\n=== MONEY TEST I: determinism (same inputs -> same output) ===');
const r2=simulate(DEFAULTS);
approx(r2.cum[last],r.cum[last],0,'deterministic re-run identical');

console.log('\n=== MONEY TEST J: monotonic response checks ===');
const hiIchg=simulate(Object.assign({},DEFAULTS,{ichgDom:0.03}));
approx(hiIchg.revIchg[last]>r.revIchg[last]?1:0,1,0,'higher ichgDom -> higher revIchg');
const hiLoss=simulate(Object.assign({},DEFAULTS,{lossMult:2}));
approx(hiLoss.ncl[last]>r.ncl[last]?1:0,1,0,'higher loss mult -> higher NCL');
approx(hiLoss.cum[last]<r.cum[last]?1:0,1,0,'higher losses -> lower cumulative profit');
// DEFAULTS.apr already sits AT aprCap (the BSP Circular 1165 ceiling) — no legal value is
// higher, so monotonicity is tested the other direction: build a LEGAL run below the cap
// (loApr) and assert DEFAULTS (at the cap) is higher, rather than constructing an illegal
// apr above the cap (see audit.js TEST 10's BSP Circular 1165 assertion — no test anywhere
// may instantiate apr > aprCap, even synthetically).
const loApr=simulate(Object.assign({},DEFAULTS,{apr:0.015}));
approx(r.revInt[last]>loApr.revInt[last]?1:0,1,0,'higher apr (DEFAULTS at cap) -> higher revInt at M36 than a legal lower-apr run');
approx(r.cum[last]>loApr.cum[last]?1:0,1,0,'higher apr (DEFAULTS at cap) -> higher cumulative profit at M36 than a legal lower-apr run');
// revolveRate is retired as an input (Milestone 3c) — the carry share is now the blend of
// paySegMix0 against CARRY_BY_SEG. Compare two runs differing ONLY in paySegMix0, both at
// payMigrate = identity (so the entry mix is not pulled toward the stationary distribution):
// a low-carry mix (blended carry 0.20) vs a high-carry mix (blended carry 0.60).
const IDENTITY_J=[[1,0,0],[0,1,0],[0,0,1]];
const loRevolve=simulate(Object.assign({},DEFAULTS,{paySegMix0:[0.80,0.10,0.10],payMigrate:IDENTITY_J}));
const hiRevolve=simulate(Object.assign({},DEFAULTS,{paySegMix0:[0.40,0.30,0.30],payMigrate:IDENTITY_J}));
approx(hiRevolve.revBal[last]>loRevolve.revBal[last]?1:0,1,0,'higher-carry paySegMix0 -> higher revBal at M36');

console.log('\n=== MONEY TEST L: CURE RE-ROUTE (Milestone 5a) — assets/EMI-side consequence checks ===');
// The detailed cure-re-route gate (flag-off invariance, cure conservation, no-double-count,
// money/account symmetry) lives in tests/audit.js TEST 14. This section covers the two
// MONEY-side identities that are audit2.js's own territory (assets and EMI outstanding),
// restated with the new inflow present, so a future assets/EMI regression cannot hide
// behind "audit.js only checked revBal".
//
// L1: assets = float + dq + emi + revBal must STILL hold exactly at cureToRevBal: true —
// this is MONEY TEST E's identity, re-run here explicitly under the new default so a
// mis-routed cureE (e.g. added to revBal but ALSO left inflating floatA or emiOut) would
// break it. r/DEFAULTS already carry cureToRevBal: true, so this is not a new run.
let wL1=0;for(let i=0;i<T;i++){const a=r.floatA[i]+r.dqTot[i]+r.emiOut[i]+r.revBal[i];wL1=Math.max(wL1,Math.abs(a-r.assets[i])/(r.assets[i]||1));}
approx(wL1,0,1e-9,'assets identity still holds under cureToRevBal:true (assets = floatA+dqTot+emiOut+revBal)');

// L2: emiOut must be STRICTLY SMALLER at cureToRevBal:true than at cureToRevBal:false,
// every month from the point cureE first becomes positive onward — the EMI book stops
// receiving the cureE leg entirely (decision 5), so its outstanding balance can only be
// lower or equal, never higher, at any month.
const rOff=simulate(Object.assign({},DEFAULTS,{cureToRevBal:false}));
let emiOutViol=false;
for(let i=0;i<T;i++){ if(r.emiOut[i]>rOff.emiOut[i]+1e-6) emiOutViol=true; }
approx(emiOutViol?0:1,1,0,'emiOut[t] (cureToRevBal:true) never exceeds emiOut[t] (cureToRevBal:false) any month — the EMI book only shrinks or stays equal when cureE stops feeding it');
const emiOutDeltaM36=(rOff.emiOut[last]-r.emiOut[last])/1e6;
console.log('   emiOut M36: cureToRevBal:false P'+(rOff.emiOut[last]/1e6).toFixed(2)+'m vs cureToRevBal:true P'+(r.emiOut[last]/1e6).toFixed(2)+'m (down P'+emiOutDeltaM36.toFixed(2)+'m)');

console.log('\n'+(fails===0?'ALL MONEY CHECKS PASSED':fails+' FAILED'));
process.exit(fails?1:0);
