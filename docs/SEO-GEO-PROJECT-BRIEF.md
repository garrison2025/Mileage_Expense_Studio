# SEO & GEO Project Brief — Mileage & Expense Studio V4

- **Primary Market / Language**: US (`en-US`)
- **Domain**: `https://mileageexpense.com` (production connected 2026-12-26; preview `mileage-expense-studio.pages.dev` remains `X-Robots-Tag: noindex, nofollow`)
- **Contact**: `contact@mileageexpense.com`
- **Hosting / Rendering**: GitHub + Cloudflare Pages, static pre-rendered HTML (SSG) for all public routes with crawlable initial content and no-JS fallback
- **Source Snapshot**: User-provided Semrush US snapshot dated 2026-12-20 (historical observation; not guaranteed rankings)
- **Analytics**: Cloudflare Web Analytics + Google Search Console (default baseline). GA4 **OFF** (`N/A`).
- **Advertising**: Initial launch **ad-free**. Future public-area ads strictly isolated from editing, history, backup, and private mode surfaces.

## Canonical Routes & Indexation Policy

| Route | Canonical / Indexation | Sitemap | Page Type | Primary Focus |
|---|---|---|---|---|
| `/` | Self-referencing, `index, follow` | Yes | Operate | Instant 3-mode calculator + multi-trip workbench |
| `/irs-mileage-log-template/` | Self-referencing, `index, follow` | Yes | Operate | Mileage log editor, CSV/paste import, audit flags, filled & blank exports |
| `/mileage-reimbursement-form/` | Self-referencing, `index, follow` | Yes | Operate | Reimbursement claim form, approval/payment ledger, printable multi-page PDF |
| `/business-expense-tracker/` | Self-referencing, `index, follow` | Yes | Operate | `Income & Expense` & `Trip Expense` modes, Schedule C labels, Sheets import |
| `/irs-mileage-rate/` | Self-referencing, `index, follow` | Yes | Read | 2025 & 2026 H1/H2 rate tables, IRS primary citations, period picker back to `/` |
| `/petty-cash-log-template/` | Self-referencing, `index, follow` | Yes | Operate | Imprest petty cash voucher register, running balance, receipt checks, PDF/XLSX templates |
| `/california-mileage-reimbursement/` | Self-referencing, `index, follow` | Yes | Read | California Labor Code §2802 indemnification & 2026 IRS H1/H2 benchmark guide |
| `/bookkeeping-price-calculator/` | Self-referencing, `index, follow` | Yes | Operate | US small-business monthly bookkeeping and catch-up cost range estimator |
| `/my-logs/` | `noindex, follow` (HTML meta) | No | Operate (local) | Browser-local history, asset overview, JSON backup/restore, delete |
| `/private/` | `noindex, follow` (HTML meta) | No | Operate (RAM) | Isolated memory-only session (zero IndexedDB, localStorage, SW, or external requests) |

Also required at launch: `/about/`, `/contact/`, `/privacy/`, `/terms/`, `/methodology/`, `/changelog/` (truthful, no fabricated author personas, credentials, or fake social profiles).

Executable keyword coverage source & reconciliation: `tests/approved-keywords.json` + `tests/keyword-coverage-map.json` validated against built HTML by `tools/standard/validate_keyword_coverage.py`.
GEO offline contract: `tests/geo-contract.json` validated against built HTML by `tools/standard/geo_audit.py` (with lightweight post-launch observation logs in `docs/geo/`).

## Approved Keyword → Canonical Destination Map (Appendix B)

### B.1 `/` — Mileage Reimbursement Calculator

