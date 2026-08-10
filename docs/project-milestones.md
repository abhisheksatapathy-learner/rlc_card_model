# Project milestone history

This on-demand record preserves the detailed milestone history formerly embedded in `CLAUDE.md`.

## Milestone 2 state (fee -> interchange, unchanged product size)

The RLC's 8% processing fee is gone. Revenue is now real card interchange (`ichgDom`,
`ichgIntl`, `intlShare`, `schemeBps`, `schemeTxnFee` — all PLACEHOLDER, pending scheme
calibration), with a new `schemeC` cost line for Visa/Mastercard assessment and switching
fees. `pen`/`retro` are also gone; `penPool`/`penColl` are kept as zero-valued output arrays
for key-set stability.

- **The model is intentionally unprofitable between M2 and M3.** Interchange (~1.75%) is much
  smaller than the retired 8% fee, and there is no interest income yet — that arrives with
  revolving APR in Milestone 3. `beCash`/`beStat`/`beOp` are `null` (no in-horizon breakeven)
  and cumulative NI at M36 is negative. This is the expected, correct state of an in-progress
  swap — do not read it as a broken model or "fix" it by re-adding fee-like revenue.
- **`fix*` means fixed operating cost** (`fixStart`/`fixEnd`/`fixRamp`/`fixC` — team, tech,
  overhead). **`fx*` is reserved for genuine foreign exchange**, arriving Milestone 4. Do not
  reuse `fx*` for anything else.
- **Cockpit narrative copy still tells the old RLC 8%-fee story** (e.g. the unit-economics
  framing paragraph, the Monte Carlo note, the Unit economics tab description, the risk
  register). It was left as-is deliberately — rewriting it is scheduled for Milestone 6, once
  the product story has stabilized. Don't treat stale narrative text as a bug to fix in the
  meantime.
- Excel (`build/build_v2_p1.py`) still hardcodes the retired `fee`/`pen`/`retro`/`ichg`/
  `fxStart`/`fxEnd`/`fxRamp` rows — expected, since Excel is out of scope for this milestone.
  `tests/check_consistency.py` CHECK 2 allowlists this explicitly (`BUILDER_KEYS_NOT_IN_DEFAULTS`)
  rather than silently skipping it, so the gap stays visible until Excel is brought current.

## Milestone 3a state (revolving balance + interest income)

The engine now carries a real revolving-debt stock, `revBal`, alongside interest income
(`revInt`). The residual of the statement not sent to delinquency or EMI splits into a
transactor share (paid in full) and a revolver share (carried, accruing interest) —
`revolveRate` decides that split.

- **`revolveRate` is the headline sensitivity** — the card equivalent of the RLC's
  willingness-to-pay question, and, like the Milestone 2 interchange rates, a PLACEHOLDER
  pending pilot data. `payRate` is also a placeholder. Do not treat either as calibrated.
- **`apr` sits at the BSP Circular 1165 (19 Jan 2023) ceiling of 3%/month (36%/year)** on
  unpaid outstanding balance. `aprCap` holds that ceiling explicitly (BSP reviews it every
  6 months) — `apr` must never be raised above `aprCap` without a regulatory check.
  `audit.js` TEST 10 asserts `apr <= aprCap`.
- **Balance conservation is now a non-negotiable alongside account conservation.**
  `revBal[t] == revBal[t-1] + intBilled[t] + revCarried[t] - revRepaid[t] - revDq[t]`
  holds to ~1e-12 or better every month (`audit.js` TEST 10), the same way `cumGross =
  goodAcct + blockedAcct + churnedCum + chargedOffCum` holds for accounts (TEST 1). Any
  change touching the revolver roll-forward must preserve it. (As of 3a this used a
  `coFromRev` proxy term instead of `revDq` — corrected in Milestone 3b, see below.)
- **[Superseded by Milestone 3b — kept for history]** 3a booked no P&L cost against the
  revolving book: `coFromRev` wrote the balance down at the portfolio's statement
  charge-off intensity (`co / stmt`) with no corresponding `co`/`ncl` impact. Milestone 3b
  replaced this with a real, balance-responsive credit cost. See the Milestone 3b section.
- **[Superseded by Milestone 3b — kept for history]** The `floatA`/`revBal` funding overlap
  and revolver ECL, deferred here, were both resolved in Milestone 3b. See below.
- `fullpayShareByCohort`/`profiles` (the cross-sell full-pay share) is unchanged in 3a and
  3b — see the Milestone 3b section for the recorded decision on its future direction.

## Milestone 3b state (credit cost re-founded on balance, not just statement)

**Credit losses are now balance-driven, not statement-driven.** `dqIn` used to be founded
on billed volume alone; it is now founded on total credit exposure — billed volume PLUS the
opening revolving balance (`revBal` from the prior month), both charged the SAME blended
unit-loss rate through the SAME six-bucket cascade. `dqIn` splits into `dqInStmt` (feeds
`planned`, `carried`, `fullpayShareByCohort`, `pdqAcct` — anything meaning "share of THIS
statement") and `dqInBal` (a new, published output array `revDq`: the balance-sourced peso
leaves `revBal` exactly once and enters `dq[]` exactly once, ages through the existing
`co`/`ncl` machinery, and is priced with **no new P&L term**). The old `coFromRev` proxy is
gone.

- **`payRate: 0` is a minimum-payment book, not a non-repayment scenario.** `repaid` is
  `max(minPay, payRate * outstanding)`, and `minPay` is itself floored at the 5% BSP
  regulatory minimum (`minPayRate: 0.05`) — so `payRate: 0` still repays 5% of outstanding
  every month. Reading `payRate: 0` as "nobody pays" misreads every sensitivity built on
  it. **The real 3a-era bug was that P&L credit cost was FROZEN regardless of repayment
  behaviour**: cumulative NCL was bit-identical at ₱147.38m for every value of `payRate`
  and `revolveRate`, because credit cost was statement-based and did not respond to
  `revBal` at all — so `payRate: 0` moved cum NI M36 from -₱422.91m (baseline) to
  +₱163.74m, since a growing balance kept earning interest while costing nothing on the
  P&L. That freeze, not "the model rewarded non-repayment," is what Milestone 3b fixes.
  Under 3b, `payRate: 0` moves cum NI M36 to -₱332.79m vs a -₱513.53m baseline — still a
  loss both ways, and NCL is now monotone in both drivers, with more than a 2x spread:
  ₱150.71m at `payRate: 0.90` up to ₱325.15m at `payRate: 0`; ₱176.73m at `revolveRate:
  0.20` up to ₱235.43m at `0.60`.
- **Candidate for LATER work (not implemented, not scheduled here):** a genuine
  "nobody repays" distress scenario would need `minPayRate: 0` as well as `payRate: 0` —
  `payRate: 0` alone still floors at the 5% BSP minimum. That belongs with the Timed
  Shock / stress-scenario work, not as a core regression gate on `DEFAULTS`.
