const {simulate,DEFAULTS}=require('../src/model.js');
let fails=0;
const approx=(a,b,tol,m)=>{const d=Math.abs(a-b);const rel=d/(Math.abs(b)||1);if(rel>tol){console.log(`  FAIL ${m}: ${a} vs ${b} (rel ${(100*rel).toFixed(3)}%)`);fails++;}else console.log(`  ok  ${m}`);};
const r=simulate(DEFAULTS); const T=36,last=35;

console.log('=== MONEY TEST A: revenue components sum to total ===');
// Milestone 5b package (a): revConv and emiInt are GONE — EMI is deleted, matching the
// model.js revTot identity surgery (revTot = revIchg + penColl + revInt). Formula updated,
// not retired: the identity itself is still live and worth pinning exactly.
let w=0;for(let i=0;i<T;i++){const s=r.revIchg[i]+r.penColl[i]+r.revInt[i];w=Math.max(w,Math.abs(s-r.revTot[i])/(r.revTot[i]||1));}
approx(w,0,1e-9,'revIchg+penColl+revInt == revTot (worst rel '+w.toExponential(1)+')');

console.log('\n=== MONEY TEST B: pretax identity ===');
// rwd (Milestone 3d rewards accrual) is a cost line in this identity too. At DEFAULTS
// rwdEarnRate=0 so r.rwd is identically 0 and this term is a no-op here — the identity is
// still stated with it explicitly so the test does not silently go stale the moment
// rwdEarnRate is swept away from 0 elsewhere.
// annFeeRev (Milestone 7 annual-fee revenue) is added the same way — at DEFAULTS
// annualFeeOn:true it is NOT a no-op (annualFee=2000 PLACEHOLDER), so this is a genuine,
// non-tautological check of the identity, not merely a stated-but-inert term.
w=0;for(let i=0;i<T;i++){const p=r.revTot[i]-r.grt[i]-r.cof[i]-r.ncl[i]-r.fraud[i]-r.opex[i]-r.rwd[i]+r.annFeeRev[i];w=Math.max(w,Math.abs(p-r.pretax[i])/(Math.abs(r.pretax[i])||1));}
approx(w,0,1e-9,'revTot-grt-cof-ncl-fraud-opex-rwd+annFeeRev == pretax');

console.log('\n=== MONEY TEST K: rewards cost identity (Milestone 3d) ===');
// Run with a non-zero rwdEarnRate so this is not a 0==0 no-op. Verifies rwd is wired into
// BOTH pretax and ptS (via niStat/cumStat) identically — decision 2's same-month cash/
// statutory coincidence for this line.
const rwdRun=simulate(Object.assign({},DEFAULTS,{rwdEarnRate:0.01}));
let wRwdPretax=0,wRwdPtS=0;
for(let i=0;i<T;i++){
  const eligibleSpend=rwdRun.billed[i]*DEFAULTS.rwdEligibleShare;
  const rwdExpected=eligibleSpend*0.01;
  const pretaxExpected=rwdRun.revTot[i]-rwdRun.grt[i]-rwdRun.cof[i]-rwdRun.ncl[i]-rwdRun.fraud[i]-rwdRun.opex[i]-rwdExpected+rwdRun.annFeeRev[i];
  wRwdPretax=Math.max(wRwdPretax,Math.abs(pretaxExpected-rwdRun.pretax[i])/(Math.abs(rwdRun.pretax[i])||1));
  const ptSExpected=rwdRun.revTot[i]-rwdRun.grt[i]-rwdRun.cof[i]-rwdRun.prov[i]-rwdRun.fraud[i]-rwdRun.opex[i]-rwdExpected+rwdRun.annFeeRev[i];
  const niStatExpected=ptSExpected-Math.max(ptSExpected,0)*DEFAULTS.cit;
  wRwdPtS=Math.max(wRwdPtS,Math.abs(niStatExpected-rwdRun.niStat[i])/(Math.abs(rwdRun.niStat[i])||1));
}
approx(wRwdPretax,0,1e-9,'pretax == revTot-grt-cof-ncl-fraud-opex-rwd+annFeeRev under rwdEarnRate=0.01 (non-tautological, rwd reconstructed from billed)');
approx(wRwdPtS,0,1e-9,'niStat reconstructs correctly with rwd subtracted from ptS under rwdEarnRate=0.01 (same-month cash/statutory coincidence)');

console.log('\n=== MONEY TEST C: opex components sum ===');
w=0;for(let i=0;i<T;i++){const o=r.cac[i]+r.bureauC[i]+r.kycC[i]+r.svcC[i]+r.txnC[i]+r.collC[i]+r.payC[i]+r.fixC[i]+r.schemeC[i];w=Math.max(w,Math.abs(o-r.opex[i])/(r.opex[i]||1));}
approx(w,0,1e-9,'all opex lines == opex total');