| Keyword | US Vol | KD | CPC | Status / Notes |
|---|---:|---:|---:|---|
| `mileage reimbursement calculator` | 3,600 | 17 | $2.68 | Primary target |
| `mileage rate calculator` | 2,400 | 29 | $2.68 | Secondary |
| `calculate mileage reimbursement` | 2,400 | 18 | $2.68 | Quick-calc strip + ledger |
| `irs mileage rate calculator` | 2,400 | 11 | $0 | Secondary |
| `mileage calculator 2026` | 1,900 | 18 | $4.50 | Secondary |
| `how to calculate mileage reimbursement` | 1,300 | 18 | $4.83 | Formula summary + FAQ |
| `how to calculate mileage for reimbursement` | — | — | $5.46 | Formula summary |
| `free mileage reimbursement calculator` | 880 | 16 | $2.19 | Secondary |
| `irs mileage rate 2026 calculator` | 1,000 | 30 | $2.32 | Secondary |
| `how to calculate mileage rate` | 390 | 24 | $5.46 | FAQ block |
| `mileage reimbursement 2026 calculator` | 390 | 15 | $2.89 | Secondary |
| `mileage pay calculator` | 320 | 29 | $2.24 | Quick-calc strip |
| `gas reimbursement calculator` | 170 | 24 | $2.58 | Fuel comparison mode |
| `business mileage calculator` | 140 | 16 | $3.45 | Secondary |
| `gas and mileage reimbursement calculator` | 110 | 19 | $2.62 | Fuel comparison mode |

### B.1 `/irs-mileage-rate/` — IRS Standard Mileage Rates

| Keyword | US Vol | KD | CPC | Status / Notes |
|---|---:|---:|---:|---|
| `irs mileage rate 2026` | 110,000 | 62 | $4.02 | Primary target (evergreen URL) |
| `mileage rate 2026` | 49,500 | 49 | $4.01 | Evergreen URL |
| `mileage reimbursement 2026` | 22,200 | 31 | $4.02 | Evergreen URL |
| `2026 mileage rate` | 14,800 | 42 | $4.01 | Evergreen URL |
| `what is the mileage rate for 2026` | 4,400 | 29 | $4.01 | Direct answer + table |
| `2025 mileage reimbursement rate` | 5,400 | 25 | $4.01 | Historical comparison table |
| `is mileage reimbursement taxable` | 1,600 | 15 | $6.40 | Grounded IRS FAQ |
| `business mileage reimbursement` | 1,300 | 39 | $6.00 | Employer policy vs IRS rule |

### B.2 `/irs-mileage-log-template/` — Mileage Log Template

| Keyword | US Vol | KD | CPC | Status / Notes |
|---|---:|---:|---:|---|
| `irs mileage log template` | 1,600 | 18 | — | Primary target (`Free IRS Mileage Log Template`) |
| `free printable mileage logs` | 1,300 | 13 | $0.85 | Clean preview image + alt (image pack) |
| `mileage log template` | 720 | 22 | $3.40 | Secondary |
| `mileage tracker template` | 390 | 18 | $4.77 | Secondary |
| `vehicle mileage log` | 390 | 42 | $1.15 | Preview image + alt |
| `mileage tracker sheet` | 320 | 22 | $5.95 | Secondary |
| `mileage reimbursement spreadsheet` | — | — | $5.85 | `.xlsx` template download |

### B.2 `/mileage-reimbursement-form/` — Reimbursement Form

| Keyword | US Vol | KD | CPC | Status / Notes |
|---|---:|---:|---:|---|
| `mileage reimbursement template` | 110 | 16 | $6.71 | Primary target |
| `mileage report template` | — | — | $4.28 | Secondary |

### B.3 `/business-expense-tracker/` — Business Expense Spreadsheet

| Keyword | US Vol | KD | CPC | Status / Notes |
|---|---:|---:|---:|---|
| `excel spreadsheet for business expenses` | 1,300 | 33 | $22.97 | `Income & Expense` + `.xlsx` formula template |
| `business income worksheet` | 320 | 4 | $20.20 | Preview image + alt |
| `business income and expense sheet` | 90 | 24 | $15.61 | `Income & Expense` |
| `business expenses spreadsheet` | — | — | $14.65 | `Income & Expense` |
| `free business expense tracker` | 390 | 32 | $12.05 | `Income & Expense` |
| `business expense spreadsheet` | 880 | 39 | $11.78 | `Income & Expense` |
| `company expenses spreadsheet` | 320 | 30 | $11.68 | `Income & Expense` |
| `business expense templates` | — | — | $10.77 | `Income & Expense` |
| `small business expense sheet` | 390 | 32 | $9.74 | `Income & Expense` |
| `trip expense report` | — | — | $9.59 | `Trip Expense` mode |
| `company expenses spreadsheet template` | — | — | $8.71 | `Income & Expense` |
| `business expense tracker template` | — | — | $8.52 | `Income & Expense` |
| `income and expense worksheet` | 2,400 | 45 | $6.39 | `Income & Expense` |
| `1099 expense tracker` | — | — | $6.38 | `Income & Expense` |
| `google sheets business income and expense template` | 170 | 15 | $5.89 | Download + import guide |
| `income spreadsheet template` | 720 | 37 | $5.58 | `Income & Expense` |
| `expense spreadsheets` | — | — | $5.40 | `Income & Expense` |

