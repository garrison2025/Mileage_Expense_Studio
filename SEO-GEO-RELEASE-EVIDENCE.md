# SEO & GEO Release Evidence — Mileage & Expense Studio V4

Date: 2026-12-25  
Locale: `en-US` (single-language P0; copy separated in `src/i18n/en-US.json`)

## Offline Built-HTML Checks (`node scripts/verify-dist.mjs`)

| Route | Indexation | Sitemap | Canonical | Status |
|---|---|---|---|---|
| `/` | `index, follow` | Included | Self-referencing | **PASS** |
| `/irs-mileage-log-template/` | `index, follow` | Included | Self-referencing | **PASS** |
| `/mileage-reimbursement-form/` | `index, follow` | Included | Self-referencing | **PASS** |
| `/business-expense-tracker/` | `index, follow` | Included | Self-referencing | **PASS** |
| `/irs-mileage-rate/` | `index, follow` | Included | Self-referencing | **PASS** |
| `/my-logs/` | `noindex, follow` | Excluded | Self-referencing | **PASS** |
| `/private/` | `noindex, follow` | Excluded | Self-referencing | **PASS** |
| `/about/`, `/contact/`, `/privacy/`, `/terms/`, `/methodology/`, `/changelog/` | `index, follow` | Included | Self-referencing | **PASS** |

- All 13 routes have unique `<title>` and `<meta name="description">`.
- `dist/sitemap.xml` excludes `/my-logs/` and `/private/`.
- `public/robots.txt` allows crawling and points to `/sitemap.xml`.
- Homepage includes grounded `WebApplication` JSON-LD matching visible content (zero fabricated ratings or authors).
- Zero ads or third-party tracking loaded on initial launch.
- Primary IRS citations link directly from `src/data/irs-rates.json` with verified date `2026-12-25`.

## Honest Untested / External Scope (`NOT RUN`)

- Live domain purchase, DNS, and Cloudflare Pages deployment: `NOT RUN`
- Google Search Console property verification & sitemap submission: `NOT RUN`
- Cloudflare Web Analytics receipt verification: `NOT RUN`
- Real search indexing, impressions, clicks, or AI citations: `NOT RUN`
- Pending Appendix A competitor items (`expensebot.ai` 12-mo trend, 3 small-site AS/RD, `driversnote.com` page splits): `UNVERIFIED`
