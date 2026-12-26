# Build Intake Contract — Mileage & Expense Studio V4

- **Source**: Direct Owner Override — owner-supplied specification `Mileage & Expense Studio V4｜美国里程、报销与收支工具建设方案` (2026-12-20 revision, submitted 2026-12-25)
- **Repository**: `https://github.com/garrison2025/Mileage_Expense_Studio.git`
- **Decision**: `GO` (Direct Owner Override; no separate `Traffic-Site-Playbook` commit SHA attached—unknown SEO metrics and pending competitive checks remain explicitly `UNVERIFIED`)
- **Approver / Date**: Site owner / 2026-12-25
- **Target Market**: United States (`en-US`), miles, USD, US Letter default (with A4 option for PDF export)
- **Monetization Mode**: Initial launch **ad-free** (USD 0 recurring infra). Future ad placement (Adsterra-first when approved) restricted to eligible public areas outside editing/history/private contexts.
- **Cost & Infrastructure Cap**: USD 0 recurring infrastructure (excluding approved domain renewal). GitHub + Cloudflare Pages static hosting, 100% browser-local IndexedDB computation, no cloud accounts, no paid APIs, no server database, no link buying.

## Shipped Routes & Tasks

| Route | Indexation | Core User Task |
|---|---|---|
| `/` | `index, follow` | Instant 3-mode mileage calculator (Employer Reimbursement / IRS Mileage Estimate / Fuel Cost Estimate) + multi-trip expansion into log/claim |
| `/irs-mileage-log-template/` | `index, follow` | Edit, paste/CSV import, batch route shift, quarterly/client/project filters, annual vehicle report, audit odometer gaps/duplicates, export filled XLSX/CSV/PDF + blank templates |
| `/mileage-reimbursement-form/` | `index, follow` | Period/trip selection, company/employee/department/approval/signature fields, partial approval & reimbursement ledger, excluded-trip confirmation gate, multi-page PDF & XLSX |
| `/business-expense-tracker/` | `index, follow` | `Income & Expense`, `Trip Expense`, and embedded `Petty Cash` modes, inline row editing, monthly/category summaries, Schedule C organizing labels, Sheets import instructions |
| `/irs-mileage-rate/` | `index, follow` | Current & historical IRS rate tables (2025, 2026 H1/H2), payment-date vs incurred-date rule, jump back to calculator with period preset |
| `/petty-cash-log-template/` | `index, follow` | Imprest petty cash voucher register, running balance, receipt tracking, inline editing, PDF/XLSX/CSV filled & blank templates |
| `/california-mileage-reimbursement/` | `index, follow` | California Labor Code §2802 indemnification & 2026 IRS H1/H2 benchmark guide |
| `/bookkeeping-price-calculator/` | `index, follow` | US small-business monthly bookkeeping and catch-up cleanup cost range estimator |
| `/my-logs/` | `noindex, follow` (excluded from sitemap) | Browser-local history lookup, asset counts, JSON backup export/restore preview, delete all local records |
| `/private/` | `noindex, follow` (excluded from sitemap) | Isolated RAM-only session (no IndexedDB, localStorage, Service Worker, or third-party requests) |

## Authoritative Rate Baseline (Cents per Mile)

Verify against primary IRS sources before public launch and via monthly GitHub Actions check:
- `2025-01-01` to `2025-12-31`: Business `70`, Medical/qualified moving `21`, Charity `14`
- `2026-01-01` to `2026-06-30`: Business `72.5`, Medical/qualified moving `20.5`, Charity `14`
- `2026-07-01` to `2026-12-31`: Business `76`, Medical/qualified moving `23.5`, Charity `14`
- Sources:
  - https://www.irs.gov/tax-professionals/standard-mileage-rates
  - https://www.irs.gov/newsroom/irs-sets-2026-business-standard-mileage-rate-at-725-cents-per-mile-up-25-cents
  - https://www.irs.gov/irb/2026-29_irb
  - https://www.irs.gov/instructions/i1040sc
  - https://www.irs.gov/publications/p463

## Acceptance Baseline

22 executable business acceptance cases (`M01`–`M22`) covering 2026 H1/H2 split, incurred vs paid date rule, round-trip vs odometer lock, per-trip rounding disclosure, medical/charity categories, MPG=0 isolation, 50-row import + undo, duplicate parking guard, uncovered dates & frozen snapshots, claim/approval/refund ledger, multi-tab concurrency, idempotency, private mode isolation, backup validation, and submitted-trip deletion guard.

## Unverified / Pending Research Items (`UNVERIFIED`)

From Appendix A (2026-12-20 snapshot — do not treat as guarantees):
- `expensebot.ai` trailing 12-month traffic trend: `UNVERIFIED`
- Domain AS/RD for 3 smaller samples (`expensebot.ai`, `expressmileage.com`, `namequick.app`): `UNVERIFIED`
- `driversnote.com` per-page traffic breakdown: `UNVERIFIED`
- Current live top-10 SERP review for business expense & reimbursement form queries: `UNVERIFIED`
- Post-launch traffic, RPM, retention, and AI citation outcomes: `UNVERIFIED`

## Non-Goals (P0 Out of Scope)

- 50-state programmatic SEO pages
- Arbitrary `.xlsx` file import (CSV & pasted Excel TSV only in P0)
- GPS tracking, OCR receipt scanning, live route/toll mapping APIs, cloud accounts/approval workflows, tax filing
- Automatic sync with BDS (manual transcription or explicit user-selected minimal handoff only)
- Domain purchase recommendation prior to passing proactive defect closure (`AGENTS.md` owner directive 2026-12-15)
