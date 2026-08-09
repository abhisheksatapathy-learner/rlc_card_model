# Methodology

Detailed mechanics and the validation discipline. See the top-level `README.md` for
orientation, quick start, and repository layout.

## Product being modelled

A physical, network-branded credit card in the Philippines — usable by any issuer (bank or
fintech) evaluating this launch decision, not a description tied to a single institution.
This repository began as a fork of a different product (a QRPh-only revolving credit line,
QRPh being the country's instant-payment QR rail with no Visa/Mastercard involvement and
therefore no interchange), and has evolved substantially since. `docs/project-milestones.md`
records the full milestone-by-milestone history of that evolution (Milestones 2 through 7);
this section describes the current state only. `src/model.js`'s `DEFAULTS` object is the
authoritative parameter set — verify any figure below against it before relying on it.

Economics are **interchange- and interest-based**, not fee-based:

- Spending limit starts at ~₱5,000 and ladders to a ₱20,000 cap on a review cycle.
- Everything spent in a month is billed on a single statement.
- The issuer earns **scheme interchange** on domestic and international transactions
  (`ichgDom`, `ichgIntl`, `intlShare`, `schemeBps`, `schemeTxnFee` — Milestone 2, replacing
  the original fork's flat 8% processing fee at unchanged product size), net of a scheme cost
  line (`schemeC`) for Visa/Mastercard assessment and switching fees.
- A statement not paid in full **carries a revolving balance that earns interest**
  (`revInt`), capped at the BSP Circular 1165 (19 Jan 2023) ceiling of 3%/month (36%/year) on
  unpaid outstanding balance (`apr`, bounded by `aprCap`; Milestone 3a).
- Payment behaviour is **not** a single pooled revolve/repay rate. The revolving book is split
  into three performing payment-behaviour segments — full-payer, partial, minimum — each
  migrating monthly on a row-stochastic matrix and repaying at its own rate (Milestone 3c; see
  "Payment-behaviour segments" below).
- **BSP-floored minimum payment** — `minPayRate`/`minPayFloor` — replaces the original fork's
  "pay in full or go delinquent" rule; the minimum-payment segment still repays at least the
  regulatory floor every month.
- Delinquency ages through a six-bucket cascade; a cured balance returns to the revolving book
  as performing debt rather than being written off or converted to an instalment product (see
  "Cure re-route" below).
- **Rewards** accrue on eligible spend at an earn rate (`rwdEarnRate`, currently shipped at 0
  pending a sourced redemption-value figure — see "Rewards" below).
- **Annual-fee revenue** (`annualFee`, `annualFeeOn`) is billed to surviving accounts at their
  12/24/36-month anniversaries (Milestone 7; see "Annual fee" below).
- **Instalment (EMI) conversion has been fully retired from the engine** (Milestone 5b). It
  was a relic of the original QRPh revolving-credit-line fork with no place in a physical
  credit-card model; see "EMI retirement" below for what changed and why.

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

Six monthly Markov buckets. Each month a fraction of the delinquent stock cures — at the
shipped default (`cureToRevBal: true`) returning to `revBal` as performing debt, see "Cure
re-route" below — or ages one bucket further; balances surviving bucket 6 charge off at 180
DPD. Recoveries arrive on a lag as a percentage of charged-off principal.

Delinquency inflow (`dqIn`) is derived from terminal unit loss, grossed up for the share of
inflow that will ultimately cure (via the `hzC`/`hzE` cure hazards, `phiC`/`phiE`) rather than
charge off — `dqInStmt = lossP / dqDenom`, where `dqDenom = (1 - phiC - phiE) + phiE * dCu`.
As of Milestone 3b, credit losses are founded on total credit exposure (billed statement
volume PLUS the opening revolving balance), not statement volume alone: `dqIn = dqInStmt +
dqInBal`, both charged through the same six-bucket cascade with no double-count.

### EMI retirement (Milestone 5b)

Through Milestone 5a, the engine carried a separate EMI (instalment-conversion) sub-book, fed
by planned conversions off good statements and (depending on `cureToRevBal`) cure-path
conversions out of delinquency, amortised on blended 3-/6-month reducing-balance annuity
factors. **As of Milestone 5b, EMI has been deleted from the engine entirely** — it was judged
a relic of the original QRPh revolving-credit-line fork with no place in a physical
credit-card model, and no engine code path reads `emiRate`, `convFee`, `t3`, `plannedEmi`, or
`dPl` any longer. `dCu` is the one exception kept live: it is not EMI-specific and still feeds
`dqDenom` above regardless of EMI's existence.

The retired keys remain in `DEFAULTS` as inert placeholders (not deleted), following the same
precedent already set for `floatm`/`revolveRate`/`payRate` — historical Excel-builder rows and
the milestone decision record still reference them, and removing the keys outright would
shrink the `DEFAULTS` key-set check `tests/check_consistency.py` guards. Do not read their
presence in `DEFAULTS` as evidence EMI is a live feature.

`cureToRevBal: false` (the flag governing what happens to a cured delinquent balance — see
"Cure re-route" below) was redefined at the same time: since it can no longer feed a
now-deleted EMI conversion, it instead routes the cured balance to immediate charge-off with
no recovery lag — a genuinely conservative alternative to the shipped default
(`cureToRevBal: true`), not a reproduction of any prior milestone's behaviour.

### Dual-basis P&L

- **Management basis** — credit cost is the cash charge-off net of recoveries.
- **Statutory basis (PFRS 9)** — expected credit losses are provisioned upfront against the
  delinquent stock, the performing revolving balance (`eclRev`) and the funded float
  (`eclFloat`), using a coverage ladder by bucket. (`eclEmi` was retired alongside EMI —
  Milestone 5b — and is no longer read; kept as an inert `DEFAULTS` key for the same
  key-set-stability reason as the other retired EMI fields.)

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

### Cure re-route (Milestone 5a)

**Historical note:** this section describes the Milestone 5a decision and its mechanics as
they stood relative to the Milestone 3d engine, including the (since Milestone 5b, deleted)
`emiOrig`/`revConv`/`dBlend` EMI variables it re-routed money away from. See "EMI retirement"
above for the current, post-Milestone-5b state — `cureToRevBal: false` no longer feeds an EMI
book at all; it now charges the cured balance off immediately instead.

Through Milestone 3d, a cured delinquent balance never returned to `revBal`. The six-bucket
`dq[]` cascade splits each month's pre-update stock into three disjoint pieces via two cure
hazards, `hzC` and `hzE`: `co` (charges off), `cureF` (the `hzC` share, which simply vanished
— implicitly "paid off" with no booking at all), and `cureE` (the `hzE` share, which fed
`emiOrig` — implicitly "converted to EMI"). Neither leg was ever booked as cash received.

**Milestone 5a changes only the `cureE` leg.** `cureToRevBal: true` (the shipped default)
routes it back into `revBal` as **PERFORMING debt** instead of into `emiOrig` — it is still
owed and still earns interest, but it is not booked as cash received and not charged off.
It lands specifically in the `minimum` payment segment (`segBal[2]`/`segAcct[2]`, see
"Payment-behaviour segments" above): a customer who has just cured a delinquency episode is
behaviourally unlikely to be a full payer, so distributing the new balance across all three
segments (or defaulting it into `full`) would misrepresent the population. Because the
matching accounts (`emiResAcct`, the `hzE` share of blocked accounts) route into
`segAcct[2]` in the same step, money and accounts move together — the same discipline the
account state machine has enforced since Milestone 3a. `cureF`'s treatment (the `hzC` leg) is
**unchanged** — it still vanishes with no booking; this milestone touches only the
EMI-conversion leg.

**This money/account coupling is arithmetic symmetry, not population symmetry.** The two
sides move together within the same flag branch and the same loop iteration — that is what
TEST 14e proves, and it proves it correctly on both the money and account legs — but the
underlying pools they draw from are not identical. The money side (`cureE`, via `dqPrevTot =
sum(dq)`) is fed by `dqIn = dqInStmt + dqInBal`, i.e. both statement-sourced AND
balance-sourced delinquency (`src/model.js` around lines 355-356, 373). The account side
(`emiResAcct`, via `blkPrev`/`blkAcct`) is fed only by `inflowAcct = transactingPre *
pdqAcct`, where `pdqAcct = dqInStmt / stmt` — statement-sourced only, a Milestone 3b judgment
call explicitly flagged at the time because the balance-sourced share "has no independent
account-level basis" (`src/model.js` around lines 544-550). This gap predates Milestone 5a
and is not introduced by it; 5a is simply the first milestone to route real pesos through the
newly-created `segAcct[2]`/`segBal[2]` pairing, which is why the caveat needs stating here.
The practical consequence: the pesos-per-account of the freshly-cured segment-2 cohort is not
tightly grounded, since the money and account populations are not identical. This is recorded
as an open gap and a candidate for a future milestone, not a defect in 5a's re-route itself.

**Naming note, not a code change:** `src/engine_v5.py:356` names the dq money-bucket total
`blkPrevBal` (`blkPrevBal = sum(dq)`), which reads as easily confusable with the account-side
`blkPrev`/`blkAcct` defined later in the same file (`src/engine_v5.py:549-555`) — the money
and account totals are two distinct variables with similar names. The arithmetic is correct
in both Python and JS; this is flagged purely as a naming-clarity item for a future tidy-up,
not acted on here.

**The flag is the guard.** `cureToRevBal: false` reproduces every prior milestone
bit-for-bit — `tests/fixtures/model_3d_frozen.js` is a frozen snapshot of the engine
immediately before this change, and `tests/audit.js` TEST 14a asserts the flag-off path
matches it array-for-array to `~1e-12`. This is the same additive-change discipline
`rwdEarnRate = 0` established in Milestone 3d: ship the new behaviour live, but prove it can
be switched off back to exactly the old behaviour.

**No-double-count is the crux, not a formality.** A peso leaving `dq[]` via the `hzE` hazard
must arrive in `revBal` exactly once, and must not simultaneously still be treated as an EMI
origination. This holds because: (1) `co` is drawn only from bucket 5's non-cure residual and
never touches `cureF`/`cureE` at all — proven independently from published `dqTot`/`dqIn`/
`co`/`cureF`/`cureE` in TEST 14c; (2) `emiOrig`/`dBlend`/`revConv` all read a `cureToEmi`
term that is exactly zero under `cureToRevBal: true`, so `cureE` cannot also land in the EMI
book — proven by reconstructing `emiOrig` from `stmtResidual` alone (no `cureE` term) and
matching the published array exactly in TEST 14d; and (3) an independent reconstruction of
"money leaving `dq[]` via `hzE`" (from the `dqIn` history and hazards) matches an independent
reconstruction of "money arriving in `revBal`" (the roll-forward residual of `revBal`/
`revInt`/`revCarried`/`revRepaid`/`revDq`) every month, in TEST 14b.

**The economic consequence, reported separately, not blended into one number** (see
`docs/project-milestones.md`, Milestone 5a section, for the exact figures): the revolving
book is larger, which raises both interest income and credit exposure. Cumulative net credit
losses over the 36-month horizon are actually *lower*, because the cure-path leg no longer
carries the EMI book's higher, front-loaded default rate (`dCu`) — it now faces the same
balance-sourced delinquency draw (`revDq`) as any other revolving balance. **This is not
evidence the enlarged book is safer.** `eclRev` (the stage-1 PFRS 9 coverage rate applied to
the performing revolving balance) remains an uncalibrated **PLACEHOLDER** (0.02), applied
identically to a freshly-cured balance as to any other `minimum`-segment balance — even
though a customer who just cured a delinquency episode is behaviourally a worse credit risk
than the book average. If anything, the smaller measured NCL is a signal that `eclRev`
coverage on the now-larger book needs *more* scrutiny, not less.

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

### Annual fee (Milestone 7)

A new revenue line, `annFeeRev`, billed to surviving accounts at their 12/24/36-month
anniversaries — never at origination — and added additively into `pretax`/`ptS`, controlled
by an `annualFee`/`annualFeeOn` toggle pair.

- **Billing mechanic.** The billed population at each anniversary is `tot[v-1] * surv` — the
  same vintage-level, churn-survival-only account count `act` already uses, deliberately
  *without* the further usage-based dampening `act` applies, since this is a stock
  (membership) fee, not a usage fee. Per-vintage charge-off is not tracked at the vintage
  level in this model (charge-off status lives only at the portfolio level, via
  `goodAcct`/`blkAcct`), so the billed population is a modest overstatement — it can include
  some accounts that will charge off before their next anniversary.
- **`annualFee` DEFAULT = ₱2,000/year**, sourced from real Philippine issuer fee tables —
  specifically the Security Bank Classic entry-tier figure, close to the BPI mass-market
  cluster's midpoint (`docs/research/ph-card-annual-fees.md`, sourced directly off BPI's and
  Security Bank's published fee schedules, with a qualitative first-year-waiver confirmation
  from RCBC). This is a single entry-tier reference point, not a blended average across
  issuers or tiers, and is an explicit **PLACEHOLDER** pending calibration to a specific
  product's target tier — the same discipline `ichgDom`/`apr`/`rwdEarnRate` already carry.
  `annualFeeOn` defaults `true`: all three sourced issuers charge an annual fee on their
  mass-market primary cards after a first-year waiver, with fee-free products existing only as
  a minority of each issuer's lineup.
