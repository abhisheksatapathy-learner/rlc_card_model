# Methodology

Detailed mechanics and the validation discipline. See the top-level `README.md` for
orientation, quick start, and repository layout.

## Product being modelled

A QRPh-only revolving credit line at a Philippine digital bank. QRPh is the country's
instant-payment QR rail — there is no Visa/Mastercard involvement, so there is effectively no
interchange revenue (a nominal issuer share is carried as a memo line only).

Economics are **fee-based, not interest-bearing**:

- Spending limit starts at ~₱5,000 and ladders to a ₱20,000 cap on a review cycle.
- Everything spent in a month is billed on a single statement.
- The customer pays an **8% processing fee** on what they used. No interest if paid on time.
- **No minimum payment** — pay in full or go delinquent.
- Delinquency triggers a penalty rate and a frozen line.
- Large statements can be converted to 3- or 6-month instalments (EMI) for a conversion fee.

## Engine mechanics

### Cohort structure

A monthly cohort engine over a 36-month horizon. Each origination vintage is aged forward;
for every calendar month the engine loops over all live vintages and accumulates billed
volume, active accounts, surviving accounts and terminal losses by vintage age.

Billed volume for a vintage is the product of: accounts originated, survival to date, the
active-share curve, the billed-share curve, the average limit from the ladder, a calendar
seasonality factor, and the demand multiplier.

### Curves

`data/curves.json` holds five arrays consumed by all engines:

| Curve | Indexed by | Meaning |
|---|---|---|
| `act` | account age | share of accounts transacting |
| `bil` | account age | share of limit billed when transacting |
| `mat` | account age | loss maturity — how risk develops as an account seasons |
| `cal` | calendar month | portfolio-level risk drift over time |
| `sea` | calendar month (mod 12) | seasonality; holiday peak ≈1.28×, early-year trough ≈0.88× |

Seasonality is the reason quarters do not split an annual total evenly.

### Funnel and origination