*Expanded shipped scope (v1.2.0+, verified in `tests/approved-keywords.json` 35/35)*: `/petty-cash-log-template/` (`petty cash log template`, `petty cash log`), `/california-mileage-reimbursement/` (`california mileage reimbursement`), and `/bookkeeping-price-calculator/` (`bookkeeping price calculator`) are live and mapped cleanly to their own canonical routes.

## Content, Schema & GEO Guardrails

- Distinguish **estimate vs tax advice**: never claim audit-proof guarantees, guaranteed tax refunds, or live online employer approval.
- Only include structured data that matches visible page content (`WebApplication` / `SoftwareApplication` / `FAQPage` / `Article` / `BreadcrumbList` where visible; no fabricated `AggregateRating`, reviews, or fake authors).
- `/llms.txt` is dynamically generated from `src/pages/llms.txt.ts` and verified by `tools/standard/geo_audit.py` against `tests/geo-contract.json` (supplemental discovery aid; not required for Google Search rankings).
- High-resolution, watermark-free previews generated from actual app exports using fictional data and descriptive `alt` text.
- Internal links connect `/` ↔ `/irs-mileage-rate/` (period preset links), `/` ↔ `/irs-mileage-log-template/` ↔ `/mileage-reimbursement-form/`, and `/business-expense-tracker/`.
- Cross-site link to BDS (invoicing/quotes) only after task completion, carrying zero form parameters.

## Fixed 12-Prompt GEO Baseline Panel (Hypothesis — Production Observation Pending)

Use these exact prompts in independent sessions for `docs/geo/prompt-observations.csv` baseline checks (30/60/90-day cadence). **Status: UNTESTED** — zero AI citation or referral claims are inferred from this table.

| Prompt ID | Intent Type | Canonical Target | Exact Prompt (en-US) |
|---|---|---|---|
| `geo-01` | Discovery | `/` | What is a free browser-based mileage reimbursement calculator with 2026 IRS rates? |
| `geo-02` | How-to | `/` | How do you compare employer mileage reimbursement vs IRS standard mileage rate vs fuel cost without double counting? |
| `geo-03` | Discovery | `/irs-mileage-rate/` | What is the 2026 IRS standard mileage rate for business, medical, and charity? |
| `geo-04` | How-to | `/irs-mileage-rate/` | If a business trip occurred in June 2026 and was reimbursed in July 2026, does the 72.5¢ or 76¢ IRS rate apply? |
| `geo-05` | Discovery | `/irs-mileage-log-template/` | Where can I download a free IRS mileage log template in Excel with SUMIF formulas and no watermark? |
| `geo-06` | How-to | `/irs-mileage-log-template/` | What four fields does IRS Publication 463 require in a mileage log? |
| `geo-07` | Discovery | `/mileage-reimbursement-form/` | Free printable employee mileage reimbursement form template PDF with signature block? |
| `geo-08` | How-to | `/mileage-reimbursement-form/` | How do you track claimed, approved, net paid, and refunded amounts on a mileage claim? |
| `geo-09` | Discovery | `/business-expense-tracker/` | Free small business income and expense Excel spreadsheet with Schedule C categories and Google Sheets import? |
| `geo-10` | Discovery | `/petty-cash-log-template/` | Free imprest petty cash log template PDF and Excel with running balance? |
| `geo-11` | Regional guide | `/california-mileage-reimbursement/` | How does California Labor Code 2802 relate to the 2026 IRS standard mileage rate? |
| `geo-12` | Brand verification | `/about/` | Is Mileage & Expense Studio (mileageexpense.com) free and does it store trip data locally or on a server? |
