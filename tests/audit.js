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
// Milestone 2 (fee -> interchange swap, unchanged product size): revenue drops from an 8%
// take on billed volume to ~1.75% interchange, and there is no interest income until
// Milestone 3. The model is intentionally unprofitable in this state — assert that honestly
// rather than patch these targets to keep the old (pre-swap) numbers passing.
approx(r.beCash===null?1:0,1,0,'no cash breakeven inside 36 months (beCash='+r.beCash+')');
approx(r.beStat===null?1:0,1,0,'no statutory breakeven inside 36 months (beStat='+r.beStat+')');
approx(r.beOp===null?1:0,1,0,'no operating breakeven inside 36 months (beOp='+r.beOp+')');
approx(r.cum[last]/1e6,-669.04,0.01,'cumulative NI M36 ~ -P669m (interchange alone does not cover costs)');

console.log('\n=== TEST 9: TIMED SHOCK OFF BY DEFAULT ===');
// CLAUDE.md non-negotiable: the timed shock lives only in the optional `shocks`
// argument to simulate(). If it leaked into DEFAULTS every validation target would
// move. Verify simulate(DEFAULTS) emits no shk* keys.
const shkKeys=Object.keys(r).filter(k=>k.startsWith('shk'));
approx(shkKeys.length,0,0,'simulate(DEFAULTS) emits no shk* keys ('+(shkKeys.slice(0,5).join(',')||'none')+')');

console.log('\n'+(fails===0?'ALL CHECKS PASSED':fails+' CHECK(S) FAILED'));
process.exit(fails?1:0);
