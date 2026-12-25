# SEO & GEO Release Evidence — Mileage & Expense Studio V4

Date: 2026-12-25  
Locale: `en-US` (single-language approved scope; copy separated in `src/i18n/en-US.json`; decision documented in `docs/LANGUAGE-DECISION.md`)  
Preview URL: `https://mileage-expense-studio.pages.dev/` (strict `noindex, nofollow` & `Disallow: /` until custom domain connected)

## Release State Summary (`RELEASE-STATE-CONTRACT.md`)

| Dimension | Status | Evidence / Basis |
|---|---|---|
| `IMPLEMENTED` | **PASS** | 17 built pages, 9 static blank templates, self-hosted `.woff2` fonts, `/build-info.json`, `/llms.txt`, `/favicon.ico` |
| `CI_VERIFIED` | **PASS** | GitHub Actions `Quality Gate` (TypeScript + 38 Vitest + Astro build + 7 official Python gates + Chromium/Firefox/WebKit Playwright 162 tests) |
| `PREVIEW_VERIFIED` | **PASS** | Live `https://mileage-expense-studio.pages.dev/` verified via `verify_deployment.py` (`/build-info.json` SHA parity + headers) and browser QA |
| `PRODUCTION_VERIFIED` | **NOT RUN** | Pending owner custom domain purchase & `PUBLIC_SITE_ORIGIN` switch in Cloudflare Pages |
| `SEARCH_VERIFIED` | **NOT RUN** | Pending Google Search Console & Bing Webmaster Tools verification on custom domain |
| `AI_REFERRAL_VERIFIED` | **NOT RUN** | Post-launch manual tracking templates staged in `docs/geo/` |
| `PHYSICAL_VERIFIED` | **NOT RUN** | Physical printer paper scale & Google Sheets manual upload check pending |

## Executed Automated SEO, GEO, Calculation, Keyword & Export Gates

| Gate | Command / Script | Result |
|---|---|---|
| Static SEO Audit | `tools/standard/seo_audit.py --site-dir dist --policy tests/policies/indexation-policy.preview.json --fail-on error` | **PASS** (`17` pages, `0` errors; expected preview `NOINDEX` notices) |
| Offline GEO Contract | `tools/standard/geo_audit.py --site-dir dist --contract tests/geo-contract.json` | **PASS** (8 public routes + `llms.txt` absolute links + `robots.txt`) |
| Keyword Coverage Reconciliation | `tools/standard/validate_keyword_coverage.py --approved tests/approved-keywords.json --mapping tests/keyword-coverage-map.json` | **PASS** (`35/35` approved keywords mapped, immutable SHA-256 verified, `0` intent splits) |
| Golden Calculation Gate | `tools/standard/validate_calculation_cases.py --cases tests/golden-cases.json --observed release-evidence/observed-cases.json` | **PASS** (`15/15` normal/boundary/invalid cases across 5 engines; `formula_source_review: DOCUMENTED`) |
| Export Artifact Gate | `tools/standard/validate_export_artifacts.py --manifest tests/export-manifest.json --output-dir release-evidence/exports` | **PASS** (`9/9` CSV, US Letter `612×792pt` PDF via `pypdf`, and preview SVGs verified) |
| Offline Dist & Lock Gate | `node scripts/verify-dist.mjs` | **PASS** (12/12 design-lock SHA-256, 9/9 downloads, self-hosted fonts, PWA, `build-info.json`, 16 route checks) |

## Route & Schema Coverage (17 Built Routes)

| Route | Indexation (Production) | Sitemap | Structured Data (JSON-LD) |
|---|---|---|---|
| `/` | `index, follow` | Included | `WebApplication` + `FAQPage` |
| `/irs-mileage-rate/` | `index, follow` | Included | `FAQPage` + `BreadcrumbList` |
| `/irs-mileage-log-template/` | `index, follow` | Included | `SoftwareApplication` + `BreadcrumbList` |
| `/mileage-reimbursement-form/` | `index, follow` | Included | `SoftwareApplication` + `BreadcrumbList` |
| `/business-expense-tracker/` | `index, follow` | Included | `SoftwareApplication` + `BreadcrumbList` |
| `/petty-cash-log-template/` | `index, follow` | Included | `SoftwareApplication` + `BreadcrumbList` |
| `/california-mileage-reimbursement/` | `index, follow` | Included | `Article` + `BreadcrumbList` |
| `/bookkeeping-price-calculator/` | `index, follow` | Included | `SoftwareApplication` + `BreadcrumbList` |
| `/about/`, `/contact/`, `/privacy/`, `/terms/`, `/methodology/`, `/changelog/` | `index, follow` | Included | N/A (truthful trust pages) |
| `/my-logs/`, `/private/` | `noindex, follow` | Excluded | N/A (local / RAM-only utility routes) |
| `/404.html` | `noindex, nofollow` | Excluded | N/A (canonical omitted) |

## Privacy & Data-Flow Verification

- All webfonts (`Fraunces` and `Plus Jakarta Sans`, SIL OFL 1.1) are self-hosted under `/fonts/` with **zero third-party CDN requests**.
- Zero advertising tags, zero analytics beacons on preview, and GA4 remains OFF (`N/A`).
- `/private/` disables Service Worker registration, writes zero IndexedDB/localStorage/URL state, and emits zero third-party network requests.
- Official IRS sources are cited from `src/data/irs-rates.json` (table `v2026.2`, verified `2026-12-25`).

## Honest Untested / External Scope (`NOT RUN` / `UNVERIFIED`)

- Custom domain binding, production DNS, and `PUBLIC_SITE_ORIGIN` switch: `NOT RUN`
- Cloudflare Zone AI Crawler / WAF account-level policy screenshot: `NOT RUN`
- Cloudflare Web Analytics beacon receipt on production domain: `NOT RUN`
- Google Search Console / Bing Webmaster Tools verification & sitemap submission: `NOT RUN`
- Live non-brand search indexing, clicks, impressions, or AI referrals: `NOT RUN`
- Pending Appendix A competitor items (`expensebot.ai` 12-mo trend, 3 small-site AS/RD, `driversnote.com` page splits): `UNVERIFIED`
