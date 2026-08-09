/**
 * reduction.js — RETIRED (Milestone 5b package a), not silently dropped.
 *
 * This was the PRIMARY GATE for the Milestone 3c segmented-payment-behaviour refactor: a
 * degenerate parameterisation of the segment model had to reproduce the frozen Milestone 3b
 * engine (tests/fixtures/model_3b_frozen.js) bit-for-bit, including under cureToRevBal:false
 * (added in Milestone 5a as a flag-off-invariance requirement on top of the pre-existing
 * reduction). model_3b_frozen.js's engine CONTAINS EMI (emiOrig/emiInt/emiPrin/emiDef/
 * emiOut/revConv). Milestone 5b package a deletes EMI from the live engine entirely and
 * REDEFINES cureToRevBal:false as "cureE exits via an immediate charge-off into ncl, no
 * recovery lag" instead of "cureE feeds an EMI conversion that no longer exists" (see the
 * DEFAULTS cureToRevBal comment in src/model.js). cureToRevBal:false is therefore, by
 * explicit design, no longer able to reproduce model_3b_frozen.js — retiring this gate is
 * the correct response to a deliberate, documented redefinition, not a defect this gate
 * caught. tests/fixtures/model_3b_frozen.js itself is untouched on disk (a committed
 * historical artifact); the full pre-5b runReduction()/VARIANT-1/VARIANT-2 code is preserved
 * in git history at this file's pre-5b state — nothing is deleted, only replaced below with
 * a retirement stub. Replacement: tests/fixtures/model_5b_inert.js's acceptance-proof test
 * in tests/audit.js pins the post-deletion engine now; a model_5b_frozen.js-based pinning
 * test (package (b)'s scope, not this one's) will be the equivalent bit-for-bit gate for
 * future refactors going forward.
 *
 * ---- THE ORIGINAL DEGENERATE PARAMETERISATION, AND THE ARITHMETIC BEHIND IT (historical,
 *      preserved for context only — no longer executed) -----------------------------------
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
// ---- RETIREMENT STUB (Milestone 5b package a) --------------------------------------------
// The runReduction()/VARIANT-1/VARIANT-2 code that used to run here (requiring
// tests/fixtures/model_3b_frozen.js and diffing it against the live engine under
// cureToRevBal:false) is deleted from this file and preserved in git history at this file's
// pre-5b state — see the header comment above for the full retirement rationale.
// tests/fixtures/model_3b_frozen.js remains on disk untouched (a committed historical
// artifact); it is simply no longer require()'d by this file. Exits 0 (this file is still
// invoked by make.ps1's pipeline; a retired gate must not fail the build).
console.log('=== reduction.js: RETIRED (Milestone 5b package a) — see header comment for rationale ===');
console.log('cureToRevBal:false no longer reproduces tests/fixtures/model_3b_frozen.js (EMI deleted,');
console.log('cureToRevBal:false redefined). Replacement: tests/audit.js\'s model_5b_inert.js');
console.log('acceptance-proof test now; a model_5b_frozen.js pinning test ships in package (b).');
console.log('\nALL REDUCTION CHECKS PASSED (0 checks run — retired)');
process.exit(0);