- **A residual remains on the CASH basis**: `payRate: 0` still shows a smaller loss than
  baseline (both negative), because the six-bucket charge-off cascade plus the recovery
  lag mean losses on a still-growing tail-end balance fall partly outside the 36-month
  window while the interest income on that same growth is recognized immediately, with no
  lag. On the STATUTORY basis (`cumStat`, which provisions ECL upfront via `eclRev`) this
  residual is gone: `payRate: 0` shows -₱696.45m vs -₱695.84m baseline — essentially flat,
  not better. This cash/statutory divergence is the dual-basis design working as intended
  (see `docs/METHODOLOGY.md`, "a loss spike hits the statutory P&L immediately... but does
  not hit cash until charge-offs mature"), not a defect introduced here — flagged for the
  Master rather than patched with a second credit-cost mechanism, which the brief for this
  milestone explicitly ruled out.
- **`eclRev` is a PLACEHOLDER** (0.02, materially above `eclFloat`'s 0.01) — stage-1 PFRS 9
  coverage on the PERFORMING revolving balance (`revBal` after the `revDq` outflow). Not
  calibrated against real portfolio data.
- **`apr` sitting at the BSP ceiling is now load-bearing for viability, not just revenue
  upside.** `apr: 0` is WORSE than having no revolver at all: a balance that earns nothing
  still draws funding cost (`cof`, via `assets`) and now credit cost (`revDq`/`ncl`) too, so
  an unpriced revolver is a pure drag. `aprCap` (BSP Circular 1165) is reviewed by the
  regulator every six months — a future review that moves the ceiling changes the ceiling
  this model must track, not just a number to bump.
- **Float/funding no longer double-counts the revolver leg.** `floatA` used to fund the
  whole statement (`stmt * floatm`) regardless of split, overlapping with `revBal` once 3a
  made it a persistent, compounding funded stock. `floatA` now funds only the transactor
  leg, across a new `graceDays: 21` window (`graceDays / 30` months); `floatm` is kept as a
  buffer multiplier on top of that window rather than dropped, since Excel builder rows
  still reference it. `assets = floatA + dqTot + emiOut + revBal` is unchanged as a literal
  identity (`audit2.js` MONEY TEST E).
- **The revolving-account count used to scale `minPayFloor` is now the opening (prior
  month's closing) `goodAcct * revolveRate`**, not `actives * revolveRate` — `actives` is
  only the transacting share and undercounts accounts that carry a balance without
  transacting that month. In practice this is non-binding almost everywhere at current
  parameters (`payRate * outstanding` dominates the floor from month 2 onward); it changes
  `repaid` only in month 1, by ~₱10.7k (opening `goodAcct` is legitimately 0 before any
  account has ever closed a month), immaterial to any headline figure.
- **Account-side delinquency inflow (`pdqAcct`, feeding the `goodAcct`/`blockedAcct` state
  machine) intentionally still uses `dqInStmt` only, not the combined `dqIn`.** This was not
  in this milestone's scope and is a judgment call: `pdqAcct` scales TRANSACTING accounts
  into blocked accounts, and the balance-sourced share has no independent account-level
  basis to scale against. Revisit only with a Master decision.
- `fullpayShareByCohort`/`profiles` (cross-sell full-pay share): the formula is unchanged
  (still `(stmt - dqInStmt - planned) / stmt`, mechanically re-pointed at `dqInStmt` for the
  same double-count reason as `planned`/`carried`) — the definition itself is Milestone 6
  scope. **Recorded decision for Milestone 6:** it will BROADEN to non-delinquent, not
  narrow — a clean-paying revolver (someone carrying and servicing a balance without ever
  going delinquent) is a strong cross-sell lead for a card issuer, not a disqualified one.
- **`revDq` reuses the existing six-bucket delinquency cascade, which means a cured
  balance does not return to `revBal` and is never booked as cash received** — it exits
  through the same shared `co -> ncl` path as statement-sourced delinquency, implicitly
  treated as paid off (or converted to EMI) on cure. This is arithmetically consistent (no
  double-count — confirmed by review) but understates how much of the revolving book
  persists after a delinquency episode. **Candidate revisit for Milestone 3c or later, NOT
  a 3b defect.** Do not "fix" this casually on sight — the shared cascade is exactly what
  guarantees no double-counting, so changing cure behaviour means re-verifying that
  guarantee, not just re-routing cured pesos back to `revBal`.

## Milestone 3c state (payment-behaviour segments)

**Real card payment behaviour is bimodal, not a single pooled average.** The revolving book
is now split into three **PERFORMING** states — `full` (pays the statement in full),
`partial`, and `minimum` — via `paySegMix0` (origination mix), `payRateBySeg` (each state's
own repayment rate), and `payMigrate` (a row-stochastic 3x3 matrix accounts and balance both
migrate on, monthly). The BSP minimum-payment floor (`minPayRate`) is applied per segment
rather than pooled, since a `full`-segment account and a `minimum`-segment account should not
share one floor calculation.

- **Delinquency is not a fourth state.** The migration matrix governs performing accounts
  only. An account that stops paying leaves the matrix into the existing six-bucket `dq[]`
  cascade through the same inflow path every other delinquency source uses (`segDq`), and
  the balance-side counterpart is published as `stmtResidual`/`segBal`. Two representations
  of delinquency would double-count it; this keeps there to being exactly one, the same
  discipline `revDq` established in Milestone 3b.
- **`revolveRate` and `payRate` are retired as inputs, not deleted.** They remain in
  `DEFAULTS` purely as keys — for the Excel builder rows that still reference them, for
  direct comparison against the frozen 3a/3b engine, and for `DEFAULTS` key-set continuity —
  the same precedent Milestone 3b set for `floatm` after `graceDays` replaced it as the
  live driver. Their live equivalents are the derived, published outputs `revolveRateEff`
  and `payRateEff`, computed from the segment mix and per-segment rates rather than set
  directly.
- **The economic effect, read carefully.** Cumulative net income at M36 is approximately
  **-₱434m** under 3c against **-₱513.533m** for the frozen 3b engine (`audit.js` TEST 8:
  `ok  cumulative NI M36 ~ -P434m (Milestone 3c F3: segmented payment behaviour narrows 3b's
  loss)`; frozen-3b figure confirmed bit-identical by `tests/reduction.js`, both variants
  showing `-513.533m`) — a narrowing of roughly **₱80m** arising *purely* from modelling
  payment behaviour as bimodal (three segments, each repaid at its own rate) rather than
  pooled (one blended `payRate` on the whole balance). No pricing, demand, or credit
  assumption changed between the two figures.
- **This ₱80m narrowing is not evidence of viability.** All three segment parameters
  (`paySegMix0`, `payRateBySeg`, `payMigrate`) are **PLACEHOLDER**, pending pilot data — the
  same status `revolveRate` and `payRate` carried before they were retired as inputs. The
  improvement is an artefact of how an uncalibrated pooled rate versus an uncalibrated
  bimodal mix distributes the same total repayment, not a validated result. Do not cite it
  as grounds to move off the central finding: **losses are comparatively resistant, demand
  is fragile, and willingness-to-pay requires a pilot.** 3c narrows a loss number under
  placeholder assumptions; it does not overturn that finding.
- **The migration matrix's stationary distribution — `[0.4166667, 0.3333333, 0.2500000]`**
  for `full`/`partial`/`minimum` — is a calibration anchor: what the segment mix converges
  to at steady state independent of the starting mix (`paySegMix0`), and asserted as a fixed
  point by `audit.js` TEST 12b (`paySegStationary == paySegStationary x payMigrate`, worst
  relative error `0.00e+0`). This is the natural check point against real portfolio data
  once it exists.
- **Carried forward as an explicit Milestone 3d candidate:** the Milestone 3b item above — a
  cured delinquent balance does not return to `revBal` and is never booked as cash received;
  it exits via the shared `co -> ncl` path, implicitly treated as paid off (or converted to
  EMI) on cure — is unchanged by 3c and remains open. The warning stands as written: the
  shared cascade is exactly what guarantees no double-counting (now guaranteed jointly by
  `revDq`'s single-entry design and 3c's `segDq`/`stmtResidual` split), so changing cure
  behaviour means re-verifying that guarantee, not merely re-routing pesos.
- **`dist/RLC_Cockpit.html` was stale at HEAD in comment text only.** The inlined
  `simulate()` comment described the pre-de-tautologisation TEST 12 cross-check
  (`segDqRaw` against `dqInBal` directly); it now correctly describes the de-tautologised
  TEST 12b separate-pin approach (`segDq` pinned against `revDq`, `dqInBal` pinned against
  `dqIn` via the `lossP`/`dqDenom` complement). This was non-functional — no numeric or
  logic change — confirmed by `check_consistency.py` CHECK 3/4/5 all passing at `0.00e+00`
  worst delta before and after. The cockpit has been regenerated to carry the corrected
  comment.

Validated end-to-end on this checkpoint (HEAD at the time of writing: "WIP checkpoint:
audit.js TEST 12b de-tautologised; engine comments corrected"): `audit.js` (all checks
passed), `audit2.js` (all money checks passed), `reduction.js` (segmented model reduces to
the frozen 3b engine to worst relative error ~2e-15, well inside the 1e-12 gate, both tested
variants), `assemble_cockpit.py` (offline-hardened, zero external URLs), and
`check_consistency.py` (74/74 arrays, JS/Python worst relative delta `0.00e+00`). The prior
"INCOHERENT TREE - checkpoint only, do not ship" label on the milestone's first commit
referred to in-progress design state at that point in the branch's history, not to a
currently broken pipeline — the checkpoint on top of it resolves it, and the milestone is
substantively complete, pending only the Master's ship/no-ship call.

## Milestone 3d state (rewards accrual)

**Rewards are the last missing P&L leg, added as an earn-rate accrual against spend.** Every
month, `eligibleSpend = billed * rwdEligibleShare` and `rwd = eligibleSpend * rwdEarnRate`.
`billed` is reused DIRECTLY — the identical spend base `revIchg` (interchange) is computed on,
never a recomputed parallel expression — and `audit.js` TEST 13b pins the two bases equal
every month by independently reconstructing "billed" from each of `revIchg` and `rwd` via
their own known rates and asserting they agree (worst rel error `1.33e-16` at DEFAULTS-plus-
override). `rwd` is wired into both P&L bases as a cost: `pretax = revTot - grt - cof - ncl -
fraud - opex - rwd` and, symmetrically, `ptS` (which feeds `niStat`/`cumStat`).

- **Deliberately no redemption liability, no breakage, no points inventory.** This implicitly
  assumes 100% eventual redemption at full accrued value, which OVERSTATES rewards cost
  relative to any real program (which breakages some points and never redeems 100%). The
  direction of the resulting error is known and accepted, not modelled away — a genuine
  redemption-liability milestone (deferred, not scheduled) would refine this into an actual
  points-inventory model with breakage assumptions.
- **Cash timing:** the rewards cash outflow is recognised in the SAME month as the accrual, so
  cash and statutory stay coincident for this one line specifically (unlike credit cost, which
  diverges across bases via `prov`/ECL — see the Milestone 3b cash/statutory residual note
  above). `audit.js` TEST 13c asserts the `cumOp - cumStat` gap is unaffected by `rwdEarnRate`,
  confirming this line never drives the two bases apart.
- **Shipped default `rwdEarnRate: 0`, by EXPLICIT DECISION, not an oversight.**
  `docs/research/ph-card-rewards-benchmarks.md` sources PH card earn rates (clustering around
  1 point per PHP20-35) but explicitly does NOT source per-point redemption value for any
  card, so no defensible effective cost rate is derivable from that research. Shipping any
  non-zero `rwdEarnRate` would fabricate a cost with false precision behind a launch decision.
  Zero is the honest placeholder until Section B of that research document (redemption value)
  is filled — no number from that document was copied into `DEFAULTS`.
- **Consequence for every other headline figure in this file: the shipped baseline still
  OMITS rewards cost entirely and must not be read as a complete P&L.** The 3c figure of
  cumulative NI ~-₱434m at M36, and every other cumulative-NI figure quoted in the 3a/3b/3c
  sections above, predates a real rewards charge. Rewards is the reason those numbers are
  still, if anything, optimistic — not the other way around.
- **`rwdEligibleShare: 1.0`** — share of billed spend that actually earns rewards. Real card
  programs exclude quasi-cash, government payments, utilities, balance transfers, etc.; this
  model does not model any such exclusion yet. PLACEHOLDER at 1.0, conservative in the COST
  direction (overstates eligible spend, and therefore overstates rewards cost).
- **`tests/reduction.js` passes UNCHANGED**, proving `rwdEarnRate: 0` is genuinely inert: the
  segmented model still reduces to the frozen Milestone 3b engine bit-for-bit (worst rel error
  ~2e-15, both tested variants), exactly as before this milestone touched the engine.
- **Illustrative (NOT calibrated, NOT a recommendation) sensitivity sweep** of `rwdEarnRate`
  over `{0, 0.0025, 0.005, 0.01}` of eligible spend (`tests/audit.js` TEST 13d), showing the
  cost line's LEVERAGE — reported against cumulative interchange income at M36 (₱253.72m)
  since interchange itself remains a Milestone 2 placeholder, so the ratio, not the absolute
  peso figure, is the decision-relevant quantity (cum interchange income M36 = ₱253.82m at
  DEFAULTS):

  | `rwdEarnRate` | cum NI M36 (cash) | cum rewards cost M36 | rewards cost as % of cum interchange income |
  |---|---|---|---|
  | 0 (shipped) | -₱434.21m | ₱0.00m | 0.0% |
  | 0.0025 | -₱471.17m | ₱36.96m | 14.6% |
  | 0.005 | -₱508.13m | ₱73.91m | 29.1% |
  | 0.01 | -₱582.04m | ₱147.83m | 58.2% |

  Even the smallest illustrative probe (0.25% of eligible spend) already consumes roughly a
  seventh of interchange income, and the largest probe (1%) would consume more than half of
  it — interchange income has real leverage exposure to this cost line even at small rates.
  These are leverage probes only, NOT derived from the sourced earn rates (no redemption value
  exists to convert points-per-peso into an effective cost fraction) — do not cite them as a
  proposed `rwdEarnRate`, and do not treat their absence at DEFAULTS as evidence the product is
  more viable than it is.
- **The central finding is unchanged and, if anything, reinforced:** losses are comparatively
  resistant, demand is fragile, and willingness-to-pay requires a pilot. Adding a real,
  non-zero rewards cost in a future milestone (once redemption value is sourced) will only
  widen the loss shown at DEFAULTS, not narrow it — Milestone 3d intentionally ships the
  rewards MECHANISM without the calibrated COST, so that mechanism, wiring, and parity are all
  validated ahead of a number the model does not yet have grounds to assert.
- **Scope discipline:** this milestone did not touch the revolving/segment logic, the `dq[]`
  cascade, or cured-balance behaviour. The Milestone 3b/3c item about a cured delinquent
  balance not returning to `revBal` remains open and untouched — still explicitly NOT decided
  here, same as when 3c carried it forward.

Validated end-to-end at HEAD on this checkpoint: `audit.js` (all checks passed, including new
TEST 13a-13d), `audit2.js` (all money checks passed, including new MONEY TEST K),
`reduction.js` (unchanged, both variants passing to worst rel error ~2e-15), cockpit assembly
(offline-hardened, zero external URLs), and `check_consistency.py` (75/75 arrays, JS/Python
worst relative delta `0.00e+00`).

## Milestone 5a state (cure re-route — cured balance returns to revBal as performing debt)

**The highest-risk change attempted in this repository to date, because it touches the
shared `dq[]` cascade's no-double-count guarantee directly** — the guarantee the Milestone
3b closing note (see above) explicitly warned would need RE-VERIFYING, not just re-routing
pesos, before this change was safe to make.

Through Milestone 3d, a cured delinquent balance never returned to `revBal` and was never
booked as cash received. The `dq[]` cascade's two cure hazards split each month's pre-update
stock into `co` (charges off), `cureF` (the `hzC` share — vanished, implicitly "paid off",
**unchanged by this milestone**), and `cureE` (the `hzE` share — fed `emiOrig`, implicitly
"converted to EMI"). **Milestone 5a changes only the `cureE` leg**: `cureToRevBal: true`
(the new shipped default) routes it back into `revBal` as PERFORMING debt in the `minimum`
payment segment instead of into `emiOrig`. It is still owed and still earns interest; it is
NOT booked as cash received and NOT charged off. The matching accounts (`emiResAcct`) route
into `segAcct[2]` in the same step, so money and accounts move together in the same branch
and the same loop iteration — decision 3, **arithmetic symmetry**. This is NOT population
symmetry: the money pool (`dqPrevTot`, feeding `cureE`) is sourced from `dqIn = dqInStmt +
dqInBal` — both statement- and balance-sourced delinquency — while the account pool
(`blkPrev`/`blkAcct`, feeding `emiResAcct`) only ever receives inflow gated on `pdqAcct =
dqInStmt / stmt`, statement-sourced only, a pre-existing Milestone 3b judgment call (see
`src/model.js` around lines 544-550) predating this milestone and unchanged by it.
Consequently the pesos-per-account of the newly-cured segment-2 cohort is not tightly
grounded — this is a pre-existing architectural gap, not a 5a defect, and is a candidate for
a future milestone, not a fix folded into this one. See `docs/METHODOLOGY.md`, "Cure re-route
(Milestone 5a)", for the full mechanics.

- **`cureToRevBal: false` reproduces every prior milestone bit-for-bit.** Following the
  `rwdEarnRate = 0` precedent from Milestone 3d — ship the new behaviour live, but prove it
  is genuinely additive by keeping an exact off-switch. `tests/fixtures/model_3d_frozen.js`
  freezes the engine at HEAD `3e0f90fee28c3121faec9635b19c3af47e5be2cf`, immediately before
  this milestone's first line of code, in the same full-module-snapshot format
  `tests/fixtures/model_3b_frozen.js` already established. `audit.js` TEST 14a asserts
  `cureToRevBal: false` matches it array-for-array and scalar-for-scalar to worst relative
  error `0.00e+0` — genuinely bit-identical, not merely close.
- **The no-double-count guarantee holds, verified three independent ways** (`audit.js` TEST
  14b-14d, none of them reading the engine's own `cureE` computation back against itself):
  (1) `co` is drawn only from bucket 5's non-cure residual and never touches `cureF`/`cureE`
  at all — reconstructed purely from published `dqTot`/`dqIn`/`co`/`cureF`/`cureE`, worst
  rel error `6.51e-16`; (2) under `cureToRevBal: true`, `emiOrig` is reconstructed from
  published `stmtResidual` alone (no `cureE` term at all) and matches the published array to
  worst rel error `3.49e-16` — with an explicit vacuity check confirming the SAME
  reconstruction genuinely diverges at `cureToRevBal: false`, so this is a real
  discriminator, not a check that would pass regardless of the flag; (3) an independent
  reconstruction of money LEAVING `dq[]` via the `hzE` hazard (from the `dqIn` history and
  DEFAULTS hazards) matches an independent reconstruction of money ARRIVING in `revBal` (the
  roll-forward residual of `revBal`/`revInt`/`revCarried`/`revRepaid`/`revDq`) every month,
  worst rel error `2.39e-14`. Arithmetic symmetry (`segAcct[2]` consistent with `segBal[2]`
  within the same flag branch and loop step) is confirmed by a term-level reconstruction in
  TEST 14e, worst rel error `3.65e-16` (accounts) / `1.77e-16` (balance) — TEST 14e has teeth
  on both the money and account legs and correctly pins what it pins. What it does NOT pin,
  and was never designed to, is *population* symmetry: `dqPrevTot` (money) draws on both
  statement- and balance-sourced delinquency while `blkPrev` (accounts) draws on
  statement-sourced delinquency only, so the pesos-per-account of the cured cohort is not
  independently grounded. Pre-existing gap (Milestone 3b), not introduced by 5a; candidate for
  a future milestone.
- **`revConv` (the EMI conversion-fee revenue) and `dBlend` (the blended EMI default rate)
  were updated symmetrically with `emiOrig`**, not left as an oversight: charging a
  conversion fee, or blending in `cureE`'s higher default rate (`dCu`), on money that no
  longer converts to EMI would be its own inconsistency. All three now read a shared
  `cureToEmi` term (`= cureToRevBal ? 0 : cureE`) rather than `cureE` unconditionally.
- **`tests/reduction.js` passes unchanged** apart from the minimal required edit: both
  degenerate parameter sets now set `cureToRevBal: false` explicitly (the frozen 3b engine
  predates cure re-route entirely, so reproducing it requires the current engine's cure
  re-route to be switched off). No other parameter, tolerance, or expectation was touched;
  both variants still pass to worst rel error ~2e-15.
- **The economic consequence, reported separately** (`audit.js` TEST 14f, an informational
  block, not an assertion — the TEST 13d precedent), comparing `cureToRevBal: true`
  (shipped) against `cureToRevBal: false` (bit-identical to frozen 3d) at DEFAULTS:

  | metric | cureToRevBal: false | cureToRevBal: true | delta |
  |---|---|---|---|
  | revBal M36 | ₱1,043.19m | ₱1,208.42m | +₱165.23m |
  | cum revInt M36 | ₱450.93m | ₱510.78m | +₱59.85m |
  | cum ncl M36 | ₱236.72m | ₱197.06m | -₱39.66m |
  | cum NI M36 (cash) | -₱434.21m | -₱408.19m | +₱26.03m |

  The revolving book is now LARGER — that raises BOTH interest income and credit exposure,
  exactly as the brief anticipated. Cumulative net credit losses over the 36-month horizon
  are actually *lower* under the new routing: the cure-path leg no longer carries the EMI
  book's higher, front-loaded default rate (`dCu = 0.12`) — it now faces the same
  balance-sourced delinquency draw (`revDq`) as any other revolving balance, and a share of
  that draw itself cures again rather than charging off within the 36-month window.
  **This is NOT evidence the enlarged book is safer.** `eclRev` (the stage-1 PFRS 9 coverage
  rate on the performing revolving balance) remains an uncalibrated **PLACEHOLDER** (0.02),
  applied identically to a freshly-cured balance as to any other `minimum`-segment balance —
  even though a customer who just cured a delinquency episode is behaviourally a worse
  credit risk than the book average. If anything, the smaller measured NCL is a signal that
  `eclRev` coverage on the now-larger book needs MORE scrutiny, not less. Do not read this
  milestone's improved cum NI M36 as a reason to relax credit-cost calibration.
- **`curesAcct`/`cureF` (the `hzC` leg) is completely untouched.** It still vanishes with no
  booking, on both the money and account sides, exactly as every milestone before 5a. Only
  the EMI-conversion leg was in scope.
- **The central finding is unchanged and must not be read as overturned:** losses are
  comparatively resistant, demand is fragile, and willingness-to-pay requires a pilot. A
  ₱26.03m narrowing of an already ~₱408m loss, built on a still-uncalibrated `eclRev`
  placeholder covering a now-larger balance, is not grounds to revisit that finding — if
  anything, the placeholder-coverage gap this milestone exposes on the enlarged book is a
  reason for MORE caution before a pilot, not less.

Validated end-to-end at HEAD on this checkpoint: `audit.js` (all checks passed, including
new TEST 14a-14f), `audit2.js` (all money checks passed, including new MONEY TEST L),
`reduction.js` (both variants passing to worst rel error ~2e-15 with the minimal
`cureToRevBal: false` edit), cockpit assembly (offline-hardened, zero external URLs), and
`check_consistency.py` (75/75 arrays, JS/Python worst relative delta `0.00e+00`).

## Milestone 5b package (a) state (EMI sub-book deleted; `cureToRevBal:false` redefined)

**EMI ("equated monthly instalment" conversion) has been REMOVED from both engines
entirely.** It was a relic of the RLC revolving-digital-credit fork with no place in a
physical credit-card model — there is no EMI product being modelled here, and the
engine had been carrying its full amortization machinery (`emiSched`, the `s3`/`s6`/
`bInt`/`bPrin` blended schedule, `emiOrig`/`emiInt`/`emiPrin`/`emiDef`/`emiOut`, `revConv`
conversion-fee revenue, `dBlend` blended default rate) since the original RLC fork, unused
by the actual card product being priced. Package (a) is the deletion itself; a
`model_5b_frozen.js`-based bit-for-bit pinning gate was scoped as a separate package (b)
and is not part of this section.

- **Six output arrays no longer published**: `emiOrig`, `emiInt`, `emiPrin`, `emiDef`,
  `emiOut`, `revConv`. Both `src/model.js` and `src/engine_v5.py` drop them from their key
  lists (70 array keys now, down from 75 — `tests/check_consistency.py`'s CHECK 4 comment
  updated accordingly), not merely zeroed out — a consumer reading these keys now gets
  `undefined`/`KeyError`, a deliberate hard signal rather than a silent stale zero.
- **`plannedEmi`/`convFee`/`t3`/`dPl`/`eclEmi` are no longer read anywhere in either
  engine**, but are kept as `DEFAULTS` keys (not deleted) — the same precedent already set
  for other retired inputs (`floatm`, `revolveRate`/`payRate`, see Milestone 3c). Deleting
  the keys outright would silently shrink the `DEFAULTS` key set `check_consistency.py`
  CHECK 2 guards and break historical Excel-builder rows that still reference them. `dCu`
  is explicitly NOT retired — it is not EMI-specific and still feeds `dqDenom` every month.
- **`cureToRevBal:false` is REDEFINED, not removed.** Before this package, `false`
  reproduced the pre-Milestone-5a engine bit-for-bit (`cureE` fed an EMI conversion). With
  EMI gone, that historical meaning is impossible to preserve, so `false` now means: cured
  balance (`cureE`) exits the model via an **immediate charge-off straight into `ncl`**, with
  **no recovery lag** (booked as `cureEChargeOff`, deliberately NOT routed through `co`/
  `coHist`, so it can never earn a lagged `P.rec` recovery the way a normal charge-off
  does). This makes `cureToRevBal:false` **strictly more conservative** than `:true` (cured
  money is written off outright rather than becoming a performing, interest-earning
  balance) — the same conservative direction the flag was always meant to represent, just
  re-grounded on a mechanic that still exists post-EMI-deletion. `:true` remains the live
  default (Master decision, Milestone 5a), unaffected mechanically by this redefinition.
- **Account-side symmetry preserved under the redefinition**: `emiResAcct` is renamed
  `cureEAcct` (the same hzE-hazard blocked-account population, no longer "resolved via
  EMI"). Under `:true` it still returns to good standing and lands in `segAcct[2]`,
  mirroring `segBal[2] += cureE` on the money side. Under `:false` it now exits via
  charge-off (`coAcct`) instead, mirroring `cureEChargeOff` on the money side, and is NOT
  added to `goodAcct`. `sum(segAcct) == goodAcct` continues to hold structurally in both
  branches (`audit.js` TEST 12's guard).
- **A genuine, disclosed revenue loss, reported not offset.** Deleting EMI also deletes its
  revenue (`revConv`, `emiInt`) with no replacement — cumulative NI moved from Milestone
  5a's -₱408.19m to -₱482.17m, a -₱73.99m widening, the opposite direction of every prior
  re-baseline in this file. Reconciled line by line (cumulative, 36 months, old vs new):
  `revTot` -₱113.96m (dominant: `revConv` -₱68.51m and `emiInt` -₱102.67m only partially
  offset by +₱57.22m more `revInt`, since `stmtResidual` no longer subtracts the EMI leg
  `planned`), `grt` +₱5.70m, `cof` +₱5.81m, `ncl` +₱40.25m (`emiDef` is gone entirely), `opex`
  -₱11.78m (bigger revolving book raises `collC`). Net -₱73.99m, matching the observed
  swing to the cent. This is the expected, correct cost of removing a feature the product
  never actually has — do not read the widened loss as a regression to "fix."
- **Test-suite consequences, all re-scoped honestly, not silently deleted.** `audit.js`
  TEST 14a (flag-off invariance vs the frozen 3d fixture) and TEST 14d (cureE vs `emiOrig`
  double-count) are RETIRED — their subjects no longer exist post-deletion; the retirement
  reasoning is recorded in place, in the file, not scrubbed. `audit2.js` MONEY TEST A/D/E
  formulas are updated (not retired — the identities themselves, `revTot`/`ncl`/`assets`,
  are still live and worth pinning exactly, just with one fewer term each). MONEY TEST G
  ("EMI schedule conserves principal") is RETIRED outright — its entire subject was the EMI
  amortization schedule itself. MONEY TEST L2 (`emiOut` strictly smaller at `:true` than
  `:false`) is RETIRED — `emiOut` no longer exists under either flag setting.
  `tests/reduction.js`, the Milestone 3c degenerate-reduction PRIMARY GATE, is RETIRED as a
  whole file (its frozen comparison target, `tests/fixtures/model_3b_frozen.js`, contains
  EMI by construction and can no longer be reproduced under the redefined `:false`) — the
  original `runReduction()`/VARIANT-1/VARIANT-2 code is preserved in git history at this
  file's pre-5b state, not deleted outright, and the file still runs (as a retirement stub,
  exiting 0) so it does not break the `make.ps1 all` pipeline.
- **A brand-new acceptance proof replaces the retired reduction gate**: `audit.js` TEST 15
  compares `simulate(DEFAULTS)` (with EMI-reading code entirely absent from the engine)
  against `tests/fixtures/model_5b_inert.js` — a frozen DATA snapshot of the PRE-deletion
  engine (commit `a8645c9`) run under `plannedEmi:0, convFee:0`, an override independently
  verified to make EMI economically inert (all six EMI-related series identically 0 for 36
  months) before the deletion. Every surviving array/scalar must match to 1e-12; the six
  deleted keys are excluded by name (checked for absence, not silently skipped). This proves
  the deletion changed nothing except removing dead computation — a stronger, more direct
  proof than a passive "nothing else moved" claim.
- **The central finding is unchanged.** Losses are comparatively resistant, demand is
  fragile, and willingness-to-pay requires a pilot. Removing a product feature the physical
  card was never going to have does not bear on that finding; the widened cash-basis loss
  reported above is a bookkeeping consequence of deleting dead-weight revenue, not new
  evidence about demand or credit risk.
- **Open / flagged for later:** package (b) — a `model_5b_frozen.js`-based bit-for-bit
  pinning gate to serve as the new PRIMARY regression gate now that `tests/reduction.js` is
  retired — was scoped but not implemented in this package; `audit.js` TEST 15's
  acceptance proof (above) is the interim gate.

**Package (b) addendum (EMI-deletion follow-up force-assessment, closes the item above):**
- **TEST 10b (`audit.js` ~line 262-285), statement-sourced `dqInStmt` pin** — the reconstruction
  `dqInStmtRecon = stmt - stmtResidual` was found to be a direct algebraic inversion of
  `model.js`'s own `stmtResidual = stmt - dqInStmt` (a one-line definition, nothing else folded
  in), so the reconstruction step proves nothing independent of the engine's own definition —
  the prior comment's "genuine, non-tautological check" claim was inaccurate for that step. The
  subsequent comparison against `lossP/dqDenom` still has real (DEFAULTS-scoped) teeth, and a
  genuinely independent version of the same identity already exists in TEST 12b's "classic 3b
  complement" (`dqIn - revDq == lossP/dqDenom`, via two separately-computed published arrays).
  Comment rewritten in place to state this accurately; no code changes; TEST 12b left as the
  authoritative independent check of this identity, not duplicated into TEST 10b.
- **TEST 12b (`audit.js` ~line 495-554), F3 balance-sourced draw** — traced all three checks
  (clamp, sum(segDq), classic complement) against current `model.js`; none reference EMI/
  planned in their formulas (confirmed unchanged pre/post Milestone 5b), and the one input that
  DID change shape (`stmtResidual`'s own defining formula) is consumed here only as an already-
  published value, so the change is transparent to this test. No staleness found, no edits made.
- **`model_5b_frozen.js` — assessed and deliberately NOT built.** The mechanism that made
  `model_3b_frozen.js`/`model_3d_frozen.js` useful was a flag on the LIVE engine
  (`cureToRevBal:false`) designed to degenerate into the frozen fixture's behaviour bit-for-bit
  — a real, live comparison target. EMI was deleted outright, not gated behind a flag, and per
  this repository's own product direction there is no plan to reintroduce it, so a
  `model_5b_frozen.js` snapshot would have no live code path to ever diff against — it would sit
  unused exactly as `model_3b_frozen.js`/`model_3d_frozen.js` do today (both of whose own
  comparison gates, `reduction.js` and TEST 14a, are themselves already retired). The
  regression-gate role that would justify one — "did the current engine's real-DEFAULTS output
  ever silently drift" — is already filled, continuously, by TEST 15's comparison of
  `simulate(DEFAULTS)` against `model_5b_inert.js`, whose captured values are, by TEST 15's own
  acceptance proof, identical to today's live output to 1e-12. `git show a8645c9:src/model.js`
  remains available forever as the historical record of the real live-EMI engine if ever needed;
  no additional committed file is required to preserve that. TEST 15's acceptance proof (above)
  therefore stands as the permanent gate, not merely an interim one — the "Open / flagged for
  later" note above is resolved as "assessed, not needed" rather than "implemented."

Validated end-to-end (contemporaneously with Milestone 7, since the two were integrated
together — see Milestone 7 below for the exact command sequence and outputs): `audit.js`
(TEST 14a/14d retired notes present, TEST 15 acceptance proof passing to 1e-12), `audit2.js`
(MONEY TEST A/D/E updated identities, MONEY TEST G/L2 retirement notes present, all
passing), `reduction.js` (retirement stub exits 0), and `check_consistency.py` CHECK 4
(70/70 JS/Python array key parity, down from 75, worst relative delta `0.00e+00`).

## Milestone 6 state (cockpit rework — card-product narrative + Research tab)

**Cockpit-only milestone: `src/cockpit_template.html` rebranded from the old QRPh/8%-fee
revolving-credit-line story to the current physical-card product story (interchange + capped
revolving APR + rewards), plus a new Research tab presenting sourced Philippine credit-card
market findings.** No engine (`src/model.js`), data, or test file was touched — this is pure
narrative/UI reconciliation with the Milestone 2/3a-3d/5a engine work that had already moved
ahead of the cockpit's wording.

- **Rebrand, top to bottom.** Header, page `<h1>`, the "What this is for" goal card, the "one
  thing to remember" callout, the `startSensitive` sensitivity-driver list, the Monte Carlo
  narrative, the "Unit economics" tab description, and the `txnCost` help text were all
  rewritten off the 8%-processing-fee framing and onto interchange + capped revolving APR.
  "The bank" anonymized-issuer convention (no invented brand name) was preserved throughout.
  The demand-fragility framing changed from "will people pay 8%?" to "will customers spend
  enough and revolve balances at the assumed rate?" — a reframing of the MECHANISM, not the
  finding.
- **Dead `cpi` scenario key removed**, not repurposed. It was carried in all five `SCENARIOS`
  objects and the `buildScen` sync-pair list but read by nothing — no `DEFAULTS` field is an
  obvious semantic match for whatever it originally stood for (guesses considered: cost-per-
  install, a CPI/inflation index; neither fits a card-cockpit scenario object). Repurposing it
  to some other field would have silently changed scenario dollar amounts (Adverse,
  Demand-stress, etc.) with no product-owner sign-off behind the new mapping, so it was deleted
  outright — a pure no-op cleanup, zero behavioural change, since the key was already unread.
- **New Pricing-section sliders added to the Inputs tab**, wired to `DEFAULTS` fields the engine
  already reads: `ichgIntl`, `intlShare`, `schemeBps`, `schemeTxnFee`, `apr` (max hard-clamped
  to `0.03`, matching `aprCap` — the BSP Circular 1165, 19-Jan-2023 ceiling of 3%/month =
  36%/year, cited in the slider's own help text so the UI cannot present a rate the engine
  would reject), `rwdEarnRate` (help text states explicitly that it ships at 0 pending the
  Research tab's redemption-value gap — not a calibrated estimate), and `rwdEligibleShare`.
  Bounds/steps were bracketed around each `DEFAULTS` value using the same relative-width
  convention already used by neighboring Pricing rows (e.g. `ichgDom`'s existing `[0, 0.03]`
  around `0.0175` was the template for `ichgIntl`'s `[0, 0.025]` around `0.0120`). These
  min/max/step choices are the cockpit author's own judgment calls, not independently sourced
  or reviewed — flagged as an open item below.
- **Deliberate decision NOT to add `revolveRate`/`payRate` sliders**, even though they were
  named in the original task list. `src/model.js` `DEFAULTS` comments (around lines 59-65)
  mark both fields RETIRED AS INPUTS since Milestone 3c (see above) — the engine no longer
  reads either one at all, having replaced them with derived, behaviour-driven outputs
  (`revolveRateEff`/`payRateEff`) computed from the segment model. Wiring either dead field to
  a live slider would have moved a control that visibly changes on screen but silently does
  nothing to the model — exactly the `cpi` dead-input bug this same milestone deleted, just
  reintroduced through a different door. This is a deliberate scope narrowing from the literal
  brief, documented here rather than silently dropped.
- **New Research tab**, sourced strictly from `docs/research/ph-card-rewards-benchmarks.md`,
  positioned in `TABS` between Cross-sell and Monte Carlo. Every figure in the tab is copied
  verbatim from that document — earn-rate fractions for BPI/Security Bank/RCBC/HSBC PH, three
  cashback products (caps explicitly flagged unknown), BPI's 60-month rolling points-expiry and
  60-day post-closure forfeiture terms, RCBC's qualitative non-expiring claim — with an explicit
  list of issuers the research pass could NOT source (BDO, Metrobank, UnionBank, PNB, EastWest,
  Citi PH) and why. No redemption ratio, no effective-cost percentage, and no invented BSP
  interchange rate appears anywhere in the tab, matching the source document's own "GAPS AND
  UNKNOWNS" section — the tab states the redemption-value gap honestly (the same gap that keeps
  `rwdEarnRate` at 0 per Milestone 3d) rather than papering over it with a plausible-looking
  number. A `research()` render function is wired into `recompute()` so the tab's optional live
  readout of `rwdEarnRate`/`rwdEligibleShare` updates as those new sliders move.
- **Two issues caught by independent review and test-runner validation, both fixed before
  close-out — recorded here as part of the honest history, not hidden by a clean final diff.**
  (1) The implementing pod's own handoff initially claimed a `startTabs` "what each tab does"
  entry for Research existed, when in fact only a description elsewhere had been written and
  the `tabs` array inside `startPage()` still had 7 entries, not 8 — a false handoff claim
  caught by the reviewer/test-runner pass, not self-caught. Fixed by adding the missing entry
  in the correct nav order (Cross-sell -> Research -> Monte Carlo). (2) A pre-existing
  cross-tab contradiction, newly put in-subject by this milestone's own correct figure: the
  Cross-sell tab's `premLTV` help text and the `xsell()` LTV-basis table/footnote still stated
  the BSP revolving-interest cap as "24%/yr (BSP cap 2%/mo)" in three places, contradicting the
  new Research tab's correct "36%/yr, 3%/mo, BSP Circular 1165" and the engine's own
  `aprCap: 0.03`. Fixed by correcting all three occurrences to "36%/yr (BSP cap 3%/mo)"; no
  other figure in that section (dollar amounts, annuity math, other prose) was touched, per the
  original task's instruction to leave the rest of that section as-is.
- **The central finding is unchanged and preserved throughout the rewrite:** losses are
  comparatively resistant, demand is fragile, and willingness-to-pay requires a pilot. This
  milestone changed how that finding is NARRATED (fee-tolerance language replaced by
  spend-and-revolve-behaviour language matching the actual engine mechanics) but not the
  finding's substance, and touched no engine logic that could have changed the underlying
  numbers.
- **Open / flagged for later:** the new Pricing-section slider bounds (task above) are
  illustrative judgment calls, not sourced or independently reviewed, and `rwdEarnRate`'s 0-3%
  ceiling in particular has no market basis — the whole point of shipping it at 0 is that no
  effective-cost figure has ever been sourced. The Research tab's live-readout wiring into
  `recompute()` was validated by code review and the build script's JS-parse check only, not by
  an actual browser click-test (no browser tool was available to either the implementing pod or
  this integration pass), so in-browser layout/wrapping behaviour at typical window widths is
  unverified.

Validated end-to-end at HEAD on this checkpoint (integration re-run, after both review-flagged
fixes were applied): `python build/assemble_cockpit.py` — `assembled dist\RLC_Cockpit.html
(152,609 bytes)`, offline-hardened, 0 external URLs, all 4 script blocks parse, no FATAL.
`git status` confirms the change is scoped to `src/cockpit_template.html` and the regenerated
`dist/RLC_Cockpit.html`; no engine, data, or test file was touched by this milestone.

## Milestone 7 state (annual-fee revenue — the first in-horizon breakeven)

**A new annual-fee revenue line (`annFeeRev`) has been added to both engines, billed to
surviving accounts at their 12/24/36-month anniversaries and wired additively into `pretax`
and `ptS`, controlled by a new `annualFee`/`annualFeeOn` DEFAULTS pair.** `annualFee` is a
PLACEHOLDER (₱2,000/year) sourced from real Philippine issuer fee tables, and `annualFeeOn`
defaults `true`. This is the same shape of change as Milestone 3d's rewards accrual — a new,
explicitly uncalibrated revenue/cost line with a documented toggle — but on the revenue side
of the ledger instead of the cost side, and its magnitude is large enough that it changes the
model's headline breakeven status for the first time.

- **Research sourcing.** `docs/research/ph-card-annual-fees.md` is a new sourced document.
  BPI's rates-and-fees page (200, full "Card membership fees" table) is the primary source:
  fees ranging from ₱110/month (Edge) to ₱5,500/year (Signature), with several free-forever
  products (eCredit, Free+). Its section intro text — "Incurred yearly or monthly after the
  first year of card ownership, upon the card's anniversary date" — directly grounds the
  billing-at-anniversary mechanic below. UnionBank's cards-fees page returned 403 Forbidden
  (plain fetch and a retried Chrome User-Agent), consistent with the same UnionBank/Akamai
  block already recorded against the Milestone 3d rewards research — no UnionBank annual-fee
  figures exist in this model. Security Bank (full fee table by tier, explicit "Waived annual
  fee for the first year" clause, one tier "No Annual Fee Forever") and RCBC ("No Annual Fee
  on your First Year!", no renewal figure) corroborate the same first-year-waiver,
  anniversary-billing pattern as optional third/fourth-issuer checks.
- **`annualFee` DEFAULT = ₱2,000/year** — the Security Bank Classic entry-tier figure, close to
  the BPI mass-market cluster midpoint. This is a single entry-tier reference point, not a
  blended average across issuers or tiers, and is explicitly flagged PLACEHOLDER pending
  further calibration, the same discipline `ichgDom`/`apr`/`rwdEarnRate` already carry.
- **Billing mechanic: charged at account age 12, 24, and 36 only, never at origination.**
  The billed population is `tot[v-1]*surv` — the same vintage-level, churn-survival-only
  account count already used for `act`, but deliberately WITHOUT the further usage-based
  dampening `act` applies, since this is a stock (membership) fee, not a usage fee. Per-vintage
  charge-off is not tracked in this model (charge-off status lives only at the portfolio level,
  `goodAcct`/`blkAcct`), so the billed population at each anniversary is a modest overstatement
  — it includes some accounts that will charge off before their next anniversary but had not
  yet done so at the moment of billing. This is the same class of structural approximation the
  existing `act`/`billed`/`lossP0` calculations already make elsewhere in the vintage loop, not
  a new one.
- **Disclosed simplifications, both inflating the headline in the same direction.** (1)
  `annFeeRev` is kept OUT of `revTot`/the GRT tax base, added as its own line directly in
  `pretax`/`ptS` — mirroring the existing `rwd`/fraud precedent — which means annual-fee
  revenue is not subject to gross receipts tax in this model; real-world GRT treatment of card
  fee income was not verified. (2) The model books the fee as fully billed == fully collected
  at every anniversary, with no waiver, write-off, or non-collection modeled (e.g. a
  cardholder who cancels right at the anniversary, disputes the fee, or whose fee itself goes
  delinquent). No sourced fee-collection/write-off rate exists, so none was fabricated — the
  gap is disclosed here instead. Both simplifications overstate `annFeeRev`/NI relative to
  reality, in the same direction as each other.
- **Headline economic result.** At DEFAULTS (`annualFee: 2000`, `annualFeeOn: true`),
  cumulative `annFeeRev` reaches **₱621.16m by M36**. Cash-basis cumulative NI at M36 moves
  from **-₱482.17m** (`annualFeeOn:false`) to **+₱73.87m** (`annualFeeOn:true`), a shift of
  **+₱556.04m** — smaller than the gross ₱621.16m fee revenue because CIT (25%) now bites in
  months where cash-basis `pretax` turns positive, a genuine consequence of crossing into
  profitability, not a defect. Statutory-basis cumulative NI moves from **-₱715.21m** to
  **-₱124.93m** (shift **+₱590.28m**, closer to the gross figure because the statutory basis's
  heavier ECL/provisioning drag keeps `ptS` negative for more of the horizon, so CIT bites less
  often there). Toggling `annualFeeOn:true` also flips `beCash` (null → **M31**) and `beOp`
  (null → **M29**) into in-horizon breakeven for the first time in this model's history.
  `beStat` stays `null` under both toggle settings — the statutory basis's heavier
  ECL/provisioning drag is not overcome by the added fee revenue alone. Toggling
  `annualFeeOn:false` reproduces the pre-Milestone-7 baseline exactly, including every other
  published array/scalar byte-identically (see TEST 16b below) — `annFeeRev` has zero feedback
  into billing, credit risk, or funding.
- **Three test re-scopes, same discipline as Milestone 5a's own test-scope judgment calls —
  re-baselined honestly with a documented reconciliation, not silently patched.**
  1. **TEST 8** — the breakeven assertions (`beCash`/`beOp` previously expected `null`) and
     the pinned cumulative-NI-M36 target (`-₱482.17m`) were stale once DEFAULTS crossed into
     in-horizon profitability; re-baselined to the new DEFAULTS state.
  2. **TEST 13c** — previously compared `cumOp` (untaxed pretax accumulation) against `cumStat`
     (CIT-taxed `niStat` accumulation) directly, which accidentally relied on DEFAULTS staying
     loss-making (CIT's `max(pretax,0)` term never firing) to serve as a clean proxy for
     "does `rwd` create a cash/stat timing gap." With `annFeeRev` pushing DEFAULTS into profit
     while a `rwdEarnRate` probe run does not, CIT now bites asymmetrically and breaks that
     proxy. Fixed by comparing the CIT-blind quantity directly — cumulative `(prov-ncl)`,
     algebraically equal to `pretax-ptS` with `rwd`/`annFeeRev` cancelling exactly on both
     sides (verified 0 exact diff between the two probe runs). A test-precision fix, not a
     weakening: the actual invariant (same-month `rwd`/`annFeeRev` recognition on both bases)
     still holds and is now tested more directly than before.
  3. **TEST 15** (the Milestone 5b inert-fixture bit-exact acceptance proof) — the frozen
     fixture predates `annFeeRev` entirely. The comparison now runs
     `simulate({...DEFAULTS, annualFeeOn:false})` instead of bare `DEFAULTS`, preserving the
     test's original intent (proving the EMI deletion changed nothing else) without being
     invalidated by this later, unrelated feature.
  `tests/audit2.js` MONEY TEST B and MONEY TEST K were extended with `+annFeeRev` in their
  reconstructed `pretax`/`ptS` identities — not a re-scope, just adding the new term the two
  identities were always supposed to include.
- **Two new independent-verification tests, added post-review to close a reviewer-flagged
  gap (missing term-level test for `annFeeRev`).**
  - **TEST 16a** reconstructs `annFeeRev` independently from the PUBLISHED `newAcc` array and
    `DEFAULTS.churn`/`churnStart`/`annualFee`/`annualFeeOn` — `sum over ages {12,24,36} of
    newAcc[v-1] * (1-churn)^max(0,age-churnStart) * annualFee` — without ever reading the
    engine's own `annFeeRev` computation back at itself, mirroring the TEST 13a discipline
    already applied to `rwd`. Exact match (0.00e+0) every month.
  - **TEST 16b** directly asserts the `annualFeeOn` toggle isolation: diffs every published
    array/scalar between `annualFeeOn:true` and `annualFeeOn:false` except the 15 keys the
    toggle is expected to move (`annFeeRev`, `pretax`, `ni`, `cum`, `cumOp`, `niStat`,
    `cumStat`, `beCash`/`beStat`/`beOp` and their `Sust` variants, `peakDD`, `peakDDStat`) and
    asserts zero diff on the other 55 — 70 keys checked total, worst rel error 0.00e+0. This
    backs, with an actual assertion rather than a comment claim, the premise TEST 15's
    baseline-substitution relies on.
- **The central finding is unchanged and must not be read as resolved by this milestone.**
  Losses are comparatively resistant, demand is fragile, and willingness-to-pay requires a
  pilot. This milestone's in-horizon breakeven is a structurally correct mechanic responding to
  an explicitly uncalibrated PLACEHOLDER fee level (`annualFee: 2000`), not a
  demand-elasticity finding — it says nothing about whether ₱2,000/year is a fee Philippine
  cardholders would actually accept, which remains exactly the pilot question this model has
  never been able to answer on its own.
- **Open / flagged for later:** the cockpit UI toggle for `annualFee`/`annualFeeOn` is
  deferred to a follow-up round — `src/cockpit_template.html` was not touched by this
  milestone. The GRT-exclusion and fee-collection (no waiver/write-off) simplifications above
  are both named risks, both overstating NI in the same direction, and both currently
  unresolved for lack of a sourced correction rate.

Validated end-to-end at HEAD on this checkpoint: `node build/regen_reference.js` (70 arrays,
`beCash=31 beStat=null beOp=29`, cum NI M36 = ₱73.9m), `node tests/audit.js` (ALL CHECKS
PASSED, including new TEST 16a/16b and the three re-scoped tests above), `node tests/audit2.js`
(ALL MONEY CHECKS PASSED, including the extended MONEY TEST B/K identities), `node
tests/reduction.js` (ALL REDUCTION CHECKS PASSED — 0 checks run, retired since Milestone 5b
package a, unaffected by this change), `python build/assemble_cockpit.py` (`assembled
dist\RLC_Cockpit.html`, 156,677 bytes, offline-hardened, 0 external URLs, all 4 script blocks
parse), and `python tests/check_consistency.py` (ALL CONSISTENCY CHECKS PASSED — CHECK 4 shows
70/70 JS/Python array parity, worst relative delta 0.00e+00, `beCash`/`beStat`/`beOp` exact
match both engines).

## Milestone 8 state (origination payment-mix drift — `paySegMix0End`, ships inert)

**A new `paySegMix0End` DEFAULTS field lets the origination payment-behaviour mix
(`paySegMix0`) vary by origination month instead of being one pooled constant applied
identically to every calendar month's new originations for the full 36-month horizon.** Each
month `i` (0-indexed, i=0..35), new originations now enter the segment partition at an
effective mix `effMix[s] = paySegMix0[s] + (paySegMix0End[s]-paySegMix0[s]) * i/(T-1)` — a
straight-line interpolation from `paySegMix0` (month 1) to `paySegMix0End` (month 36) — rather
than the bare `paySegMix0[s]` constant. This is the same shape of change as the Milestone 3c
segmentation itself: a structural refinement to WHERE new accounts land in the three-state
performing-payment machine (full/partial/minimum), not a change to how existing accounts
behave once there (`payRateBySeg`/`payMigrate` — see Scope below).

- **`paySegMix0End` DEFAULTS to a byte-identical copy of `paySegMix0`**
  (`[0.45, 0.30, 0.25]`), the same "ships inert, off-switch bit-identical" precedent every prior
  milestone in this fork has followed (`rwdEarnRate:0`, `cureToRevBal`, `annualFeeOn`'s
  underlying mechanic). There is no sourced research indicating which direction
  underwriting-quality mix should drift over an origination horizon — unlike Milestone 7's
  `annualFee`, where a real (if single-tier) issuer figure existed to anchor a PLACEHOLDER
  default, no analogous data point exists here. Inventing a non-trivial default would fabricate
  a finding, not disclose one. With `paySegMix0End == paySegMix0`, `effMix[s] == paySegMix0[s]`
  for every month by construction — algebraically, since any convex combination of two
  identical vectors equals that vector, not merely an empirical coincidence — and this is
  additionally verified empirically: `node build/regen_reference.js` at DEFAULTS reproduces the
  exact pre-Milestone-8 Milestone 7 checkpoint numbers (`beCash=31 beStat=null beOp=29`, cum NI
  M36 = ₱73.9m), byte-for-byte.
- **Both `paySegMix0` and `paySegMix0End` sum to 1**, an existing (`paySegMix0`) and newly
  added (`paySegMix0End`) DEFAULTS-sanity guard in `tests/audit.js` (tol 1e-15). Because both
  vectors sum to 1, `effMix` — any convex combination of the two — sums to 1 automatically for
  every month, so no renormalization or clamping was added; `sum(segAcct) == goodAcct` continues
  to hold structurally, exactly as the Milestone 3c comment already documents for the
  single-vector case.
- **Usage sites — all 3 read sites of `paySegMix0` in the engine, not just the one named in the
  brief.** `paySegMix0` is read in exactly 3 places in `src/model.js` (mirrored in
  `src/engine_v5.py`): (1) the origination injection itself,
  `segAcct[s] = segAcctIn[s] + tot[i]*paySegMix0[s] - ...`; (2) the `w` fallback used when the
  opening performing book is empty (`segAcctTot==0`, i.e. month 1 before any book exists); (3)
  the `segShare` fallback used for the same empty-book edge case inside the per-segment cure
  allocation loop. All 3 were converted to read `effMix[s]` instead of the bare
  `P.paySegMix0[s]` — sites (2) and (3) are conceptually "what mix does this month's
  newly-arriving segment weight reflect" and are only ever reached in the same edge case as
  site (1) (an empty opening book, which in practice means month 1 only), so leaving them on
  the un-drifted constant while (1) drifted would have been an inconsistency, not a scope
  narrowing. Flagged for reviewer attention as a judgment call, not a silent decision.
- **`segBal` does NOT need an equivalent injection.** New accounts open with zero balance —
  they haven't billed a first statement yet — so origination mix only ever enters the model via
  `segAcct` (the account partition). `segBal` grows purely through the existing `segCarr`
  mechanism, itself weighted by `w` (derived from `segAcctIn`, i.e. already one month downstream
  of whatever mix a vintage originated at). Verified by grepping every `segBal[s]` assignment
  site in `src/model.js`: only `segPre[s]-segDq[s]` (repayment/delinquency roll-forward) and
  `segBal[2] += cureE` (the Milestone 5a cure re-route) touch it — no `tot[i]`-sourced term
  exists there to convert.
- **Scope: `payRateBySeg`/`payMigrate` deliberately untouched.** These govern how EXISTING
  segment members behave and migrate once inside the pooled machine — more naturally pooled
  behavioural constants than a per-vintage origination property — and were explicitly out of
  scope for this round. Flagged here as a possible future extension, not decided or attempted:
  if a future pilot suggests behaviour itself (not just entry mix) drifts by vintage, that would
  need its own per-vintage (not pooled) segment-tracking redesign, a materially larger change
  than this milestone's.
- **Off-switch and has-teeth proof — `tests/audit.js` TEST 17a/17b/17c.** A frozen bit-exact
  fixture (the `model_5b_inert.js`/TEST 15 precedent) was considered and judged NOT needed: the
  inert-default claim here is algebraic (identical convex-combination inputs), not merely
  empirical, unlike Milestone 5b's structural engine deletion where no such algebraic guarantee
  existed. TEST 17a/17b instead run a probe (`paySegMix0End:[0.20,0.30,0.50]`, skewing toward
  more minimum-payers by M36) against DEFAULTS:
  - **17a (has teeth)** asserts every key in a 43-key `AFFECTED_BY_PAYSEGMIX0END` set — the
    segment partition arrays, the balance-sourced delinquency cascade (`dqIn`/`dqTot`/`co`/
    `recov`/`cureF`/`cureE`), the revolving P&L terms, `floatA`/`assets`, every downstream P&L
    line, and the breakeven scalars — diverges somewhere across the horizon for the probe.
    PASSED, with 2 documented carve-outs from the "must move" requirement (kept IN the affected
    set, just not required to move for this specific probe): `segBalFull` (structurally 0
    always, since `CARRY_BY_SEG[0]=0` means full payers never carry a balance regardless of
    mix) and the 6 breakeven scalars (genuinely downstream of `pretax` but integer
    month-crossings that this probe's pretax shift did not happen to flip — `beCash` stayed 31,
    `beOp` stayed 29, `beStat` stayed `null` both sides).
  - **17b (toggle isolation)** asserts every OTHER published array/scalar (42 keys checked) is
    byte-identical between DEFAULTS and the probe — PASSED, worst relative error 0.00e+0. This
    independently confirms the account-side machinery (`goodAcct`/`blockedAcct`/
    `churnedCumAcct`/`chargedOffCumAcct`/`netActive`/`cumGross`/`newAcc`/`billed*`/`actives*`/
    `stmt`/`lossP`/`annFeeRev`/`rwd`/etc.) never depends on segment mix — matching the `segBal`
    investigation finding above: `dqInStmt` (the account-side delinquency driver) is
    statement-sourced only, never balance- or segment-sourced.
- **Informational economic consequence (TEST 17c, REPORTED not targeted) — same
  `[0.20,0.30,0.50]` probe.** `revBal` M36: ₱1,336.16m → ₱1,386.63m (+₱50.47m). Cumulative
  `revInt` M36: ₱568.00m → ₱592.90m (+₱24.90m). Cumulative `ncl` M36: ₱156.81m → ₱160.68m
  (+₱3.87m). Cash-basis cumulative NI M36: ₱73.87m → ₱81.41m (+₱7.55m). Statutory-basis
  cumulative NI M36: -₱124.93m → -₱121.74m (+₱3.20m). The counter-intuitive direction — a MORE
  minimum-payer-heavy origination mix RAISING cash-basis NI — is a genuine consequence of the
  current PLACEHOLDER `apr`/`eclRev`/`BAL_RISK_BY_SEG` parameterisation: the added interest
  income from a larger carried balance outweighs the added credit cost at these settings. This
  is explicitly NOT read as evidence that a minimum-payer-heavy book is more profitable in
  reality — `eclRev` and `BAL_RISK_BY_SEG` are uncalibrated, and a real minimum-payer-heavy
  portfolio would very plausibly carry materially higher default risk than this placeholder
  credit-risk parameterisation currently assigns it. This is purely a demonstration that the
  `paySegMix0End` lever moves the model, not a finding about which direction origination mix
  should actually drift, and not a re-run of the Milestone 5a/14f caution about `eclRev`
  calibration — restated here because the same placeholder is load-bearing in this probe too.
- **The central finding is unchanged and must not be read as resolved by this milestone.**
  Losses are comparatively resistant, demand is fragile, and willingness-to-pay requires a
  pilot. `paySegMix0End` is a structurally correct new capability responding to an explicitly
  uncalibrated PLACEHOLDER (itself inert at DEFAULTS), not a demand- or credit-quality finding —
  it says nothing about whether or how Philippine cardholder payment behaviour actually drifts
  by vintage, which remains a pilot question this model cannot answer on its own.
- **Open / flagged for later:** the cockpit UI wiring for `paySegMix0End` is deferred to a
  follow-up round — `src/cockpit_template.html` was not touched by this milestone (a concurrent
  language-audit pass was in flight on that file). The `payRateBySeg`/`payMigrate` scope
  question above is named but not decided.

Validated end-to-end at HEAD on this checkpoint: `node build/regen_reference.js` (70 arrays,
`beCash=31 beStat=null beOp=29`, cum NI M36 = ₱73.9m — unchanged from the Milestone 7
checkpoint), `node tests/audit.js` (ALL CHECKS PASSED, including new TEST 17a/17b/17c and the
extended `paySegMix0End` sum-to-1 guard), `node tests/audit2.js` (ALL MONEY CHECKS PASSED),
`node tests/reduction.js` (ALL REDUCTION CHECKS PASSED — 0 checks run, retired since Milestone
5b package a, unaffected), `python build/assemble_cockpit.py` (`assembled
dist\RLC_Cockpit.html`, 169,938 bytes, offline-hardened, 0 external URLs, all 4 script blocks
parse), and `python tests/check_consistency.py` (ALL CONSISTENCY CHECKS PASSED — CHECK 1 shows
89 DEFAULTS params now mirrored, CHECK 4 shows 70/70 JS/Python array parity, worst relative
delta 0.00e+00, `beCash`/`beStat`/`beOp` exact match both engines).

## Milestone 9 state (Monte Carlo / stochastic-layer validation — no engine change)

**The Monte Carlo layer (`monteCarlo()` in `src/model.js`, driving the cockpit's "Monte Carlo"
tab — 500 simulated futures per button press) had zero test coverage prior to this milestone,**
despite `simulate()` (which it calls 500 times per run) having been substantially rewritten
across Milestones 3c-8 this session. This milestone adds coverage; it makes NO engine-logic
change to `src/model.js` or `src/engine_v5.py`.

- **Smoke test — `src/stochastic_v5.py` is current, not stale.** Ran as-is against the current
  `src/engine_v5.py`/`data/assumptions_v5.json` (regenerated multiple times this session, now
  carrying `annualFee`, `annualFeeOn`, `paySegMix0End`, etc.). Completed end-to-end without
  error: 1000 sims in ~27s, `cum_be` mean 23.6mo, `cum_ni_m36_mn` mean ₱60.1m (p5 -₱113.1m / p95
  ₱198.5m), `peak_dd_mn` mean -₱126.0m, `P(cumulative breakeven <= 24mo)=0%`,
  `P(stable unit loss>4%)=20%`, `P(M36 cumulative loss)=23%`. No fix needed: `TRACKED` output
  fields and `Overrides` still match current `engine_v5.py` exactly — `annualFee`/
  `paySegMix0End` are DEFAULTS-level parameters read inside `simulate()`, not stochastic-layer
  overrides, so there was nothing for the MC shock layer to go stale against.
- **New `tests/audit.js` TEST 18 (18a-18e)** exercises `monteCarlo()` itself end-to-end (never
  `simulate()` in isolation), all PASSED:
  - **18a determinism** — `monteCarlo(DEFAULTS,30,123)` called twice is byte-identical,
    field-for-field, across all 30 runs (proven, not assumed, for the seeded `mulberry32` PRNG).
  - **18b shock-stream bounds/finiteness** — since `monteCarlo()`'s return value exposes only
    each run's `simulate()` output, not the underlying `demandPath`/`lossMult`/`dqShift`/
    `churnMult` shocks, this sub-test re-derives the shock stream with a verbatim copy of
    `mulberry32`/`gauss` from `model.js`, consuming the RNG in the exact call order `monteCarlo`
    does (39 draws/run: 36 for `demandPath`, then `lossMult`, `dqShift`, `churnMult`). Across 400
    runs (14,400 demand-path draws): `demandPath` never left `[0.7,1.3]` (observed range
    [0.7222,1.2316]), and `lossMult`/`dqShift`/`churnMult` were always finite with `lossMult`/
    `churnMult` always strictly positive. This duplicates the formula (so it cannot catch a
    formula-level bug in `model.js` itself) but does independently prove the Box-Muller/AR(1)
    construction is numerically stable in practice — no NaN/Infinity from a degenerate draw —
    which was the genuinely open question, not the clamp logic (which is tautologically bounded
    by construction).
  - **18c output sanity** — 300 runs at DEFAULTS: `cum`/`unitLoss`/`netActive` finite for all 36
    months, every run.
  - **18d distributional sanity** — cum NI @M36 across 300 runs: p5=-₱72.2m, p50=₱75.4m,
    p95=₱186.8m — strict `p5<p50<p95` ordering with a ₱259.0m spread, proving the shock layer is
    not degenerate (not silently collapsing every run to the same value).
  - **18e composition with new engine features** — 500 runs (the cockpit's actual N) at current
    DEFAULTS (`annualFeeOn:true`, live `paySegMix0End` drift): 0/500 runs produced any
    non-finite value on any published array, confirming the MC shock layer composes cleanly with
    every feature added this session (Milestones 3c-8), as expected since MC's `shocks` object
    only perturbs `lossMult`/`demandPath`/`dqShift`/`churnMult`, orthogonal to those additions —
    but "should be orthogonal" needed proving, not assuming.
- **New `tests/check_consistency.py` CHECK 6 — JS `monteCarlo()` vs Python
  `run_monte_carlo()` agree STATISTICALLY.** The two engines use different PRNGs (`mulberry32`
  vs `numpy.random.default_rng()`) applying the same perturbation formulas (lognormal σ=0.25
  loss mult, AR(1) φ=0.6/σ=0.05 clipped [0.7,1.3] demand path, normal σ=0.06 dq shift, lognormal
  σ=0.15 churn mult), so bit-identical or run-by-run comparison is impossible by construction —
  the only meaningful check is whether the two independent implementations converge on the same
  underlying distribution. Method: N=500 sims each (JS via `monteCarlo(DEFAULTS,500,4242)`
  through a node subprocess; Python via `run_monte_carlo(P,C,n=500,seed=4242)` imported
  directly), N chosen as a runtime/precision tradeoff (Python's own 1000-sim smoke test takes
  ~27s; 500 keeps the whole `check_consistency.py` run at ~7.3s wall-clock while giving a
  standard error on the mean of ~4.5% of the underlying std deviation). No `scipy` dependency
  added; all tolerance math is a first-principles normal-approximation standard error computed
  with numpy alone. Metrics and PASS criteria: **mean cum NI @M36** and **mean peak drawdown** —
  PASS if `|mean_JS - mean_PY| <= 4*sqrt(se_JS² + se_PY²)` (a pooled 4-sigma band, wide enough to
  absorb N=500 sampling noise, tight enough to flag a GROSS divergence — a wrong sign or a
  missing/dropped shock term would shift the mean by many multiples of a single standard error.
  **Reviewer-identified, disclosed limitation: this band has an asymmetric catch rate** — it is
  near-certain to catch gross bugs but has much less power against a moderate PARAMETER-level
  miscalibration; a lognormal sigma typo of 0.25→0.35, for example, would only shift the mean by
  roughly 3%, comfortably inside a band that is roughly 38% of the mean at N=500. A CHECK 6 PASS
  is not proof the two engines' hardcoded shock-parameter constants (sigma=0.25/0.06/0.15,
  phi=0.6 — each duplicated separately in `src/model.js` and `src/stochastic_v5.py`, with no
  shared-source-of-truth check pinning them equal, unlike `DEFAULTS` itself which CHECK 1 does
  pin) are identical to the last digit — only that the two runtime implementations converge on
  statistically consistent aggregate behavior); **percentile band overlap** (p5/p50/p95 of cum NI
  @M36) — PASS if each engine's median falls inside the other engine's [p5,p95] band, a weaker
  distribution-shape check independent of the mean check; **P(breakeven≤24mo)** — PASS if
  `|p_JS - p_PY| <= max(0.05, 4*sqrt(se_JS²+se_PY²))`, a pooled binomial-proportion SE band with
  a 5-percentage-point floor (the observed probability here is near 0%, which would otherwise
  make a pure-SE band spuriously tight). **Result, all PASSED:** cum NI @M36 mean JS=₱64.20m
  (se=4.31) vs Python=₱61.47m (se=4.07), |diff|=2.73 vs a 23.71 band; peak drawdown mean
  JS=-₱126.12m (se=1.27) vs Python=-₱125.03m (se=0.69), |diff|=1.09 vs a 5.76 band; cum NI @M36
  percentiles JS p5/p50/p95 = -91.5/74.7/202.7 (₱m) vs Python -112.1/67.2/193.1 (₱m), each
  median falls inside the other's band; `P(breakeven≤24mo)` JS=0.0% vs Python=0.0%. This is
  genuine independent-implementation evidence the Python port's stochastic layer has not
  silently diverged from the JS original despite the different PRNG.
- **No engine bugs found.** Neither `src/model.js` nor `src/engine_v5.py` needed any change;
  every finding was an absence of coverage (now closed), not a defect in either engine.
- **Residual gaps / judgment calls, explicitly not resolved here:** (1) the 18b bounds/finiteness
  check duplicates the `mulberry32`/`gauss` formula rather than exercising it via an exported
  hook, so it cannot catch a bug in that formula itself, only in its numerical behaviour in
  practice — closing this fully would require exporting shock internals from `monteCarlo()`,
  which was judged out of scope (a `model.js` change, outside this milestone's ownership); (2)
  CHECK 6's N=500/K=4-sigma choices are a considered but not uniquely-correct tradeoff, AND ARE
  COUPLED — standard error shrinks as 1/sqrt(N), so raising N materially without reconsidering K
  tightens the pooled-SE band and risks turning ordinary independent-RNG sampling noise into a
  spurious failure; K=4 was chosen empirically against this repo's observed variance at N=500,
  not derived algebraically from N, so it must be re-validated (not just rescaled) if N changes.
  A future full run at N=1000+ (matching `stochastic_v5.py`'s own default) would tighten the
  standard errors further at the cost of ~2x runtime; (3) this milestone validates that the two
  engines' stochastic layers agree with each other and are numerically well-behaved — it does
  NOT validate that the underlying shock DISTRIBUTIONS (lognormal σ=0.25 for loss, etc.) are
  themselves well-calibrated to real Philippine credit-card risk; that remains an open pilot
  question, unchanged from every prior milestone's central finding.

Validated end-to-end at HEAD on this checkpoint: `node tests/audit.js` (ALL CHECKS PASSED,
including new TEST 18a-18e), `node tests/audit2.js` (ALL MONEY CHECKS PASSED, unaffected —
Monte Carlo has no money-basis assertions there), `python tests/check_consistency.py` (ALL
CONSISTENCY CHECKS PASSED, including new CHECK 6), `python build/assemble_cockpit.py`
(unaffected — this milestone touched no cockpit-facing source).
