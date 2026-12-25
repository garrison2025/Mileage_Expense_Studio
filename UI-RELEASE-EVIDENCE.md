# UI Release Evidence — Mileage & Expense Studio V4

Date: 2026-12-25  
Design lock manifest: `tests/design-lock.json` (10 SHA-256 hashed artifacts, **PASS**)

## Verified Checks

| Check | Status | Environment / Evidence |
|---|---|---|
| Design Lock integrity | **PASS** | `node scripts/verify-dist.mjs` (10/10 SHA-256 verified) |
| Desktop `1440×900` opening viewport (`/`) | **PASS** | `docs/evidence/captures/prod-home-desktop.png` (headless Edge) |
| Desktop `1440×1800` full view (`/`) | **PASS** | `docs/evidence/captures/prod-home-full.png` |
| Desktop `/irs-mileage-log-template/` | **PASS** | `docs/evidence/captures/prod-log-desktop.png` |
| Desktop `/mileage-reimbursement-form/` | **PASS** | `docs/evidence/captures/prod-claim-desktop.png` (fixed `Pending` state when `B === null`) |
| Desktop `/business-expense-tracker/` | **PASS** | `docs/evidence/captures/prod-expense-desktop.png` |
| Desktop `/irs-mileage-rate/` | **PASS** | `docs/evidence/captures/prod-rates-desktop.png` |
| Desktop `/my-logs/` (`noindex`) | **PASS** | `docs/evidence/captures/prod-mylogs-desktop.png` |
| M01–M22 executable golden cases | **PASS** | `npx.cmd vitest run` (22/22 passed) |
| Exporters (CSV BOM + injection, XLSX formulas, PDF multi-page) | **PASS** | `npx.cmd vitest run` (3/3 passed) |
| 7 static blank templates in `/downloads/` | **PASS** | Verified non-empty in `dist/downloads/` |

## Defects Found & Closed During QA

1. `ClaimFormWorkbench.tsx`: `Due / Overpaid` displayed `Unavailable` instead of `Pending` when approval `B === null` (`formatCents(null)` fallback). Fixed and re-verified.
2. `TripCalculatorWorkbench.tsx`: CSS `text-transform: capitalize` capitalized `Or` and `Mi` in `Medical Or Moving (100.00 Mi)`. Fixed to clean sentence case (`Medical or moving (100.00 mi)`).

## Honest Untested Scope (`NOT RUN`)

- Physical iOS Safari / Android Chrome real-device testing: `NOT RUN`
- Playwright Chromium/Firefox/WebKit matrix at `320/360/390/430/768/1024/1920px`: `NOT RUN` (desktop headless Edge verified at `1440×900` / `1440×1800`)
- Manual Excel desktop & Google Sheets upload formula recalculation check: `NOT RUN`
- Live Cloudflare Pages production deployment & real-world CWV field data: `NOT RUN`
- Independent third-party visual critique: `NOT RUN` (owner approved design lock)
