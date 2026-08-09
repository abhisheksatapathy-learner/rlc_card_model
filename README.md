# RLC Model

A revenue, P&L, unit-economics and cross-sell model for a proposed **QRPh-only revolving
credit line** at a Philippine digital bank.

The product is fee-based rather than interest-bearing: the customer gets a spending limit
(starting ~₱5,000, laddering to a ₱20,000 cap), everything spent in a month lands on one
statement, and they pay an 8% processing fee on what they used — no interest if they pay on
time. Late payers face a penalty and a frozen line; large statements can be split into 3- or
6-month instalments.

The model exists to answer one question: **should this launch, and on what terms?**

## The central finding

The product is **highly resistant to credit losses but fragile to demand.** The 8% fee
absorbs a great deal of credit deterioration — losses can triple and it still reaches
profitability. But if customers won't transact at 8% and usage halves, it never breaks even.

The go/no-go question is therefore **willingness-to-pay**, which only a pilot can answer.
Everything in the cockpit is built to let a sceptical reader test that claim by moving the
inputs themselves rather than debating it in the abstract.

## Architecture

`src/model.js` is the **single source of truth**. Its `DEFAULTS` object holds every
parameter; every other artifact is generated from it or validated against it.

```
src/model.js ──┬─→ data/assumptions_v5.json ──→ src/engine_v5.py   (Python reference engine)
               ├─→ data/js_reference.json ────→ build/build_v2_p*.py → dist/*.xlsx
               └─→ inlined into src/cockpit_template.html → dist/*.html  (browser cockpit)
```

Three independent deliverables, mutually validated to machine precision:

| Deliverable | What it's for |
|---|---|
| `dist/RLC_Cockpit.html` | Interactive cockpit for live discussion. Fully self-contained and offline — no CDN, no external fonts, no network calls. |
| `dist/RLC_Model_v2.xlsx` | Live formula-driven workbook (11 tabs, ~9,800 formulas) with a Model Check tab that cross-validates against the engine. |
| `src/engine_v5.py` | Python reference engine + Monte Carlo (`src/stochastic_v5.py`). |

## Quick start

```bash
npm test                              # conservation + money-identity audits
python3 tests/check_consistency.py    # cross-artifact drift check
python3 src/engine_v5.py              # run the Python engine
open dist/RLC_Cockpit.html        # open the cockpit (no server needed)
```

Python dependencies: `pip install -r requirements.txt`. The JS engine and audits have **no
dependencies** — plain node.

## Making a change

`model.js` `DEFAULTS` is authoritative. Any change must propagate to every artifact and be
revalidated. The `Makefile` encodes the sequence:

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
- **Delinquency**: six monthly Markov buckets with cure and EMI-resolution hazards;
  charge-off at bucket 6 (180 DPD), recoveries on a lag.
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
  pre-qualified, behaviour-scored customers for the premium card and lending book. That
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
docs/     METHODOLOGY.md — detailed mechanics and the validation discipline
```

`data/js_reference.json` is a generated file but **is committed on purpose**: the Excel
builders read it at build time, and it is the frozen reference the Python engine is validated
against.

## Notes and limitations

- The cockpit is the most current artifact. The **cross-sell layer exists only in the
  cockpit** — it has not been propagated to Excel or Python.
- The **Timed Shock** feature is implemented in the cockpit and the JS/Python engines, but
  **not** in Excel. Likewise the cockpit's P&L presentation (quarterly columns, common-size
  view, contribution waterfall) has no Excel equivalent.
- The model is deterministic given its inputs; the Monte Carlo layer perturbs loss severity,
  demand, delinquency and churn to produce outcome distributions.
- All figures are Philippine Pesos. Horizon is fixed at 36 months.

## Licence

MIT — see [LICENSE](LICENSE). Most model inputs are placeholder values pending real pilot
data; see the notice in the cockpit and `docs/research/ph-card-rewards-benchmarks.md` before
treating any output as a forecast.