- **Two disclosed simplifications, both inflating the headline in the same direction.** (1)
  `annFeeRev` is kept out of `revTot`/the gross-receipts-tax (GRT) base — added as its own
  line directly in `pretax`/`ptS`, mirroring the existing `rwd`/fraud precedent — so annual-fee
  revenue is not subject to GRT in this model; real-world GRT treatment of card fee income was
  not verified. (2) The fee is booked as fully billed == fully collected at every anniversary,
  with no waiver, dispute, or write-off modelled. Both simplifications overstate `annFeeRev`
  and net income relative to reality, in the same direction as each other — see the caveat in
  the README's "central finding" section before treating the resulting breakeven as resolved.
- **Economic consequence, at DEFAULTS.** Toggling `annualFeeOn` from `false` to `true` moves
  cash-basis cumulative net income at month 36 from a loss to a modest profit and, for the
  first time in this model's history, produces an **in-horizon cash-basis and operating
  breakeven**. The more conservative **statutory (PFRS 9) basis still does not break even**
  even with the fee switched on — its heavier ECL/provisioning drag is not overcome by the
  added fee revenue alone. See `docs/project-milestones.md`'s Milestone 7 section for the
  exact cumulative figures and month-of-breakeven values; this is a structurally correct
  mechanic responding to an uncalibrated placeholder fee level, not a demand-elasticity
  finding, and does not by itself answer whether Philippine cardholders would accept a fee at
  this level.
- **Open gap:** the cockpit UI does not yet expose an `annualFee`/`annualFeeOn` toggle to the
  reader — it is wired into both engines but not yet into `src/cockpit_template.html`.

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
- The annual-fee mechanic (`annualFee`/`annualFeeOn`, Milestone 7) is wired into both engines
  but has no cockpit UI toggle yet — the cockpit cannot currently be used to explore the
  fee-on/fee-off comparison interactively.
- The annual-fee model's GRT-exclusion and full-collection (no waiver/write-off) assumptions
  are both unresolved for lack of a sourced correction rate, and both overstate net income in
  the same direction — see "Annual fee" above.
- `rwdEarnRate` ships at 0 — the shipped baseline P&L omits real rewards cost entirely, pending
  a sourced per-point redemption value (`docs/research/ph-card-rewards-benchmarks.md`).
- There is no written investment memorandum in this repository — the deliverables are the
  model artifacts.
