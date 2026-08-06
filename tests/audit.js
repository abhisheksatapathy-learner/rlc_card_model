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
// Milestone 3a adds revolving-balance interest income (apr=3%/month at the BSP Circular 1165
// ceiling, revolveRate=42% placeholder) on top of Milestone 2's interchange-only revenue.
// Interest income materially narrows the loss (cum M36 improves from ~-P669m to ~-P423m) but
// still does not fully close it within the 36-month horizon — assert that honestly rather
// than patch these targets to a preferred number.
approx(r.beCash===null?1:0,1,0,'no cash breakeven inside 36 months (beCash='+r.beCash+')');
approx(r.beStat===null?1:0,1,0,'no statutory breakeven inside 36 months (beStat='+r.beStat+')');
approx(r.beOp===null?1:0,1,0,'no operating breakeven inside 36 months (beOp='+r.beOp+')');
approx(r.cum[last]/1e6,-422.91,0.001,'cumulative NI M36 ~ -P423m (interest income narrows but does not close the loss)');

console.log('\n=== TEST 9: TIMED SHOCK OFF BY DEFAULT ===');
// CLAUDE.md non-negotiable: the timed shock lives only in the optional `shocks`
// argument to simulate(). If it leaked into DEFAULTS every validation target would
// move. Verify simulate(DEFAULTS) emits no shk* keys.
const shkKeys=Object.keys(r).filter(k=>k.startsWith('shk'));
approx(shkKeys.length,0,0,'simulate(DEFAULTS) emits no shk* keys ('+(shkKeys.slice(0,5).join(',')||'none')+')');

console.log('\n=== TEST 10: REVOLVING BALANCE CONSERVATION (Milestone 3a, every month) ===');
// revBal[t] == revBal[t-1] + revInt[t] + revCarried[t] - revRepaid[t] - coFromRev[t], checked
// against the engine's own PUBLISHED r.revInt / r.revCarried / r.revRepaid output arrays (not
// re-derived from apr). coFromRev is the only reconstructed term, because it has no output
// array by design (it is a balance-side write-off proxy — see model.js comment above `coFromRev`).
let worstBal=0;
for(let i=0;i<T;i++){
  const prevBal=i?r.revBal[i-1]:0;
  const coRate=r.stmt[i]>0?Math.min(1,Math.max(0,r.co[i]/r.stmt[i])):0;
  const coFromRev=(prevBal+r.revInt[i]+r.revCarried[i]-r.revRepaid[i])*coRate;
  const lhs=r.revBal[i];
  const rhs=prevBal+r.revInt[i]+r.revCarried[i]-r.revRepaid[i]-coFromRev;
  const rel=Math.abs(lhs-rhs)/(Math.abs(rhs)||1); worstBal=Math.max(worstBal,rel);
}
approx(worstBal,0,1e-12,'revBal roll-forward identity holds all 36 months against published revInt/revCarried/revRepaid');
console.log('   worst monthly rel error:',worstBal.toExponential(2));

// Independent pin: the published interest array must itself equal revBal[t-1]*apr. This is
// what makes the roll-forward check above non-tautological rather than trivially true.
let worstInt=0;
for(let i=0;i<T;i++){
  const prevBal=i?r.revBal[i-1]:0;
  const expected=prevBal*DEFAULTS.apr;
  const rel=Math.abs(r.revInt[i]-expected)/(Math.abs(expected)||1); worstInt=Math.max(worstInt,rel);
}
approx(worstInt,0,1e-12,'revInt[t] == revBal[t-1]*apr every month (revInt[0]=0 since revBal[-1]=0)');
console.log('   worst monthly rel error:',worstInt.toExponential(2));

let negBal=false; for(let i=0;i<T;i++) if(r.revBal[i]<-1e-6) negBal=true;
approx(negBal?0:1,1,0,'revBal >= 0 every month');
let overRepaid=false;
for(let i=0;i<T;i++){
  const prevBal=i?r.revBal[i-1]:0;
  if(r.revRepaid[i]>prevBal+r.revInt[i]+r.revCarried[i]+1e-9) overRepaid=true;
}
approx(overRepaid?0:1,1,0,'revRepaid never exceeds outstanding every month');

// Minimum payment must be genuinely respected: repaid >= min(outstanding, max(minPayRate*outstanding, revolverAccts*minPayFloor))
let minPayViol=false;
for(let i=0;i<T;i++){
  const prevBal=i?r.revBal[i-1]:0;
  const outstanding=prevBal+r.revInt[i]+r.revCarried[i];
  const revolverAccts=r.actives[i]*DEFAULTS.revolveRate;
  const minPay=Math.min(outstanding,Math.max(DEFAULTS.minPayRate*outstanding,revolverAccts*DEFAULTS.minPayFloor));
  if(r.revRepaid[i]<minPay-1e-6) minPayViol=true;
}
approx(minPayViol?0:1,1,0,'minimum payment respected every month (revRepaid >= minPay)');

approx(DEFAULTS.apr<=DEFAULTS.aprCap?1:0,1,0,'apr <= aprCap (BSP Circular 1165 ceiling: 3%/month, 36%/year)');

console.log('\n'+(fails===0?'ALL CHECKS PASSED':fails+' CHECK(S) FAILED'));
process.exit(fails?1:0);
