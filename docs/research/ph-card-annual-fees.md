# Philippine Credit-Card Annual Fees (Milestone 7 research)

**Retrieval date:** 2026-08-09 (single session).
**Status:** These are raw market observations gathered from public issuer web pages. They are
**NOT calibrated model parameters**. Adoption of any figure below into `src/model.js`
`DEFAULTS` as a PLACEHOLDER is recorded explicitly in that file's comments; recalibrating it
requires a separate, explicit decision. This document changes no model behaviour by itself and
was produced under a research-only mandate, matching the sourcing-rigor standard set by
`docs/research/ph-card-rewards-benchmarks.md`.

**Coverage note (honesty statement):** The two REQUIRED URLs were UnionBank
(`https://www.unionbankph.com/cards-fees`) and BPI
(`https://www.bpi.com.ph/personal/cards/credit-cards/rates-and-fees`). UnionBank was
**blocked (403 Forbidden)** on both a plain fetch and a retry with a standard Chrome
User-Agent string — no UnionBank figures were obtained. This is consistent with a
pre-existing, already-documented UnionBank block (Akamai edge WAF) recorded in
`docs/research/ph-card-rewards-benchmarks.md` for a different UnionBank URL
(`/cards/credit-cards`), so the block is not new or URL-specific — it appears to be a
standing access barrier for this issuer's domain from this environment. BPI's page loaded
successfully (200) and yielded a complete, primary-sourced annual-fee table. Two additional
issuers (Security Bank, RCBC) were checked beyond the required minimum, per the task's
"1-2 more major issuers" allowance, using the identical method — both corroborate BPI's
first-year-waiver, anniversary-billing pattern. No figure below is invented, rounded, or
reconstructed from memory; every figure carries its exact source, retrieval evidence, and a
verbatim quoted snippet as actually captured.

---

## Step 0 — Method

Command pattern used throughout (same as the rewards-benchmarks precedent):
```
Invoke-WebRequest -Uri "<url>" -UseBasicParsing -TimeoutSec 30
```
with a retry using `-UserAgent "Mozilla/5.0 ... Chrome/120.0.0.0 Safari/537.36"` on any 403.

---

## A. UnionBank (required URL — BLOCKED)

`https://www.unionbankph.com/cards-fees` — **403 Forbidden** on both attempts (plain fetch,
2026-08-09; retry with browser User-Agent, 2026-08-09). No response body was returned in
either case ("Response status code does not indicate success: 403 (Forbidden)."). **No
UnionBank annual-fee figures of any kind are in this document.**

## B. BPI (required URL — SOURCED)

`https://www.bpi.com.ph/personal/cards/credit-cards/rates-and-fees` — PRIMARY (issuer), 200
(270584 bytes), retrieved 2026-08-09.

Section heading: "Card membership fees". Verbatim description directly under the heading:
> "Incurred yearly or monthly after the first year of card ownership, upon the card's
> anniversary date, charged for the use of the card and the provision of its services."

This is the single most load-bearing sentence in this document: it states plainly that BPI
bills membership/annual fees starting **after the first year**, on the card's **anniversary
date** — i.e. a first-year waiver followed by anniversary-date billing, not a flat fee charged
at account opening. This directly informed the engine's billing-timing design (charge at
account age 12/24/36, never at origination — see `src/model.js` DEFAULTS/loop comments).

Full sourced fee table (Card type | Principal card | 1st supplementary card | 2nd-6th
supplementary card), verbatim figures:

| Card | Principal (per year unless noted) | 1st supplementary | 2nd-6th supplementary |
|---|---|---|---|
| BPI Signature Card | Php 5,500/year | Free for Life | Php 2,750/year |
| Robinsons Cashback Card | Php 2,500/year | Free for Life | Php 1,250/year |
| BPI Platinum Rewards Card | Php 4,000/year | Free for life | Php 2,000/year |
| BPI Gold Rewards Card | Php 2,250/year | Free for Life | Php 1,125/year |
| BPI Amore Cashback Card | Php 2,050/year | Free for Life | Php 1,025/year |
| BPI Rewards Card | Php 1,550/year | Free for Life | Php 775/year |
| Petron BPI Card | Php 1,550/year | Free for Life | Php 775/year |
| BPI Edge Card | Php 110/month | Free for Life | Php 55/month |
| BPI Family Credit Card | Php 1,350/year | Free for Life | Php 675/year |
| BPI Corporate Card | Php 1,700/year | Not applicable | Not applicable |
| BPI eCredit Card | Free | Free | Free |
| BPI Omni Card | Php 250/month | Free for Life | Php 125/month |
| BPI Free+ Card | Free | Free | Free |

