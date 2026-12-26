# UI Release Evidence — Mileage & Expense Studio V4

Date: 2026-12-26  
Design lock manifest: `tests/design-lock.json` (12 SHA-256 hashed artifacts including `DESIGN.md`, `docs/ART-DIRECTION.json`, `docs/design-approval.md`, desktop & mobile captures, and original artwork)

## Verified Checks

| Check | Status | Environment / Evidence |
|---|---|---|
| Design Lock integrity | **PASS** | `tools/standard/validate_design_lock.py` (12/12 SHA-256 verified, `0` errors) |
| Art Direction & WCAG AA Contrast | **PASS** | `tools/standard/validate_art_direction.py` (`>= 4.5:1` text, `>= 3:1` focus, lock bound) |
| Typography & Self-Hosted Fonts | **PASS** | Self-hosted `Fraunces` (67 KB) + `Plus Jakarta Sans` (27 KB) under `public/fonts/`; `0` external font requests |
| Multi-Viewport & Reflow QA (Local Edge/Chromium) | **PASS** | `tests/e2e/site-quality.spec.ts` (`54/54` passed across 10 routes × `360/390/768/1024/1440px` + `320px` reflow + text-spacing + `200%` root zoom + `<= 2px` layout rail edges + accessible control names) |
| Multi-Browser CI Matrix (Chromium / Firefox / WebKit) | **PASS** | `.github/workflows/quality-gate.yml` `browser-qa` job passed on Linux CI (Runs `51871455091`, `51907296952`, `51909380253` across 3 engines × 5 viewports) |
| Live Preview Visual & Interactive QA | **PASS** | Live `https://mileage-expense-studio.pages.dev/` audited across 4 rounds on Desktop & Mobile `390×844` covering all 17 routes (`0` console errors, `0` failed requests, `0` page-level horizontal overflow) |
| Executable Core & Golden Calculations | **PASS** | `npx vitest run` (**45/45** passed) + `validate_calculation_cases.py` (`15/15` independent golden cases across 5 engines) |
| Exporters & Excel Formula Verification | **PASS** | Local Microsoft Excel COM recalculated all 5 `.xlsx` workbooks (`0` formula errors) + `validate_export_artifacts.py` (`9/9` CSV, PDF via `pypdf`, and SVG passed) |
| 9 Static Blank Templates | **PASS** | All 9 blank `.xlsx` and `.pdf` files verified non-empty in `dist/downloads/` and live HTTP `200 OK` |

## Defects Caught & Closed During QA

1. **Cross-rate-period frozen snapshot rounding bug** (`src/core/calculator.ts`): Fixed `bandId` collision (`frozen:${rateCents100}:${label}`) and added regression unit test in `tests/integrity.test.ts`.
2. **Sticky header & mobile 3-way toggle** (`src/styles/base.css`, `ExpenseTrackerWorkbench.tsx`): Replaced `overflow-x: hidden` with `overflow-x: clip`, added `--seg-idx` sliding thumb (`deltaX = 0px`), and eliminated `390px` mobile ellipsis truncation.
3. **Odometer rollback error cards & icon** (`TripCalculatorWorkbench.tsx`): Replaced misleading date/MPG subtexts with `"Fix distance input"` and red alert `.basis-callout.is-err`.
4. **320px reflow, 200% zoom & layout rails** (`base.css`, `index.astro`, `MileageLogWorkbench.tsx`, `BookkeepingCalculator.tsx`, `california-mileage-reimbursement/index.astro`): Unified `.footer-inner` rail padding (`0px` edge mismatch), hardened `minmax(min(..., 100%), 1fr)`, and added accessible names to all `<select>` and payment/refund inputs.
5. **Private mode strict zero third-party network & mobile centering** (`BaseLayout.astro`, `PrivateWorkbench.tsx`): Self-hosted fonts + skipped SW on `/private/` + `.table-compact`.
6. **Schedule C percentage sum & banner stacking** (`money.ts`, `ExpenseTrackerWorkbench.tsx`): Added Hamilton Largest Remainder `allocatePercentages` (strictly sums to `100%`) and mutually exclusive success/warning banners.
7. **Rounds 1–4 comprehensive QA hardening** (`03a64a2` → `c1c3b32` → `c576f6a` → `da94478`): Fixed `.btn-forest` hover contrast flash; enabled inline editing across Mileage Log, Expense Tracker, and Petty Cash; isolated negative company rate & negative gas price errors; made collapsed accordion `inert` with zero phantom Tab stops and added `ArrowLeft`/`ArrowRight` segmented toggle keys; enforced Claim Form `Export XLSX` excluded-trip confirmation gate and inline red error banners; neutralized CSV formula injection in annual vehicle report exports; unified UTC month-end clamping; blocked 0-mile saves and flagged blank route / 0-mile log rows; tightened all 8 tool `<title>` tags to `<= 60` characters.

## Honest Untested Scope (`NOT RUN`)

- Physical iOS Safari / Android Chrome real-device hardware & VoiceOver/TalkBack screen-reader testing: `NOT RUN` (automated Chromium/Firefox/WebKit on Linux CI is not a substitute for real handheld hardware)
- Physical printer paper dimension calibration on printed PDF claim form: `NOT RUN`
- Manual Google Sheets cloud upload formula recalculation check: `NOT RUN` (local Microsoft Excel desktop COM verified)
- Custom production domain real-world CrUX / Field CWV data: `NOT RUN`