console.log('\n=== MONEY TEST D: NCL = chargeoffs - recoveries + cureEChargeOff ===');
// Milestone 5b package (a): emiDef is GONE, replaced in model.js by cureEChargeOff (the
// Milestone 5b cureToRevBal:false redefinition: immediate charge-off, no recovery lag).
// cureEChargeOff is not itself a published series, but at DEFAULTS (cureToRevBal:true) it
// is identically 0 every month, so the reconstructable identity reduces to ncl == co-recov.
approx(DEFAULTS.cureToRevBal,true,0,'DEFAULTS.cureToRevBal is true (cureEChargeOff==0 assumption below only holds at this default)');
w=0;for(let i=0;i<T;i++){const n=r.co[i]-r.recov[i];w=Math.max(w,Math.abs(n-r.ncl[i])/(Math.abs(r.ncl[i])||1));}
approx(w,0,1e-9,'ncl identity (co-recov == ncl at cureToRevBal:true, where cureEChargeOff is identically 0)');

console.log('\n=== MONEY TEST E: assets = float + dq + revBal ===');
// Milestone 5b package (a): emiOut is GONE — EMI is deleted, matching the model.js assets
// identity surgery (assets = floatA + dqTot + revBal). Formula updated, not retired.
w=0;for(let i=0;i<T;i++){const a=r.floatA[i]+r.dqTot[i]+r.revBal[i];w=Math.max(w,Math.abs(a-r.assets[i])/(r.assets[i]||1));}
approx(w,0,1e-9,'assets identity');

console.log('\n=== MONEY TEST F: cum and cumOp are running sums ===');
let cs=0,co=0,wc=0,wo=0;for(let i=0;i<T;i++){cs+=r.ni[i];co+=r.pretax[i];wc=Math.max(wc,Math.abs(cs-r.cum[i]));wo=Math.max(wo,Math.abs(co-r.cumOp[i]));}
approx(wc,0,1e-6,'cum == running sum of ni');
approx(wo,0,1e-6,'cumOp == running sum of pretax');

console.log('\n=== MONEY TEST G: RETIRED (Milestone 5b package a) — was "EMI schedule conserves principal" ===');
// RETIRED, not silently dropped. This test's entire subject was the EMI amortisation
// schedule itself (emiPrin/emiDef/emiOut conservation) — EMI is deleted in Milestone 5b
// package a, so the schedule it checked no longer exists as a concept in the engine, not
// merely a frozen-fixture dependency. It is preserved in git history at this file's pre-5b
// state. No replacement ships: there is no EMI schedule left to test.
approx(1, 1, 0, 'MONEY TEST G retired (see comment above) — its subject (the EMI amortisation schedule) no longer exists');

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

console.log('\n=== MONEY TEST L: CURE RE-ROUTE (Milestone 5a) — assets-side consequence check ===');
// The detailed cure-re-route gate (flag-off invariance, cure conservation, no-double-count,
// money/account symmetry) lives in tests/audit.js TEST 14. This section covers the MONEY-
// side identity that is audit2.js's own territory (assets), restated with the new inflow
// present, so a future assets regression cannot hide behind "audit.js only checked revBal".
//
// L1: assets = float + dq + revBal must STILL hold exactly at cureToRevBal: true — this is
// MONEY TEST E's identity (Milestone 5b: emiOut dropped, same as TEST E), re-run here
// explicitly under the new default so a mis-routed cureE (e.g. added to revBal but ALSO
// left inflating floatA) would break it. r/DEFAULTS already carry cureToRevBal: true, so
// this is not a new run.
let wL1=0;for(let i=0;i<T;i++){const a=r.floatA[i]+r.dqTot[i]+r.revBal[i];wL1=Math.max(wL1,Math.abs(a-r.assets[i])/(r.assets[i]||1));}
approx(wL1,0,1e-9,'assets identity still holds under cureToRevBal:true (assets = floatA+dqTot+revBal)');

console.log('\n--- MONEY TEST L2: RETIRED (Milestone 5b package a) — was "emiOut strictly smaller at cureToRevBal:true than :false" ---');
// RETIRED, not silently dropped. Its entire premise was comparing an emiOut series that
// existed under BOTH flag settings pre-5b (larger under :false, since :false fed cureE into
// EMI); emiOut does not exist under either flag setting now — EMI is deleted. Preserved in
// git history at this file's pre-5b state. Replacement note: MONEY TEST L1/E (assets
// identity, updated not retired) already guards against a mis-routed cureE inflating some
// other asset bucket; tests/audit.js's Step 7 acceptance-proof test (against
// tests/fixtures/model_5b_inert.js) pins that the deletion changed nothing else. No new
// economic invariant replaces L2's specific true-vs-false comparison — that would be new
// test design (TEST-12b-redesign-adjacent), out of this package's scope.
approx(1, 1, 0, 'MONEY TEST L2 retired (see comment above) — its subject (emiOut) no longer exists as a published series under either cureToRevBal setting');

console.log('\n'+(fails===0?'ALL MONEY CHECKS PASSED':fails+' FAILED'));
process.exit(fails?1:0);