Note every supplementary card's **1st** slot is "Free for Life"/"Free for life" across every
priced tier — the fee-bearing supplementary population is only the 2nd-6th card. This is a
supplementary-card detail, not directly used by the current engine (which does not model
principal/supplementary card splits), but recorded here for completeness/future reference.

The same page, immediately following the fee table, also contains a full "Interest rates and
charges" table (Finance Charge 3%/month nominal, 2.73% effective, except BPI Free+ at
2.5%/2.25%; further rows for Cash Advance and other fee types not transcribed here as out of
scope for an annual-fee document).

## C. Security Bank (optional 3rd issuer — SOURCED)

`https://www.securitybank.com/personal/cards/credit-cards/` — PRIMARY (issuer), 200
(2336205 bytes), retrieved 2026-08-09.

Meta description (site-wide marketing claim): "Find the best rewards, deals, installment, or
cashback credit cards for you. Apply now online and enjoy **ZERO annual fee in your first
year!**" — a second, independent confirmation of the same first-year-waiver pattern found at
BPI.

Card-tile-level confirmations, verbatim:
- "Waived annual fee for the first year" (one tier's benefit bullet).
- "No Annual Fee Forever (no spend condition)" (a different tier — genuinely fee-free, not
  merely first-year-waived).

Full sourced fee table, under FAQ heading "How much is the annual fee of Primary and
Supplementary cardholders of Security Bank credit cards?", explicitly dated in-page "as of
August 29, 2024":

| Fee | WAVE | CLASSIC | COMPLETE CASHBACK PLATINUM | GOLD | NEXT | PLATINUM | WORLD |
|---|---|---|---|---|---|---|---|
| Annual Membership Fee Primary | No annual fee | PHP2,000 | PHP3,000 | PHP2,500 | No annual fee | PHP4,000 | PHP5,000 |
| Annual Membership Fee Supplementary | No annual fee | 1st supp waived for life¹, succeeding PHP1,000 | (similarly tiered, not fully transcribed) | ... | No annual fee | ... | ... |

¹ Footnote 7 on the page: "The annual fee for the first supplementary card will be waived if
the primary cardholder's account is in active status and in good credit standing." — a
condition, not an unconditional waiver.

## D. RCBC (optional, qualitative only)

`https://rcbccredit.com/credit-cards` — PRIMARY (issuer), 200 (98524 bytes), retrieved
2026-08-09.

Verbatim, in a card-benefit bullet list: "No Annual Fee on your First Year!" — a third,
independent confirmation of the first-year-waiver pattern. **No renewal-year peso figure was
captured for any RCBC card** in the fetched content (only three peso figures appear on the
page at all — Php1,000,000, Php0, Php100, Php1,000,000, Php22 — none in an annual-fee
context; see GAPS AND UNKNOWNS).

---

## Source table

| URL | PRIMARY/SECONDARY | Retrieval date | HTTP status (bytes) | What it evidenced |
|---|---|---|---|---|
| https://www.unionbankph.com/cards-fees | PRIMARY (issuer, attempted, required URL) | 2026-08-09 | 403 (Forbidden) | Blocked, both plain and browser-UA retry — no content |
| https://www.bpi.com.ph/personal/cards/credit-cards/rates-and-fees | PRIMARY (issuer, required URL) | 2026-08-09 | 200 (270584) | Full principal/supplementary annual-fee table across 13 BPI card products; explicit "after the first year ... anniversary date" billing-timing statement |
| https://www.securitybank.com/personal/cards/credit-cards/ | PRIMARY (issuer, optional) | 2026-08-09 | 200 (2336205) | "ZERO annual fee in your first year" (site-wide); "Waived annual fee for the first year" and "No Annual Fee Forever" tier bullets; full 7-tier annual-fee table (as-of Aug 29 2024) |
| https://rcbccredit.com/credit-cards | PRIMARY (issuer, optional) | 2026-08-09 | 200 (98524) | "No Annual Fee on your First Year!" qualitative confirmation; no renewal-fee peso figure captured |

---

## GAPS AND UNKNOWNS

1. **UnionBank** — entirely unsourced. `cards-fees` returned 403 (Forbidden) on both a plain
   fetch and a browser-User-Agent retry. This mirrors a prior, independently-documented
   UnionBank block on a different UnionBank URL in `docs/research/ph-card-rewards-benchmarks.md`
   (also 403, also survived a User-Agent retry there) — suggestive that this issuer's domain is
   broadly inaccessible from this environment, not that this specific URL is unusual. No
   UnionBank annual-fee figures, waiver conditions, or supplementary-card fees are recorded
   anywhere in this document.
2. **RCBC renewal-year peso figure** — not found. Only the qualitative "No Annual Fee on your
   First Year!" claim was captured; no numeric annual fee for any RCBC card (post-waiver) is in
   this document.
3. **Security Bank's full tiered supplementary-fee breakdown** — only the WAVE/CLASSIC rows and
   the general "1st supplementary waived for life, conditional on primary good standing"
   footnote were transcribed in full; the COMPLETE CASHBACK PLATINUM/GOLD/NEXT/PLATINUM/WORLD
   supplementary rows were visible in the fetched HTML but not individually transcribed in this
   document (available in the raw fetch if needed later — not re-fetched to stay in scope).
4. **Waiver conditions beyond "first year"** — no issuer's page in this session gave a
   spend-threshold-based ongoing waiver (e.g. "spend PHP X/year to waive renewal fee"), only a
   flat first-year waiver (BPI, Security Bank general marketing, RCBC) or an unconditional
   fee-free product (BPI Free+/eCredit, Security Bank Wave/Next). No evidence of a spend-based
   recurring waiver mechanic was found for any issuer, so none is modelled in the engine.
5. **Other major issuers (BDO, Metrobank, PNB, EastWest, Citi PH)** — not attempted in this
   session; the task specified UnionBank + BPI as required and allowed up to two more, which
   were spent on Security Bank and RCBC instead, both of which corroborated (rather than added
   new figures to) the central first-year-waiver finding.

## RECOMMENDED PARAMETER RANGE

**LOW ≈ PHP 1,350-1,550/year** — BPI's cheapest priced (non-free) mass-market primary cards:
BPI Family Credit Card (1,350), BPI Rewards Card / Petron BPI Card (1,550).

**CENTRAL ≈ PHP 2,000-2,250/year** — Security Bank Classic (2,000, the DEFAULT chosen) sits
almost exactly at the mass-market cluster's midpoint alongside BPI Gold Rewards (2,250) and
BPI Amore Cashback (2,050).

**HIGH ≈ PHP 4,000-5,500/year** — premium tiers: BPI Platinum Rewards (4,000), Security Bank
Platinum (4,000), Security Bank World (5,000), BPI Signature (5,500).

**Confidence: moderate.** This range is built from two independent, primary, fully-tabulated
issuer fee schedules (BPI, Security Bank) that agree closely at every comparable tier (entry
~1,350-2,000, mid ~2,000-2,500, premium ~4,000-5,500), plus a third issuer's qualitative
confirmation of the billing-timing pattern (RCBC). It is NOT a blended/weighted average across
issuers or tiers — no tier mix or target-segment assumption is being smuggled in — it is a
direct read of what two large, high-street PH issuers actually publish for comparable
mass-market products. The main open question is NOT the fee level (well-evidenced) but WHICH
TIER this product should be priced against — that is a product-positioning decision outside
this research's scope, not a sourcing gap. The billing-TIMING finding (first-year waiver, then
anniversary-date billing) is corroborated by three independent issuers (BPI explicit statement,
Security Bank explicit statement + site-wide marketing claim, RCBC marketing claim) and is
treated as higher-confidence than the specific peso figure chosen.

**What would be needed to fill the remaining gap:** a working UnionBank fetch (currently
blocked) and/or BDO/Metrobank/PNB coverage, to widen the tier comparison beyond BPI and
Security Bank and to test whether the first-year-waiver pattern generalizes past the three
issuers checked here.
