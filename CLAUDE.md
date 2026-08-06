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
  `revBal[t] == revBal[t-1] + intBilled[t] + revCarried[t] - revRepaid[t] - coFromRev[t]`
  holds to ~1e-12 or better every month (`audit.js` TEST 10), the same way `cumGross =
  goodAcct + blockedAcct + churnedCum + chargedOffCum` holds for accounts (TEST 1). Any
  change touching the revolver roll-forward must preserve it.
- **`coFromRev` is an interim proxy** — the revolving book is written down at the
  portfolio's current statement charge-off intensity (`co / stmt`). It books no new P&L
  cost (the existing `co`/`ncl` machinery already books that loss); it is a balance-side
  write-off only, pending Milestone 3b re-founding `dqIn` on balance.
- **Deferred to Milestone 3b, deliberately not done here:** the `floatA`/`revBal` funding
  overlap (both currently sit in `assets` uncombined), and revolver ECL (`revBal` is in
  `assets`/`cof` but not `ecl`). Do not add either without a Master decision first.
- `fullpayShareByCohort`/`profiles` (the cross-sell full-pay share) is unchanged in 3a —
  a revolver split arguably affects it, but that is out of scope pending a Master decision.
