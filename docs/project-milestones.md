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