Two channels — own base (the bank's existing customers) and open market (paid acquisition) —
each modelled as a **finite pool** worked through monthly at a take-up hazard, with a ramp-in
period. The six stages are: base → applied → KYC passed → credit check passed → approved →
activated.

Cost derivation follows the funnel honestly: bureau checks are pulled at the credit-check
stage on **every** application including those later declined, so bureau cost per *activated*
customer is a multiple of the per-pull price. Open-market CAC is
`costPerApp / (kyc × credit × approve × activate)`.

This creates the growth–risk coupling that matters strategically: tightening the approval
rate lowers open-market losses but mechanically raises cost per activated customer, because
the same marketing spend now yields fewer funded accounts.

### Delinquency and loss

Six monthly Markov buckets. Each month a fraction of the delinquent stock cures (returns to
good standing) or resolves via EMI conversion; the residual ages one bucket. Balances
surviving bucket 6 charge off at 180 DPD. Recoveries arrive on a lag as a percentage of
charged-off principal.

Delinquency inflow is derived from terminal unit loss, grossed up for the fee and for the
share of inflow that will ultimately cure rather than charge off.

### EMI sub-book

Instalment conversions from two sources: planned conversions off good statements, and
cure-path conversions out of delinquency (which carry a higher default rate). Blended
reducing-balance annuity factors across the 3- and 6-month tenors give interest and principal
per vintage month; defaults are recognised on a tenor-dependent lag.

### Dual-basis P&L

- **Management basis** — credit cost is the cash charge-off net of recoveries.
- **Statutory basis (PFRS 9)** — expected credit losses are provisioned upfront against the
  delinquent stock, the EMI book and performing float, using a coverage ladder by bucket.

Both bases are reported. They diverge sharply under stress, and that divergence is
economically meaningful rather than an artifact: a loss spike hits the statutory P&L
immediately via the ECL stock build, but does not hit cash until charge-offs mature six
buckets later.

### Account state machine

Separate from the peso-denominated buckets, the engine tracks account **counts** through a
state machine:

- Accounts enter in good standing.
- Good-standing accounts may go delinquent (blocked) or churn voluntarily.
- **Churn applies only to good-standing accounts** — a delinquent customer owes money and
  cannot simply leave.
- Blocked accounts either cure back to good standing or age through to charge-off, which is a
  permanent exit.

The conservation identity

```
cumGross = goodAcct + blockedAcct + churnedCum + chargedOffCum
```

holds every month to ~1e-15 and is asserted by `tests/audit.js`. The money-side hazards and
the account-side hazards are driven by the same variables, so the two representations cannot
silently diverge.

"Net active" (the headline user number) is good-standing accounts scaled by the transacting
share — it deliberately excludes blocked accounts, which are still on the books but not
transacting.

### Payment-behaviour segments (Milestone 3c)

Real card payment behaviour is strongly bimodal — not well captured by a single average
repayment rate on a pooled balance. The revolving book is split into three **PERFORMING**
states: `full` (pays the statement in full), `partial`, and `minimum`. Accounts and balance
both migrate monthly on a row-stochastic 3x3 matrix, and each state is repaid at its own rate,
subject to the same BSP minimum-payment floor applied per state rather than pooled.

Delinquency is **not** a fourth state. The matrix governs performing accounts only — an
account that stops paying leaves the matrix into the existing six-bucket `dq[]` cascade via
the same inflow path every other delinquency uses, and re-enters on cure. Two representations
of delinquency would double-count it; this keeps there to being exactly one.

The matrix's **stationary distribution** — where the segment mix converges if held constant
long enough — is a calibration anchor: it tells you what the book looks like at steady state
independent of the starting mix, and is a natural check point against real portfolio data
once it exists.

All three segment parameters (the origination mix, the per-segment repayment rates, and the
migration matrix) are **PLACEHOLDER**, pending pilot data, the same status `revolveRate` and
`payRate` carried before they were retired as inputs in this milestone.

### Rewards (Milestone 3d)

Rewards are modelled as an **earn-rate accrual against spend**: `eligibleSpend = billed *
rwdEligibleShare`, `rwd = eligibleSpend * rwdEarnRate`. `billed` is the exact same spend base
`revIchg` (interchange) is computed on — reused directly, never recomputed in a parallel
expression, so the two legs cannot silently diverge.

There is deliberately **no redemption liability, no breakage, and no points inventory**. This
implicitly assumes 100% of accrued rewards are eventually redeemed at full accrued value —
conservative by construction, since real programs breakage some points and never see 100%
redemption. The direction of the resulting error (this design overstates rewards cost) is
known and accepted rather than modelled away.

**Cash timing:** the rewards cash outflow is recognised in the SAME month as the accrual, so
the cash and statutory bases stay coincident for this line specifically — unlike credit cost,
which diverges across bases via the ECL/`prov` mechanism (see "Dual-basis P&L" above). A future
redemption-liability milestone, which would model points earned this month but redeemed in a
later one, is the natural refinement of this simplification; it is not scheduled here.

**Shipped default `rwdEarnRate = 0`, by explicit decision.** PH card earn rates are sourced
(`docs/research/ph-card-rewards-benchmarks.md`, clustering around 1 point per PHP20-35), but
per-point redemption value was not sourced for any card, so no defensible effective cost rate
is derivable. Shipping a non-zero rate would launder an unsourced number into a launch
decision with false precision. Zero is the honest placeholder until Section B of that research
document is filled. **This means the shipped baseline P&L still omits rewards cost entirely
and must not be read as complete** — every headline cumulative-NI figure quoted elsewhere in
this document and in `docs/project-milestones.md` predates a real rewards charge.

An illustrative (not calibrated) sweep of `rwdEarnRate` in `tests/audit.js` shows the leverage
of this cost line, expressed as a share of cumulative interchange income — see the Milestone
3d section of `docs/project-milestones.md` for the results and the same caveat repeated there.

### Timed shock

A crisis that **arrives, bites, and passes** — distinct from the sustained scenario buttons,
which shift an assumption for the whole horizon.

Four dials fire independently, each with its own start month, onset ramp, hold period and
recovery window: credit severity, origination pause, cure suppression, and demand.

Two design decisions worth recording:

1. **Credit severity is specified as a target loss *level*, not a multiplier.** Because the
   billing side of the engine is independent of losses, unit loss scales linearly with the
   loss multiplier — so a target level can be solved exactly in one pass
   (`multiplier = target / base_unit_loss`). A fixed multiplier would imply different loss
   levels depending on when the shock landed; a level does not.

2. **"Blocked customers churn permanently" is implemented as cure suppression.** A blocked
   account cannot leave without paying or defaulting, so the mechanism is that fewer cure and
   more age through to charge-off. This requires no new state, leaves the conservation
   identity untouched, and keeps the money and account sides automatically in sync.

The shock lives entirely in the optional `shocks` argument to `simulate()` and is **off by
default**, so the base case and every validation target are unaffected by its existence.

### Cross-sell (feeder economics)

The strategic case for the product is that it manufactures a large base of pre-qualified,
behaviour-scored customers with proven repayment history, who then graduate to premium cards
and larger loans. Cross-sell-ready leads are accounts with six or more months of clean
full-payment history.

That value is estimated on a market-linked LTV basis and sits **outside** the product P&L —
it is deliberately not used to make the product's own economics look better.

## Validation discipline

`src/model.js` `DEFAULTS` is the single source of truth. Every change follows this sequence,
and skipping a step leaves an artifact silently stale:

1. Edit `src/model.js` `DEFAULTS`.
2. `node build/regen_reference.js` — regenerate `data/assumptions_v5.json` (which the Python
   engine reads) and `data/js_reference.json` (which Excel and the parity checks validate
   against). **This must run before step 4.**
3. `node tests/audit.js && node tests/audit2.js && node tests/reduction.js` — conservation
   and money identities, plus (Milestone 3c) the degenerate-reduction regression that pins
   the segmented payment model back onto the frozen Milestone 3b engine under a
   parameterisation that collapses the three segments to 3b's pooled `revolveRate`/`payRate`.
4. `make excel` — rebuild the workbook in five ordered passes, then recalculate and confirm
   zero formula errors and all Model Check rows reading OK.
5. `python3 build/assemble_cockpit.py` — reassemble and re-harden the cockpit. Hardening is
   not optional: strip external font links, map font families to system stacks, verify zero
   `http(s)://` references remain and that every script block parses.
6. `python3 tests/check_consistency.py` — confirm no artifact drifted.

`make all` runs the non-Excel path end to end.

### Why `check_consistency.py` exists

The failure mode this project actually hit was not a modelling error — it was a `DEFAULTS`
change propagating to some artifacts but not others, leaving a hardcoded value in an Excel
builder and a stale shipped binary that both looked fine in isolation. The consistency test
compares the source of truth against the assumptions mirror, the Excel builder's hardcoded
input table, and the parameters inlined into the shipped cockpit, and fails loudly on any
disagreement.

## Known gaps

- The cross-sell layer exists only in the cockpit; it has not been propagated to Excel or
  Python.
- The Timed Shock feature exists in the cockpit and both engines, but not in Excel.
- The cockpit's P&L presentation (quarterly columns, common-size view, contribution
  waterfall, per-line explanatory sublines) has no Excel equivalent.
- There is no written investment memorandum in this repository — the deliverables are the
  model artifacts.
