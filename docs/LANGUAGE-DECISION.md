# Language Scope Decision — Mileage & Expense Studio V4

Per `Website-Starter-Standard` (`STATIC-LOCALIZATION.md` & `AGENTS.md` §1):

- **Primary & Sole P0 Language**: `en-US` (United States English)
- **Additional Locales in P0**: None (0 additional locales)
- **Owner Decision Status**: Recommended default `en-US` single-language (awaiting explicit owner confirmation only if any additional locale is requested)

## Rationale

| Factor | Assessment |
|---|---|
| Domain coupling | Core rules are US-specific: IRS standard mileage rates (cents/mile), IRS mid-year 2026 adjustment, Schedule C / Publication 463 categories, US miles & US gallons, USD integer-cent ledger, US Letter printable forms. |
| Candidate markets (`es-US`, `en-CA`, `en-GB`) | Not approved for P0. Canada (CRA per-km rates, CAD) and UK (HMRC AMAP, GBP) require distinct tax/rate rule sets, not simple translation. `es-US` lacks validated keyword/SERP evidence in the V4 handoff (`UNVERIFIED`). |
| Maintenance & quality cost | Expanding locales before validating core US tool completion, export compatibility (Excel/Google Sheets/PDF), and organic traction would dilute effort and increase QA surface across 22 acceptance cases. |
| Keep-current option | **Recommended**: Ship complete `en-US` P0 across all 6 routes first. Revisit `es-US` only after post-launch query evidence justifies dedicated Spanish keyword research and owner approval. |

## Engineering Safeguard

Even with a single `en-US` locale, **separate copy from calculation and storage logic from day 1** (e.g., `src/i18n/en-US.json` for labels, errors, disclosures, and form copy). No IP-based redirects, no placeholder locale routes, no hreflang stubs until a second locale is explicitly approved and complete.
