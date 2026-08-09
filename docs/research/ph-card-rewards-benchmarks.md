# Philippine Credit-Card Rewards Benchmarks (Milestone 3d research)

**Retrieval date:** 2026-08-08 (initial pass), 2026-08-09 (second pass, targeted at Terms & Conditions / BSP sources)
**Status:** These are raw market observations gathered from public issuer web pages across two research sessions. They are **NOT calibrated model parameters**. Adoption of any figure below into `src/model.js` `DEFAULTS` requires a separate, explicit decision by the Master/pod owning `src/`. This document changes no model behaviour and was produced under a research-only mandate.

**Coverage note (honesty statement):** Coverage is partial and skewed toward BPI, Security Bank, RCBC, and HSBC PH. BDO, Metrobank, UnionBank, EastWest, PNB, and Citi PH are largely or wholly unsourced — see GAPS AND UNKNOWNS. The second pass specifically targeted Terms & Conditions pages (where redemption ratios and exclusion lists are more likely to live than on marketing pages) and BSP regulation indexes, per a direct instruction that Section A (earn rates) was already adequate and should not be re-fetched. It found a genuine expiry rule (BPI) and confirmed, rather than closed, the redemption-value gap. No figure below is invented, rounded, or reconstructed from memory; every figure carries its exact source, retrieval evidence, and a verbatim quoted snippet as actually captured in one of the two sessions.

---

## Step 0 — Connectivity probe

Command run:
```
Invoke-WebRequest -Uri "https://www.bsp.gov.ph" -UseBasicParsing -TimeoutSec 20 | Select-Object StatusCode, @{n='Bytes';e={$_.RawContentLength}}
```
Result: `StatusCode 200`, `Bytes 151776`. **Verdict: NETWORK ACCESS AVAILABLE.** Research proceeded.

---

## A. Earn rates (points per peso spent)

Sourced, by issuer and card tier:

| Issuer | Card | Earn rate | Source | Retrieved | Status |
|---|---|---|---|---|---|
| BPI | BPI Platinum Rewards Mastercard | "Earn two (2) BPI Rewards Points for every Php 30 local spend or for every Php20 foreign currency spend at merchants outside the Philippines" | https://www.bpi.com.ph/content/bpi/ph/en/personal/cards/credit-cards/bpi-platinum-rewards-mastercard | 2026-08-08 | 200, 323758 bytes |
| BPI | BPI Rewards Card (entry/classic tier) | "Apply for the BPI Rewards Card and earn 1 BPI Rewards Point for every PHP 35 spend." | https://www.bpi.com.ph/content/bpi/ph/en/personal/cards/credit-cards/bpi-platinum-rewards-mastercard (card-comparison tile embedded on this page, linking to `/personal/cards/credit-cards/bpi-blue-mastercard`) | 2026-08-08 | 200, 323758 bytes |
| Security Bank | World Mastercard | "3 BetterBanking points for every PHP20 spend" | https://www.securitybank.com/personal/cards/credit-cards/ | 2026-08-08 | 200, 2336205 bytes |
| Security Bank | Platinum Mastercard | "2 BetterBanking points for every PHP20 spend" | https://www.securitybank.com/personal/cards/credit-cards/ | 2026-08-08 | 200, 2336205 bytes |
| Security Bank | Gold Mastercard (page notes card "currently unavailable") | "1 BetterBanking point for every PHP20 spend" | https://www.securitybank.com/personal/cards/credit-cards/ | 2026-08-08 | 200, 2336205 bytes |
| RCBC | Bankard-style rewards card (specific product name not captured in the snippet) | "Earn Rewards Points for as low as ₱10 spend" | https://rcbccredit.com/credit-cards | 2026-08-08 | 200, 98524 bytes |
| RCBC | AirAsia co-brand card | "Faster way of earning AirAsia points for as low as Php 22 spend!" | https://rcbccredit.com/credit-cards | 2026-08-08 | 200, 98524 bytes |
| RCBC | Card offering online/overseas multiplier (product name not captured) | "Up to 5x Rewards Points on online and overseas purchases" | https://rcbccredit.com/credit-cards | 2026-08-08 | 200, 98524 bytes |
| HSBC PH | Rewards card (product name not captured in snippet; page section adjacent to bonus-category marketing) | "Get 4× bonus points on online, dining, shopping, and overseas spend. Earn 1 bonus point for every PHP20 spent. Free Annual Fee in the first year." | https://www.hsbc.com.ph/credit-cards/ | 2026-08-08 | 200, 191821 bytes |

