# CLAUDE.md

Working instructions for this repository. Read this before making any change.

## What this is

A revenue, P&L, unit-economics and cross-sell model for a **QRPh-only revolving credit
line** at a Philippine digital bank. Fee-based, not interest-bearing: the customer pays an
8% processing fee on what they spent, with no interest if they pay on time. There is **no
minimum payment** — a statement is paid in full, converted to EMI, or goes delinquent.

The model exists to answer one question: should this launch, and on what terms?

**Central finding to preserve:** the product is highly *resistant to credit losses* (the 8%
fee absorbs a lot) but *fragile to demand* (if usage halves it never breaks even). The
go/no-go question is willingness-to-pay, which only a pilot answers. Do not let changes
quietly erode the ability to demonstrate this.

## The one rule that matters

**`src/model.js` `DEFAULTS` is the single source of truth.** Every other artifact is
generated from it or validated against it. A change that lands in some artifacts but not
others is the failure mode this project has actually hit, more than once.

After ANY change to `DEFAULTS`, run the full sequence — in this order:

```bash
make all     # regen -> test -> cockpit -> check
```

Or explicitly:

1. `node build/regen_reference.js` — regenerates `data/assumptions_v5.json` (Python reads it)
   and `data/js_reference.json` (Excel + parity checks validate against it).
   **This must run FIRST.** Rebuilding anything before regenerating validates against a
   stale reference and will silently "pass".
2. `node tests/audit.js && node tests/audit2.js` — conservation and money identities.
3. `python3 build/assemble_cockpit.py` — reassemble + offline-harden the cockpit.
4. `python3 tests/check_consistency.py` — confirm no artifact drifted.

Excel (`make excel`) is **out of scope by default** — see Scope below.

## Non-negotiables

- **Never edit `dist/` files directly.** They are build outputs. Edit
  `src/cockpit_template.html` and re-run `build/assemble_cockpit.py`. A direct edit will be
  silently overwritten on the next build.
- **Never hand-edit `data/assumptions_v5.json` or `data/js_reference.json`.** They are
  generated. Edit `DEFAULTS` and regenerate.
- **The cockpit must stay fully offline.** No CDN, no external fonts, no network calls — it
  is opened as a local file by executives, sometimes with no internet. `assemble_cockpit.py`
  enforces this (zero `http(s)://`, all script blocks parse). Do not weaken those checks.
- **Audits must pass before any change is considered done.** They are not advisory. If
  `audit.js` Test 8 fails on a headline number after an intentional parameter change, update
  the *target* — but only after confirming the new number is correct and expected.
- **No browser storage in the cockpit** (`localStorage`/`sessionStorage`). State lives in JS
  variables. The file is opened via `file://` where storage APIs behave inconsistently.

## Conventions that are easy to get wrong

- **Timed shock must stay OFF by default.** It lives entirely in the optional `shocks`
  argument to `simulate()`. If it leaked into `DEFAULTS`, every validation target and the
  base case would move. Verify: `simulate(DEFAULTS)` output has no `shk*` keys.
- **Conservation identity** `cumGross = goodAcct + blockedAcct + churnedCum + chargedOffCum`
  holds to ~1e-15 every month. Any change touching the account state machine must preserve
  it. `audit.js` Test 1 asserts this.
- **Churn applies only to good-standing accounts.** A delinquent customer owes money and
  cannot simply leave. Blocked accounts exit only by curing or charging off.
- **Money side and account side share the same hazards.** When changing cure/charge-off
  behaviour, change both (`hzCt`/`hzEt` are applied to the peso buckets *and* the account
  buckets) or the two representations silently diverge.
- **Stock vs flow tables.** The P&L table's quarters SUM to the year (flows). The Funnel's
  customer-groups table quarters DO NOT sum — they are point-in-time snapshots, so
  Q4/Q8/Q12 equal Y1/Y2/Y3. Both are correct; don't "fix" the second one.
- **Credit severity in the Timed Shock is a target LEVEL, not a multiplier** — it solves
  `multiplier = target / base_unit_loss` in one pass, so it lands on exactly that level
  regardless of when the shock fires.

## Repository layout

```
src/      model.js (SOURCE OF TRUTH), engine_v5.py, stochastic_v5.py, cockpit_template.html
data/     assumptions mirror, curves, audited JS reference, Excel address maps  (GENERATED)
build/    regen_reference.js, assemble_cockpit.py, build_v2_p1..p5.py (Excel, ordered)
tests/    audit.js (conservation), audit2.js (money identities), check_consistency.py (drift)
dist/     shipped deliverables: RLC_Cockpit.html, RLC_Model_v2.xlsx  (GENERATED)
docs/     METHODOLOGY.md — mechanics and validation discipline
```

## Scope

- **Cockpit + Python are in scope.** Both are kept in exact agreement (parity ~0).
- **Excel is out of scope unless explicitly asked.** It is one feature-generation behind by
  decision: it has no Timed Shock tab, and none of the newer P&L presentation (quarterly
  columns, common-size view, contribution waterfall, per-line sublines). If asked to bring
  it current, run `make excel` then recalc and confirm all Model Check rows read OK.
- **Cross-sell exists only in the cockpit** — not propagated to Excel or Python.

## Verification habits

- After a cockpit change, actually load `dist/RLC_Cockpit.html` and click through all tabs
  before declaring done. A JS error in one tab blanks that tab silently.
- The cockpit has a load-error safety net that paints a red banner instead of a blank page.
  If you see it, the error text tells you what broke.
- Prefer checking numbers against the engine directly
  (`node -e "const {simulate,DEFAULTS}=require('./src/model.js'); ..."`) over trusting a
  rendered screenshot.

## House style

- Currency is Philippine Pesos (₱) throughout. Horizon is fixed at 36 months.
- Explanatory copy should be plain-language and short — this is read by executives, not
  modellers. Existing sublines are ≤10 words; match that.
- Prefer declarative prose over hedging in any narrative text the cockpit generates.

## Fork status

This repo is a fork of `rlc-model` at commit `4fb67fe`. The product being modelled is
changing to a **physical credit card** (interchange + revolving interest + a rewards
module), but as of Milestone 0 the engine is still **byte-identical** to the RLC original —
no `DEFAULTS` have changed.

- `master` holds the pristine RLC reference, for future `git diff master..card-model`.
- `card-model` is the working branch. All new work lands here.
- On Windows, GNU `make` is absent and `python3` does not resolve — use `.\make.ps1 <target>`
  instead of `make <target>` (same targets: `all`, `regen`, `test`, `cockpit`, `check`,
  `excel`, `clean`).
- `Makefile` and `make.ps1` duplicate the same command sequence. This is a drift risk in a
  repo whose known failure mode is exactly artifacts falling out of sync — if you change one,
  change the other.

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
