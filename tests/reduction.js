/**
 * reduction.js — Milestone 3c degenerate-reduction regression. PRIMARY GATE for the
 * segmented-payment-behaviour refactor: if a degenerate parameterisation of the new
 * segment model does not reproduce the frozen Milestone 3b engine bit-for-bit (to
 * floating-point noise), the refactor changed behaviour it was not supposed to change.
 *
 * Requires ./fixtures/model_3b_frozen.js — a frozen snapshot of the Milestone 3b engine,
 * git blob e5c8467e130009a292101e82f707c5fad9c0f74c, bit-identical to 8f39bd9:src/model.js
 * (the commit this milestone forked from). Read it, require() it, never edit it.
 *
 * ---- THE DEGENERATE PARAMETERISATION, AND THE ARITHMETIC BEHIND IT -----------------
 *
 * CARRY_BY_SEG = [0,1,1], so the blended carry share of the statement residual is
 * w[1] + w[2] (segment 0, "full", carries nothing by definition). 3b's revolveRate was
 * 0.42, so the degenerate mix needs w[0] = 0.58, w[1] + w[2] = 0.42.
 *
 * With payMigrate = I (identity — no monthly migration) and every credit-side flow
 * (churn, delinquency inflow, cures) allocated proportionally to the opening mix, the
 * segment weights w[] stay pinned at paySegMix0 for all 36 months: by induction, if
 * segAcct[s]/goodAcct == paySegMix0[s] at the start of a month, the same ratio holds at
 * the end of it (new originations enter at paySegMix0 too, and every removal/addition
 * scales all three segments by the same factor). So paySegMix0 = [0.58, 0.21, 0.21]
 * gives blended carry = 0.58's complement = 0.42 exactly, every month.
 *
 * 3b's payRate was 0.28, applied to the pooled outstanding. Segment 0 carries nothing so
 * its outstanding is structurally 0 and payRateBySeg[0] is irrelevant (left at 1.00).
 * Segments 1 and 2 must both repay at 0.28: payRateBySeg = [1.00, 0.28, 0.28].
 *
 * The minimum-payment floor also reduces exactly. 3b: max(0.05*out, goodAcct*0.42*
 * minPayFloor). 3c: per-segment max(0.05*out_s, segAcct_s*minPayFloor). Segment 0 is
 * bounded by out_0 = 0 so contributes nothing; segments 1 and 2 contribute
 * (segAcct_1+segAcct_2)*minPayFloor = goodAcct*0.42*minPayFloor — identical. And because
 * the segments are behaviourally identical here, out_s/segAcct_s is the same for both, so
 * both floors bind or neither does, and the sum of the per-segment max() equals the
 * pooled max() exactly. (Independently, at DEFAULTS the floor is non-binding in both: the
 * tightest month is M2, floor ~P449,607 vs 0.28*outstanding ~P1,322,429.)
 *
 * A second variant (paySegMix0: [0.58, 0.42, 0.00], payRateBySeg: [1.00, 0.28, 1.00]) is
 * run too — segment 2 is empty throughout, so its rate is irrelevant — proving the
 * reduction is a property of the BLEND, not of one hand-picked three-way split.
 */
const frozen = require('./fixtures/model_3b_frozen.js');
const current = require('../src/model.js');

let fails = 0;
const T = 36, last = 35;
const REL_TOL = 1e-12;

const IDENTITY = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];

function runReduction(label, overrides) {
  console.log(`\n=== ${label} ===`);
  const DEG = Object.assign({}, current.DEFAULTS, overrides);
  const rf = frozen.simulate(frozen.DEFAULTS);
  const rc = current.simulate(DEG);

  // Every array key of the frozen output must be present in the current output and
  // match elementwise to rel tol 1e-12. Report the worst key/month/rel error.
  const frozenArrKeys = Object.keys(rf).filter(k => Array.isArray(rf[k]));
  let missing = [];
  let worstRel = 0, worstKey = 'none', worstMonth = 0, worstA = 0, worstB = 0;
  for (const k of frozenArrKeys) {
    if (!(k in rc)) { missing.push(k); continue; }
    for (let i = 0; i < T; i++) {
      const a = rf[k][i], b = rc[k][i];
      const rel = Math.abs(a - b) / (Math.abs(b) || 1);
      if (rel > worstRel) { worstRel = rel; worstKey = k; worstMonth = i + 1; worstA = a; worstB = b; }
    }
  }
  if (missing.length) {
    console.log(`  FAIL: frozen array key(s) missing from current output: ${missing.join(',')}`);
    fails++;
  } else {
    console.log(`  ok  all ${frozenArrKeys.length} frozen array keys present in current output`);
  }
  console.log(`  worst array rel error: ${worstRel.toExponential(3)} at ${worstKey} M${worstMonth} (frozen=${worstA}, current=${worstB})`);
  if (worstRel > REL_TOL) {
    console.log(`  FAIL: worst array rel error ${worstRel.toExponential(3)} exceeds tolerance ${REL_TOL.toExponential(0)}`);
    fails++;
  } else {
    console.log(`  ok  all frozen arrays match current output to rel tol ${REL_TOL.toExponential(0)}`);
  }

  // Scalars: beCash, beStat, beOp, beCashSust, beStatSust, beOpSust, peakDD, peakDDStat,
  // cacOm, poolOwn, poolOm.
  const scalarKeys = ['beCash', 'beStat', 'beOp', 'beCashSust', 'beStatSust', 'beOpSust',
    'peakDD', 'peakDDStat', 'cacOm', 'poolOwn', 'poolOm'];
  for (const k of scalarKeys) {
    const a = rf[k], b = rc[k];
    if (a === null || b === null) {
      const ok = a === null && b === null;
      console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${k}: frozen=${a} current=${b}`);
      if (!ok) fails++;
    } else {
      const rel = Math.abs(a - b) / (Math.abs(b) || 1);
      const ok = rel <= REL_TOL;
      console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${k}: frozen=${a} current=${b} (rel ${rel.toExponential(3)})`);
      if (!ok) fails++;
    }
  }
  console.log(`  cum NI M36: frozen=${(rf.cum[last] / 1e6).toFixed(3)}m current=${(rc.cum[last] / 1e6).toFixed(3)}m`);
}

// cureToRevBal: false (Milestone 5a) is added to both degenerate parameter sets below.
// The frozen 3b engine predates cure-re-route entirely (no such key, no such behaviour),
// so reproducing it bit-for-bit requires the CURRENT engine's cure re-route to be
// switched OFF — this is exactly the flag-off invariance this gate is meant to enforce.
// No other parameter, tolerance, or expectation in this file is touched.
console.log('=== VARIANT 1: paySegMix0 [0.58, 0.21, 0.21], payRateBySeg [1.00, 0.28, 0.28] ===');
runReduction('VARIANT 1 (paySegMix0 [0.58,0.21,0.21])', {
  paySegMix0: [0.58, 0.21, 0.21],
  payRateBySeg: [1.00, 0.28, 0.28],
  payMigrate: IDENTITY,
  cureToRevBal: false,
});

runReduction('VARIANT 2 (paySegMix0 [0.58,0.42,0.00], segment 2 empty)', {
  paySegMix0: [0.58, 0.42, 0.00],
  payRateBySeg: [1.00, 0.28, 1.00],
  payMigrate: IDENTITY,
  cureToRevBal: false,
});

console.log('\n' + (fails === 0 ? 'ALL REDUCTION CHECKS PASSED' : fails + ' CHECK(S) FAILED'));
process.exit(fails ? 1 : 0);
