# PH Credit-Card Launch Model

An open financial-modeling engine for evaluating the launch of a **physical, network-branded
credit card in the Philippines** — interchange, revolving interest at the BSP-capped APR,
rewards cost, and annual-fee revenue. It is built to be reusable: any issuer (bank or fintech)
weighing this decision can substitute their own assumptions into the same engine rather than
rebuild one from scratch. The worked examples below use an anonymized "a bank" as an
illustrative subject, consistent with how the rest of this repository handles it — the tool
itself is not tied to any single institution.

This repository began as a fork of a different product (a QRPh-only revolving credit line
charging a flat 8% processing fee, with no interchange and no interest) and has since evolved
substantially into the current card model. See `docs/project-milestones.md` for the full,
milestone-by-milestone history of that evolution.

The model exists to answer one question: **should this launch, and on what terms?**

## What the model covers

Read `src/model.js`'s `DEFAULTS` object for the authoritative, current parameter set — that
file is the single source of truth. As of the latest milestone, the product being modelled is:

- **Interchange revenue** on domestic and international scheme transactions (`ichgDom`,
  `ichgIntl`, `intlShare`, `schemeBps`, `schemeTxnFee`), replacing the original fork's flat
  processing fee. These are placeholder rates pending real scheme/network calibration.
- **Revolving interest income**, capped at the BSP Circular 1165 (19 Jan 2023) ceiling of
  3%/month (36%/year) on unpaid outstanding balance (`apr`, hard-bounded by `aprCap`). Payment
  behaviour is not a single average revolve rate — it is split into three payment-behaviour
  segments (full-payer, partial, minimum), each carrying and repaying its balance differently.
- **Rewards cost**, modelled as an earn-rate accrual against eligible spend (`rwdEarnRate`,
  `rwdEligibleShare`). This currently ships at **`rwdEarnRate = 0`** by explicit decision —
  PH card earn rates were sourced (see `docs/research/ph-card-rewards-benchmarks.md`), but
  per-point redemption value was not, so no defensible effective cost rate exists yet. The
  shipped baseline P&L therefore still omits real rewards cost.
- **Annual-fee revenue**, billed to surviving accounts at their 12/24/36-month anniversaries
  (`annualFee`, `annualFeeOn`). The ₱2,000/year default is sourced from published BPI and
  Security Bank fee schedules (see `docs/research/ph-card-annual-fees.md`) and is a single
  entry-tier reference point, not a calibrated blended figure.