All rows above are **PRIMARY** (issuer's own product page).

**Not sourced for earn rate:** BDO (fetch timed out twice, then connection forcibly closed — no content retrieved), Metrobank (page fetched at 200/326307 bytes but is a JS-rendered SPA; the static HTML contained no readable earn-rate text, only "redemption" as an isolated repeated token with no numeric context), UnionBank (403 Access Denied — Akamai edge block), EastWest (all guessed URL paths returned 404 except the bare homepage `https://www.eastwestbanker.com/`, which returned 200/347274 bytes but was never saved/parsed for content before the mid-task course correction — no figures captured), PNB (403 Forbidden), Citi PH (not attempted — Citi's Philippine consumer business was sold to UnionBank in 2022 per general market knowledge, but this was not verified against a fetched source in this session and is excluded from the sourced record).

Note the ratios above are not directly comparable across issuers without knowing point redemption value (see Section B) — a "1 point per Php20" card is not necessarily cheaper or richer than a "1 point per Php35" card once conversion value is applied.

## B. Redemption value

**Still not sourced, despite a second pass specifically targeting Terms & Conditions pages for it.** No fetched page across either session contained an explicit "X points = PHP Y" conversion table, cash-rebate rate, or airline-mile conversion ratio for any card.

- BPI (`https://www.bpi.com.ph/rewards`, 200, 304703 bytes) states points are redeemable "from a wide range of rewards—from airline miles, shopping credits, dining vouchers, and gift certificates from various partners" via the VYBE by BPI app, but gives no peso value per point in the static content captured.
- BPI's dedicated Rewards Terms and Conditions page (`https://www.bpi.com.ph/personal/rewards-and-promotions/bpi-rewards-terms-and-conditions`, fetched second pass, 200, 291606 bytes, retrieved 2026-08-09) was read in full for its numbered clauses (1–10) and contains governance, expiry, forfeiture, and dispute rules (see Section F) but **no peso-per-point conversion figure**. Verbatim: clause 1 states "BPI Rewards Points may be earned as published on BPI's website. BPI may, in its absolute discretion and from time to time, change the BPI Rewards Points system" — this confirms redemption/value terms are published but does not itself state a ratio.
- Security Bank's own embedded Terms and Conditions (within `https://www.securitybank.com/personal/cards/credit-cards/`, 200, 2336205 bytes, retrieved 2026-08-08) contains a numbered clause "6. REWARDS POINTS": "You get to earn Rewards Points on qualified transactions, depending on the CARD type we issued to you. Earning and redeeming of Rewards for the different CARD types are governed by the respective CARD's terms and conditions... Regularly visit the website to check the items that can be redeemed using your Rewards Points." No peso-per-point ratio is given; it defers to a separate, unfetched rewards catalogue. The same page separately states (line-level, marketing section): "*Required amount of points to redeem rewards may change without prior notice."
- RCBC's cardholder Terms and Conditions page (`https://rcbccredit.com/terms-conditions`, fetched second pass, 200, 235650 bytes, retrieved 2026-08-09) was searched for rewards-point conversion, exclusion, and expiry language; it returned only generic account/cash-advance/fee clauses (e.g., "Interest Charge – Cash Advance", "Service Charge – Cash Advance") with **no Rewards Points section and no conversion ratio** — this appears to be the general cardholder agreement, not the rewards-program terms.
- HSBC PH's "Rewards vs Cash Back" comparison page (`https://www.hsbc.com.ph/credit-cards/rewards-vs-cash-back/`, fetched second pass, 200, 183667 bytes, retrieved 2026-08-09) states (verbatim, appearing twice): "You can accumulate your points over months or even years. Once you're ready to use your points, you can convert them to redeem gift certificates, e-wallets, gadgets, and even air miles." This confirms conversion is possible but again gives **no peso-per-point ratio**.
- RCBC's product page (`https://rcbccredit.com/credit-cards`, 200, 98524 bytes) mentions "Instant redemption of Rewards Points with Pay with Rewards®" and several cards described as having "Flexible, non-expiring Rewards Points" redeemable for "Airmiles and Shopping Vouchers," again with no peso-per-point figure in the captured snippet.

**This remains a hard gap after two sessions.** Every issuer whose T&C or rewards-program page was reached confirms redemption is possible but defers the actual conversion table/catalogue to a separate mechanism (an app dashboard, a "rewards catalogue" page, or unpublished "may change without prior notice" terms) that was not located in static HTML. See GAPS AND UNKNOWNS.

## C. Effective cost (earn rate × point value)

**Cannot be derived.** Effective cost requires both A (earn rate) and B (redemption value) sourced for the same card. Because B was not sourced for any card in either session, no DERIVED effective-cost percentage can be honestly produced. No numbers are given in this section, and none of the second pass's new fetches changed this — see Section B for the specific T&C pages that were checked and came up empty on this exact point.

## D. Cashback cards

Sourced, PRIMARY, from https://www.securitybank.com/personal/cards/credit-cards/ (200, 2336205 bytes, retrieved 2026-08-08):

- **Complete Cashback Platinum Mastercard**: "5% cashback on groceries", "4% cashback on gas", "3% cashback on utilities", "2% cashback on dining", "1% cashback on shopping". The same page notes: "Wave Mastercard, Next Mastercard and Complete Cashback Platinum Mastercard do not earn points" (i.e. these are cashback-only, not points-plus-cashback, products).
- **Wave Mastercard**: "1% cashback on online purchase" with the qualifier "A minimum of PHP1,000 spend is required to earn."

Also sourced, PRIMARY, from https://www.hsbc.com.ph/credit-cards/ (200, 191821 bytes, retrieved 2026-08-08):

- **HSBC Gold Visa Cashback**: "Live it up with up to 8% cashback on dining and 5% cashback on shopping and entertainment."

**Not sourced: monthly/annual caps.** None of the three cashback products above had a peso or percentage cap figure appear in the captured snippets. The Security Bank comparison table and the HSBC marketing line both give headline percentages only; a caps table, if it exists, was not reached (the Security Bank "Complete Cashback Platinum Mastercard" dedicated detail page was identified — `https://www.securitybank.com/personal/credit-cards/rebate/complete-cashback-platinum-mastercard/` — but was not fetched before the course correction; see GAPS AND UNKNOWNS). Caps matter enormously for effective cost and must not be assumed zero or assumed present — treat as unknown.

## E. Eligible / excluded spend

**Not directly sourced as an explicit exclusion list, but adjacent evidence was found in the second pass.** No fetched page enumerated a clean list of excluded transaction categories (quasi-cash, cash advances, government payments, utilities, insurance, fuel) specifically for points/rewards accrual. The only spend-threshold-type condition captured was Security Bank Wave Mastercard's minimum-PHP1,000-spend-to-earn rule (Section D), which is a threshold, not a category exclusion.

Adjacent, PRIMARY evidence found in the second pass:
- Security Bank's fees table (within `https://www.securitybank.com/personal/cards/credit-cards/`, 200, 2336205 bytes, retrieved 2026-08-08) defines quasi-cash treatment: "Quasi-cash or cash-like transactions are based on the Merchant Category Code (MCC) assigned by the acquiring bank," and "Quasi-cash fee will be applied to transactions involving gaming or gambling activities, including wagers, lottery tickets, and gaming chips, as well as any other values in conjunction with any gaming or gambling activity." **Caveat: this text establishes that Security Bank charges a quasi-cash fee and defines quasi-cash by MCC — it does NOT explicitly state that quasi-cash transactions are excluded from Rewards Points earning.** Treat as suggestive context only, not as a sourced exclusion.
- BPI's Rewards Terms and Conditions (`https://www.bpi.com.ph/personal/rewards-and-promotions/bpi-rewards-terms-and-conditions`, 200, 291606 bytes, retrieved 2026-08-09) contains account-status eligibility rules that are adjacent to but distinct from transaction-category exclusions: clause 4, "Disputed BPI Account transactions shall not be eligible to earn BPI Rewards Points until the transactions are settled," and clause 5, "Dormant, suspended, delinquent, or blocked BPI Accounts will not earn BPI Rewards Points." These are account-status gates, not spend-category exclusions, and are reported here for completeness rather than as an answer to Question E.

No card-level transaction-category exclusion list (the specific thing Question E asks for) was found in either session.

## F. Expiry and breakage

Sourced, PRIMARY, expanded in the second pass:

- **RCBC**: multiple cards marketed with the phrase "Flexible, non-expiring Rewards Points" (`https://rcbccredit.com/credit-cards`, 200, 98524 bytes, retrieved 2026-08-08; e.g. "A FREE-FOR-LIFE complimentary credit card for RCBC Hexagon Club Priority members ... Flexible, non-expiring Rewards Points for purchases here and abroad"). RCBC's separate cardholder Terms and Conditions page (`https://rcbccredit.com/terms-conditions`, 200, 235650 bytes, retrieved 2026-08-09) was also checked and contained no additional expiry detail — no Rewards Points section was present on that page at all.
- **BPI** (new, second pass): BPI's Rewards Terms and Conditions (`https://www.bpi.com.ph/personal/rewards-and-promotions/bpi-rewards-terms-and-conditions`, 200, 291606 bytes, retrieved 2026-08-09) gives an explicit numeric expiry rule, verbatim: "BPI Rewards Points shall not expire for as long as the Program Member performs at least one (1) points-earning and/or redemption transaction within the next sixty (60) months from the last points-earning or redemption transaction, as the case may be. For BPI Rewards Points earned via credit card usage, a Program Member may refer to the BPI Card Terms and Conditions, as the same may be amended, modified and supplemented from time to time." The same page also states, verbatim: "After cancellation or closure of a Program Member's last remaining BPI Account, all BPI Rewards Points earned shall be forfeited if not used within sixty (60) days from such cancellation or closure." This is a genuine sourced rolling-expiry rule (60 months of inactivity) plus a separate 60-day post-closure forfeiture rule — both PRIMARY and directly on point for Question F.
- BPI's separate Card Terms and Conditions page (`https://www.bpi.com.ph/personal/cards/credit-cards/bpi-terms-and-conditions`, fetched second pass, 200, 365974 bytes, retrieved 2026-08-09) was also checked for rewards-specific expiry/exclusion content; it contained no "Rewards Points" section and only generic cash-advance fee language, so it added nothing beyond the BPI Rewards T&C page above.

No numeric expiry period was found for Security Bank or HSBC in either session. No breakage-rate (non-redemption rate) figure, published or estimated, was found anywhere in either session. As the task brief notes, our Milestone 3d model uses pure accrual with no breakage, so this section is forward-looking context only, not immediately actionable — but the BPI expiry/forfeiture rules above are now genuinely sourced facts, not gaps.

## G. Cross-check context (interchange / BSP)

**Not sourced, despite a second pass specifically targeting BSP's regulation index/sitemap rather than guessed query URLs.**

First-pass attempts (2026-08-08):
- `https://www.bsp.gov.ph/SitePages/Regulations/CLBladeGrid.aspx?keyword=interchange` → HTTP 404.
- `https://www.bsp.gov.ph/Media_And_Research/Financial%20Stability%20Reports/Search.aspx` → request errored (no usable response captured).
- A general web search query was attempted (`https://www.google.com/search?q=...`) but returned a JS-only interstitial page with no search results in the static HTML (title "Google Search", body redirecting to an `enablejs` endpoint) — SECONDARY, not usable, and not cited for any figure.

Second-pass attempts (2026-08-09), following the BSP homepage's own navigation links rather than guessed query strings:
- `https://www.bsp.gov.ph` homepage (200, 151859 bytes) was fetched and searched for navigation links; it contains repeated links to `/SitePages/Regulations/RegulationsList.aspx?TabId=1` labelled "Our Regulations" / "Regulations".
- `https://www.bsp.gov.ph/SitePages/Regulations/RegulationsList.aspx?TabId=1` → HTTP 200 (156926 bytes), but a search of the returned static HTML for "interchange", "credit card", "Circular No", or "Truth in Lending" found **no matches** — this page is evidently a JavaScript/SharePoint-list-driven page whose actual regulation entries are not present in the static HTML.
- `https://www.bsp.gov.ph/regulations` → HTTP 200 (14753 bytes), but the returned content is a SharePoint sign-in redirect page ("Sign In" title, login form for username/password) — this path requires authentication and yielded no regulation content.
- `https://www.bsp.gov.ph/sitemap.xml` → HTTP 200 (806 bytes) but contains only 3 unrelated URLs (About the Bank, Festival Coins, a research site link) — not a full site sitemap and of no help for finding a circular.
- `https://www.bsp.gov.ph/SitePages/Regulations/RegList.aspx` → HTTP 404.

No Philippine interchange-rate figure or BSP rule bearing on interchange/rewards was obtained in either session. Per the coordinator's explicit instruction, no circular number was guessed.

## H. Regulatory (BSP circulars on rewards/fees/disclosure)

**Not sourced.** Same BSP access attempts as Section G apply — no circular or regulation text was reached in either session; the regulation index page is JS/list-driven with no content in static HTML, and the `/regulations` path requires sign-in.

---

## Source table

| URL | PRIMARY/SECONDARY | Retrieval date | HTTP status (bytes) | What it evidenced |
|---|---|---|---|---|
| https://www.bsp.gov.ph | PRIMARY (regulator) | 2026-08-08 | 200 (151776) | Step 0 connectivity probe only; content not parsed |
| https://www.bpi.com.ph/personal/cards/credit-cards | PRIMARY (issuer) | 2026-08-08 | 200 (437142) | Card catalogue/navigation; no quantitative earn/redemption figures found in the portion examined |
| https://www.bpi.com.ph/content/bpi/ph/en/personal/cards/credit-cards/bpi-platinum-rewards-mastercard | PRIMARY (issuer) | 2026-08-08 | 200 (323758) | BPI Platinum Rewards earn rate; BPI Rewards Card (entry tier) earn rate |
| https://www.bpi.com.ph/rewards | PRIMARY (issuer) | 2026-08-08 | 200 (304703) | Redemption exists via VYBE app; loan-related point rates (not card spend); no peso conversion value found |
| https://www.unionbankph.com/cards/credit-cards | PRIMARY (issuer, attempted) | 2026-08-08 | 403 (Access Denied, Akamai edge block) | Blocked — no content |
| https://www.securitybank.com/personal/cards/credit-cards/ | PRIMARY (issuer) | 2026-08-08 | 200 (2336205) | Points earn rates for World/Platinum/Gold Mastercard tiers; Complete Cashback Platinum and Wave Mastercard cashback percentages and the no-points-earned note |
| https://www.rcbc.com/credit-cards | PRIMARY (issuer, attempted) | 2026-08-08 | 404 | Wrong path — no content |
| https://rcbccredit.com/credit-cards | PRIMARY (issuer) | 2026-08-08 | 200 (98524) | Earn-rate spend thresholds (₱10, ₱22), 5x multiplier claim, non-expiring points claim |
| https://rcbc.com/ | PRIMARY (issuer) | 2026-08-08 | 200 (295757) | Fetched only; not parsed for content before course correction |
| https://www.eastwestbanker.com/personal/credit-cards | PRIMARY (issuer, attempted) | 2026-08-08 | 404 | Wrong path — no content |
| https://www.eastwestbanker.com/credit-cards | PRIMARY (issuer, attempted) | 2026-08-08 | 404 | Wrong path — no content |
| https://www.eastwestbanker.com/cards/credit-cards | PRIMARY (issuer, attempted) | 2026-08-08 | 404 | Wrong path — no content |
| https://www.eastwestbanker.com/ | PRIMARY (issuer) | 2026-08-08 | 200 (347274) | Fetched only; never parsed for content — no figures captured |
| https://www.pnb.com.ph/credit-cards | PRIMARY (issuer, attempted) | 2026-08-08 | 403 | Blocked — no content |
| https://www.hsbc.com.ph/credit-cards/ | PRIMARY (issuer) | 2026-08-08 | 200 (191821) | HSBC Gold Visa Cashback headline percentages; a bonus-points earn rate (1 pt/PHP20, 4x in bonus categories); confirms a "Rewards vs Cash Back" comparison page exists (not itself fetched) |
| https://www.bsp.gov.ph/SitePages/Regulations/CLBladeGrid.aspx?keyword=interchange | PRIMARY (regulator, attempted) | 2026-08-08 | 404 | No content |
| https://www.bsp.gov.ph/Media_And_Research/Financial%20Stability%20Reports/Search.aspx | PRIMARY (regulator, attempted) | 2026-08-08 | Errored, no response captured | No content |
| https://www.google.com/search?q=BSP+circular+credit+card+interchange+fee+Philippines | SECONDARY (search aggregator, attempted) | 2026-08-08 | 200, but JS-only interstitial with no results in static HTML | Not usable — not cited for any figure |
| https://www.metrobankcard.com/rewards | PRIMARY (issuer) | 2026-08-08 | 200 (326307) | Page fetched but is a JS-rendered single-page app; static HTML contained no readable earn/redemption figures |
| https://www.bpi.com.ph/personal/rewards-and-promotions/bpi-rewards-terms-and-conditions | PRIMARY (issuer) | 2026-08-09 | 200 (291606) | BPI Rewards Points expiry rule (60-month rolling inactivity), 60-day post-closure forfeiture rule, account-status eligibility clauses (disputed/dormant/suspended/delinquent/blocked accounts); no redemption-value ratio |
| https://www.bpi.com.ph/personal/cards/credit-cards/bpi-terms-and-conditions | PRIMARY (issuer) | 2026-08-09 | 200 (365974) | BPI Card (general cardholder) Terms and Conditions; contains no "Rewards Points" section — only generic cash-advance fee language; added nothing beyond the Rewards T&C page |
| https://rcbccredit.com/terms-conditions | PRIMARY (issuer) | 2026-08-09 | 200 (235650) | RCBC cardholder Terms and Conditions; searched for Rewards Points/redemption/exclusion/expiry language — no Rewards Points section present, only generic account/cash-advance/fee clauses |
| https://www.unionbankph.com/cards/credit-cards (retry with browser User-Agent) | PRIMARY (issuer, attempted) | 2026-08-09 | 403 (Access Denied, Akamai) | Still blocked after adding a standard Chrome User-Agent string; no content |
| https://www.pnb.com.ph/credit-cards (retry with browser User-Agent) | PRIMARY (issuer, attempted) | 2026-08-09 | 403 (Forbidden) | Still blocked after adding a standard Chrome User-Agent string; no content |
| https://www.bsp.gov.ph (re-fetched, second pass, saved for link discovery) | PRIMARY (regulator) | 2026-08-09 | 200 (151859) | Confirmed navigation links to `/SitePages/Regulations/RegulationsList.aspx?TabId=1` ("Our Regulations" / "Regulations"); no circular content itself |
| https://www.bsp.gov.ph/SitePages/Regulations/RegulationsList.aspx?TabId=1 | PRIMARY (regulator, attempted) | 2026-08-09 | 200 (156926) | Static HTML searched for "interchange", "credit card", "Circular No", "Truth in Lending" — zero matches; page is JS/SharePoint-list-driven with no regulation entries in static HTML |
| https://www.bsp.gov.ph/regulations | PRIMARY (regulator, attempted) | 2026-08-09 | 200 (14753) | Content is a SharePoint sign-in redirect page (username/password login form); requires authentication, no regulation content reached |
| https://www.bsp.gov.ph/sitemap.xml | PRIMARY (regulator, attempted) | 2026-08-09 | 200 (806) | Contains only 3 unrelated URLs (About the Bank, Festival Coins, a research-site link); not a useful sitemap for finding circulars |
| https://www.bsp.gov.ph/SitePages/Regulations/RegList.aspx | PRIMARY (regulator, attempted) | 2026-08-09 | 404 | Wrong/nonexistent path — no content |
| https://www.hsbc.com.ph/credit-cards/rewards-vs-cash-back/ | PRIMARY (issuer) | 2026-08-09 | 200 (183667) | Confirms points-to-redemption conversion exists ("you can convert them to redeem gift certificates, e-wallets, gadgets, and even air miles") but gives no peso-per-point ratio |

## GAPS AND UNKNOWNS

This section is mandatory. It reflects the state after **two research passes** (2026-08-08 and 2026-08-09). Items genuinely closed by the second pass are marked CLOSED with the evidence location; everything else remains open.

**Closed by the second pass:**
- BPI Rewards Points expiry rule (Question F) — CLOSED. Sourced: 60-month rolling-inactivity expiry plus a separate 60-day post-account-closure forfeiture rule, from BPI's Rewards Terms and Conditions (see Section F and source table).
- BPI account-status eligibility gates (disputed/dormant/suspended/delinquent/blocked accounts do not earn points) — CLOSED as a fact, though it is adjacent to, not a direct answer for, Question E's transaction-category exclusion list (see Section E).
- Security Bank Wave Mastercard's PHP1,000 minimum-spend-to-earn threshold — this was already sourced in the first pass (Section D) and remains the only spend-threshold rule found for any card.
- HSBC PH confirmation that points-to-reward conversion exists (gift certificates, e-wallets, gadgets, air miles) — CLOSED as a qualitative fact (Section B), but the peso-per-point ratio itself remains open (see below).
- BSP regulation-index access barrier is now specifically characterized rather than just "404" — CLOSED as a diagnosis, not as an answer: `RegulationsList.aspx` is confirmed JS/SharePoint-list-driven with zero regulation text in static HTML, and `/regulations` is confirmed to require sign-in (SharePoint login form reached and read).

**Still open after two passes:**

1. **BDO** — no content retrieved at all, either pass. First request to the rewards page timed out at 20s; retry at 40s failed with "connection forcibly closed by the remote host." No BDO figures of any kind are in this document.
2. **Metrobank** — page returned 200 (both times not re-fetched in pass two per instruction) but is JS-rendered; no earn rate, redemption, cashback, or exclusion figures could be extracted from static HTML. A PDF/T&C path was not located for Metrobank in the second pass (not attempted, to stay within budget — see below).
3. **UnionBank** — blocked by an Akamai edge WAF (403 Access Denied) in the first pass; retried in the second pass with a standard Chrome User-Agent string and still returned 403. No UnionBank figures at all, including for the former Citi-branded cards now issued by UnionBank following the 2022 Citi Philippines consumer-business sale (that transaction itself was not independently verified via a fetched source in either session).
4. **PNB** — blocked (403 Forbidden) in the first pass; retried in the second pass with a standard Chrome User-Agent string and still returned 403. No PNB figures.
5. **EastWest** — all guessed content paths 404'd in the first pass; the bare homepage returned 200 but was never parsed for content in either session. No EastWest figures. Not re-attempted in the second pass (out of scope per the coordinator's redirection to focus on B/E/G/H).
6. **Citi PH** — not attempted in either session.
7. **Redemption value (peso value per point) — Question B** — still not sourced for any issuer or card after a second pass specifically targeting Terms & Conditions pages for it. Every T&C/rewards-program page reached (BPI Rewards T&C, Security Bank's embedded T&C, RCBC's cardholder T&C, HSBC's rewards-vs-cashback page) confirms conversion/redemption is possible but defers the actual peso-per-point rate to an unfetched catalogue, app dashboard, or "may change without prior notice" clause. This remains the single largest gap: without it, no effective-cost figure (Question C) can be computed for any card. **No DERIVED effective-cost figure appears anywhere in this document, because this gap was never closed.**
8. **Cashback caps — Question D** — headline percentages were sourced for three cashback products (Security Bank Complete Cashback Platinum, Security Bank Wave, HSBC Gold Visa Cashback), but no monthly or annual peso caps were captured for any of them in either session. The Security Bank "Complete Cashback Platinum Mastercard" dedicated detail page (`https://www.securitybank.com/personal/credit-cards/rebate/complete-cashback-platinum-mastercard/`) was identified but never fetched in either session.
9. **Eligible/excluded spend categories — Question E** — still no clean, explicit transaction-category exclusion list for rewards accrual was found for any issuer. The closest adjacent evidence (Security Bank's MCC-based quasi-cash fee definition, BPI's account-status eligibility gates) is reported in Section E with explicit caveats that it does not directly answer the question.
10. **Expiry periods, other issuers — Question F** — BPI is now sourced (see "Closed" above) and RCBC's qualitative "non-expiring" claim stands from the first pass. No numeric expiry period was found for Security Bank or HSBC in either session (Security Bank's own embedded T&C section 6 on Rewards Points, read in full in the second pass, contains no expiry clause). No breakage/non-redemption rate, published or estimated, was found anywhere in either session.
11. **Philippine interchange rates / BSP cross-check — Question G** — entirely unsourced after two passes. First pass: two guessed BSP query URLs failed (404, error). Second pass: followed the BSP homepage's own "Regulations" navigation link instead of guessing — reached `RegulationsList.aspx` (200, but JS/SharePoint-driven with nothing in static HTML), `/regulations` (200, but a sign-in wall), and `/sitemap.xml` (200, but only 3 unrelated URLs). No circular number was guessed, per explicit instruction.
12. **BSP regulatory constraints on rewards/fees/disclosure — Question H** — entirely unsourced, for the same reasons as G.
13. Some pages that returned 200 in the first pass (BPI's main credit-cards catalogue, RCBC's homepage, EastWest's homepage) were still not fully parsed for quantitative content by the end of the second pass — they may contain additional relevant figures that were simply not searched for, but re-checking them was out of scope for the second pass's B/E/G/H focus.

## RECOMMENDED PARAMETER RANGES

**No defensible LOW/CENTRAL/HIGH range is given for `rwdEarnRate` (effective cost as a fraction of eligible spend), after two research passes.**

Reasoning: `rwdEarnRate` as defined in the task brief is an *effective cost* figure — it requires combining a sourced earn rate (points per peso) with a sourced redemption value (peso value realized per point). Section A sourced several earn rates (roughly clustering around 1 point per PHP20–35 for standard tiers, with 2–5x multipliers on selected categories/cards) in the first pass. The second pass was specifically dedicated to finding Section B (redemption value) in Terms & Conditions documents, on the hypothesis that marketing pages simply don't publish it — and it still was not found; every T&C-level page reached defers the actual conversion rate to an unfetched catalogue. Multiplying a real earn rate by an invented or remembered redemption value would violate the anti-fabrication rule and would not be a genuine DERIVED figure. **Confidence: not applicable — no range is offered rather than a weak or fabricated one. This conclusion is now more robust, not less, having survived a second, targeted attempt to fill it.**

**No defensible LOW/CENTRAL/HIGH range is given for `rwdEligibleShare`, after two research passes.**

Reasoning: this parameter requires knowing what share of spend is excluded from rewards accrual (Section E: quasi-cash, cash advances, government payments, utilities, insurance, fuel, etc.). The second pass specifically searched issuer Terms & Conditions for this and found only adjacent, non-equivalent evidence (Security Bank's MCC-based quasi-cash fee definition; BPI's account-status eligibility gates) — neither is a transaction-category exclusion list for rewards earning. **Confidence: not applicable — no range is offered.**

**What would be needed to fill this gap in a follow-up research session (unchanged conclusion after two passes):**
- The actual rewards catalogue / redemption-rate document that BPI's, Security Bank's, and RCBC's own Terms & Conditions each point to but do not themselves contain — likely reachable only via an authenticated app (VYBE, BetterBanking Rewards) rather than a public URL, or via a separately-hosted PDF not yet located.
- Successful fetches of BDO, Metrobank (via a non-JS-dependent source, e.g. a cached/print version or a PDF terms document not yet located), UnionBank, and PNB — all four remain blocked or unreachable after both a plain fetch and a browser-User-Agent retry (UnionBank/PNB).
- A working, unauthenticated BSP circular index — the two paths found this session (`RegulationsList.aspx`, `/regulations`) are respectively JS-driven-with-empty-static-HTML and sign-in-gated. A directly-known BSP circular number would be needed to fetch a specific circular page (none was available without guessing, which remains prohibited).