- **Instalment/EMI conversion has been fully retired from the engine.** It was a relic of the
  original QRPh revolving-credit-line fork and had no place in a physical credit-card model;
  the DEFAULTS keys are kept only as inert historical placeholders (see `src/model.js` and
  `docs/project-milestones.md`'s EMI-retirement milestone for the removal record). Do not read
  EMI as a live feature of this model.

## The central finding

Run against the model's **default illustrative configuration**, the product is **comparatively
resistant to credit losses but fragile to demand.** Losses can multiply several times over and
the model still absorbs it; but if customers won't spend and revolve at anywhere near the
assumed rate, it struggles to reach profitability. The go/no-go question this repeatedly
surfaces is **willingness-to-pay and willingness-to-spend**, which only a pilot can answer.
Everything in the cockpit is built to let a sceptical reader test that claim by moving the
inputs themselves — substitute your own assumptions rather than treat these defaults as a
verdict about any specific institution's decision.

**One further, newer result worth stating carefully.** Adding annual-fee revenue is, on its
own, enough to flip the *default* configuration into an in-horizon cash-basis breakeven for the
first time in this model's history — cumulative net income at month 36 moves from negative to
modestly positive when the fee is switched on. **This does not resolve the demand-fragility
question above.** It rests on an explicitly uncalibrated placeholder fee level (₱2,000/year)
with no waiver, attrition, or non-collection modelled — the fee is booked as fully billed and
fully collected at every anniversary, which is optimistic. And the more conservative statutory
(PFRS 9 provisioning) basis still does **not** break even even with the fee switched on. Treat
this as a structurally correct mechanic responding to an unvalidated input, not as evidence the
launch decision has been resolved.

## Architecture

`src/model.js` is the **single source of truth**. Its `DEFAULTS` object holds every parameter;
every other artifact is generated from it or validated against it.

```
src/model.js ──┬─→ data/assumptions_v5.json ──→ src/engine_v5.py   (Python reference engine)
               ├─→ data/js_reference.json ────→ build/build_v2_p*.py → dist/*.xlsx
               └─→ inlined into src/cockpit_template.html → dist/*.html  (browser cockpit)
```

Three independent deliverables, mutually validated to machine precision:

| Deliverable | What it's for |
|---|---|
| `dist/RLC_Cockpit.html` | Interactive cockpit for live discussion, including a Research tab presenting sourced Philippine credit-card market data. Fully self-contained and offline — no CDN, no external fonts, no network calls, no browser storage. |
| `dist/RLC_Model_v2.xlsx` | Live formula-driven workbook (11 tabs, ~9,800 formulas) with a Model Check tab that cross-validates against the engine. |
| `src/engine_v5.py` | Python reference engine + Monte Carlo (`src/stochastic_v5.py`). |

The filenames above (`RLC_Cockpit.html`, `RLC_Model_v2.xlsx`) are historical, inherited from
this repository's original fork name, and have not been renamed — they refer to the current
card model, not the retired revolving-credit-line product.

## Quick start

**Windows** (PowerShell — no GNU make or `python3` on PATH required):

```powershell
.\make.ps1 all       # regen -> JS audits -> cockpit assembly -> consistency check
```

Or step by step, see `make.ps1 <target>` for the individual targets (`regen`, `test`,
`cockpit`, `check`, `excel`), which mirror the Unix `Makefile` sequence below.

**Unix / macOS**:

```bash
npm test                              # conservation + money-identity audits
python3 tests/check_consistency.py    # cross-artifact drift check
python3 src/engine_v5.py              # run the Python engine
open dist/RLC_Cockpit.html            # open the cockpit (no server needed)
```

Python dependencies: `pip install -r requirements.txt`. The JS engine and audits have **no
dependencies** — plain node.

## Making a change

`model.js` `DEFAULTS` is authoritative. Any change must propagate to every artifact and be
revalidated.

Windows:

```powershell
.\make.ps1 all
```

Unix, via the `Makefile`:

```bash
make all      # regen → test → cockpit → check
```

Or step by step:

```bash
node build/regen_reference.js         # 1. regenerate derived data from model.js
node tests/audit.js                   # 2. conservation identities
node tests/audit2.js                  #    money identities
python3 build/assemble_cockpit.py     # 3. reassemble + offline-harden the cockpit
make excel                            # 4. rebuild the workbook (five ordered passes)
python3 tests/check_consistency.py    # 5. confirm nothing drifted
```

**Order matters.** `regen_reference.js` must run first — the Excel builders and the parity
checks read `data/js_reference.json`, so rebuilding before regenerating validates against a
stale reference.

## Model mechanics

- **Monthly cohort engine**, 36-month horizon. Each origination vintage is aged forward and
  summed for billed volume, actives and losses.
- **Six-stage funnel** on two channels (own base, open market), each a finite pool worked
  through with ramp-in. Bureau cost is charged at the credit-check stage, including on
  applications later declined.
- **Delinquency**: six monthly Markov buckets with cure hazards; charge-off at bucket 6
  (180 DPD), recoveries on a lag. A cured balance returns to the revolving book as performing
  debt (the shipped default) rather than disappearing or converting to an instalment product.
- **Payment-behaviour segments**: the revolving book is split into three performing states —
  full-payer, partial, minimum — that migrate monthly on a row-stochastic matrix and repay at
  different, segment-specific rates, replacing a single pooled revolve/pay rate.
- **Dual-basis P&L**: management (cash charge-offs) vs statutory (PFRS 9 provisions booked
  upfront). The two diverge sharply under stress, which is the point.
- **Account state machine**: good-standing ↔ blocked, with churn only on good-standing
  accounts. Conservation identity `cumGross = good + blocked + churned + chargedOff` holds
  to ~1e-15 and is asserted by the audits.
- **Timed shock** (cockpit): a crisis that starts at a chosen month, holds, then normalises —
  distinct from the sustained scenario buttons. Credit severity is specified as a *target
  loss level* rather than a multiplier, so it lands on exactly that level regardless of when
  the shock fires.
- **Cross-sell**: the product's strategic case is as a feeder that manufactures
  pre-qualified, behaviour-scored customers for a premium card or lending book. That
  value is modelled on a market-linked LTV basis and sits **outside** the product P&L.

## Validation

Two audit harnesses, both required to pass on any change:

- `tests/audit.js` — account conservation every month, non-negativity, monotonic
  cumulatives, zero-loss limiting behaviour, churn-only-on-good-standing, headline sanity.
- `tests/audit2.js` — money identities: revenue components sum to total, pre-tax identity,
  opex components sum, NCL identity, assets identity, determinism, monotonic responses.

Plus `tests/check_consistency.py`, which guards the drift class that has actually bitten this
project: a `DEFAULTS` change landing in some artifacts but not others.

The Excel workbook additionally carries a **Model Check** tab that cross-validates the live
formulas against the engine reference every time the file opens.

## Repository layout

```
src/      model.js (source of truth), engine_v5.py, stochastic_v5.py, cockpit_template.html
data/     assumptions mirror, curve arrays, audited JS reference, Excel address maps
build/    regen_reference.js, assemble_cockpit.py, build_v2_p1..p5.py (Excel, ordered)
tests/    audit.js, audit2.js, check_consistency.py
dist/     the two shipped deliverables (cockpit .html, workbook .xlsx)
docs/     METHODOLOGY.md (mechanics + validation discipline), project-milestones.md (full
          history), research/ (sourced Philippine market-data notes)
```

`data/js_reference.json` is a generated file but **is committed on purpose**: the Excel
builders read it at build time, and it is the frozen reference the Python engine is validated
against.

## Notes and limitations

- The cockpit is the most current artifact. The **cross-sell layer exists only in the
  cockpit** — it has not been propagated to Excel or Python. The cockpit UI toggle for the
  annual-fee mechanic is likewise a known gap, not yet wired into the cockpit inputs.
- The **Timed Shock** feature is implemented in the cockpit and the JS/Python engines, but
  **not** in Excel. Likewise the cockpit's P&L presentation (quarterly columns, common-size
  view, contribution waterfall) has no Excel equivalent.
- The model is deterministic given its inputs; the Monte Carlo layer perturbs loss severity,
  demand, delinquency and churn to produce outcome distributions.
- All figures are Philippine Pesos. Horizon is fixed at 36 months.
- Most model inputs are explicitly labelled **placeholder** values pending real pilot or
  market data — interchange rates, revolve/repayment behaviour, rewards earn rate (currently
  zero), and the annual-fee level chief among them. See the notice in the cockpit and
  `docs/research/` before treating any output as a calibrated forecast.

## Licence

MIT — see [LICENSE](LICENSE). Most model inputs are placeholder values pending real pilot
data; see the notice in the cockpit and `docs/research/ph-card-rewards-benchmarks.md` before
treating any output as a forecast.
