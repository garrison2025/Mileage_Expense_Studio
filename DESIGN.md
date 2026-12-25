# DESIGN.md — Mileage & Expense Studio

Status: **APPROVED & LOCKED** (hashed in `tests/design-lock.json`, validated by `tools/standard/validate_design_lock.py` and `tools/standard/validate_art_direction.py`)  
Date: 2026-12-25  
Design families: **Ledger** (primary: tabular financial assumptions, reconciliation, unified KPI strips, subtle archival graph-paper ledger surface) + **Precision** (elevated live calculator card with inline units, copper slider, Ramp-style live ledger ribbon, and zero-jump mode switching).  
Reference craft: Synthesizes owner-approved warm archival direction (`Ore Finder Tools` + `Infinity9` editorial serif hierarchy + `Ramp` live ledger strip & policy guardrail + `Plausible` unified KPI bar + `Brilliant` interactive template preview stage + `Korab` subtle ledger grid) under `gemini-frontend-design` hygiene rules.

## 1. Visual Theme & Identity Thesis

An approachable, trustworthy American mileage ledger and reimbursement studio built on warm archival parchment (`#FAF7F0`) with a subtle `32px` accounting graph-paper grid, deep pine forest ink (`#12372A`), and burnished terracotta copper (`#9E4E14` text / `#C4651E` controls), framed by a softened illustrated scenic highway panorama and four original 3D isometric tool icons.

## 2. Semantic Color Tokens (WCAG 2.2 AA Verified)

| Token | Value | Role |
|---|---|---|
| `--bg` | `#FAF7F0` | Primary page background (warm archival parchment with `2.6%` forest ledger grid) |
| `--bg-bar` | `#F2ECE0` | Utility notice bar and structured 3-column footer ground |
| `--card` | `#FFFFFF` | Elevated calculator card, unified KPI bar, ledger panels, inactive tool cards |
| `--sand` | `#EAE0CD` | Segmented toggle track and progress bar tracks |
| `--sand-soft` | `#F7F1E5` | Inactive answer cards, accordion bar, accent KPI column, current tool card tint |
| `--forest` | `#12372A` | Brand wordmark, primary action buttons, active nav pill, active answer card, headings |
| `--forest-dark` | `#0B241B` | Hover state for primary buttons and Private Mode banner |
| `--forest-tint` | `#ECF3EE` | Same-basis policy guardrail callout and active summary row highlight |
| `--copper` | `#9E4E14` | Accessible link/label accent on light surfaces (5.6:1+ contrast) |
| `--copper-fill` | `#C4651E` | Slider thumb, accent KPI top bar, active tool-card arrow fill, primary proportion bar |
| `--ink` | `#17231D` | Primary body copy and table text |
| `--muted` | `#4C5850` | Secondary copy, table headers, notes (6.9:1+ on parchment, 7.4:1+ on white) |
| `--border` | `#E2D8C5` | Architectural hairlines and unified KPI cell dividers |
| `--border-input` | `#C9BC9F` | Form control borders |
| `--err` / `--err-bg` | `#B42318` / `#FEF2F0` | Blocking calculation or odometer rollback errors |

## 3. Typography System (Self-Hosted, Zero Third-Party Font Requests)

- **Pairing (strictly 2 self-hosted families under `public/fonts/`, SIL Open Font License 1.1)**:
  - Display / Brand / Section headings / Editorial KPI numerals: `"Fraunces"` (`fraunces-latin-var.woff2`, variable opsz 9..144, weight 500–700, fallback `Georgia, Cambria, serif`)
  - Body / UI / Tables / Tabular figures: `"Plus Jakarta Sans"` (`plus-jakarta-sans-latin-var.woff2`, variable weight 400–700, fallback `-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`) with `font-variant-numeric: tabular-nums` (no 3rd monospace font)
- **Strict 3-step body scale** (brand wordmark, hero `<h1>`, and primary KPI/answer numerals exempt):
  - `--t-h`: `1.125rem` (18px) — card titles, panel headers
  - `--t-body`: `0.9375rem` (15px) — body prose, table cells, inputs, primary buttons
  - `--t-sm`: `0.8125rem` (13px) — labels, table headers, utility bar, notes (zero `< 13px` text above the fold)
- **Case & copy rules**: Sentence case for UI labels, nav items, and table headers. Zero uppercase eyebrow kickers, zero decorative non-interactive chips, zero em-dashes in UI copy.

## 4. Layout Rails & Responsive Behavior

- **Shared page rail (`data-layout-group="page"`)**: `max-width: 1380px`, `28px` desktop horizontal padding (`16px` mobile at `<= 640px`), shared identically by header nav (`nav`), utility ribbon (`utility`), page shell (`shell`), and structured 3-column footer (`footer`) within `<= 2px` edge tolerance.
- **Header**: Single-line sticky pill navigation at `y = 0` (`overflow-x: clip` on `html, body`) transitioning smoothly to a frosted elevated bar on scroll (`body.is-scrolled`).
- **Hero (`/`)**: Two-column desktop stage (`0.88fr` editorial intro + single primary CTA / `1.12fr` elevated `Trip calculator` card), followed directly by the full-bleed Ramp-inspired `.live-strip` local ledger status ribbon.
- **Workbenches & Unified KPI Strip**: All multi-metric workbenches (`/irs-mileage-log-template/`, `/business-expense-tracker/`, `/mileage-reimbursement-form/`, `/petty-cash-log-template/`, `/my-logs/`, `/private/`) use a single Plausible-style unified `.kpi-grid` with `1px` hairline dividers and animated Fraunces numerals (`useAnimatedCents`), plus animated `.bar-track`/`.bar-fill` proportion & progress gauges.
- **Interactive Template Gallery (`/`)**: Five watermark-free preview SVGs arranged in a Brilliant-inspired `.template-stage` with gentle desktop alternating paper tilt that straightens on hover (flat on tablets/mobile and `prefers-reduced-motion`).
- **Mobile (`360px` / `390px` & `320px` reflow)**: Zero document-level horizontal overflow; `.mobile-save-bar` sits cleanly above `148px` footer bottom padding so footer links remain unobstructed.

## 5. Signature Interactions & Zero-Jump Rules

- **Segmented input toggles (`.seg-sliding` / `.seg-sliding-3`)**: Hardware-accelerated sliding white thumb aligned `0px` to active button across desktop and mobile (`Income & Exp` compact label below `440px` to prevent ellipsis).
- **Three independent answers**: `Employer`, `IRS estimate`, and `Fuel cost` sit side by side with `180ms` cubic ease-out number count tweens (`useAnimatedCents`) and live same-basis guardrail callout (switching cleanly to red `.is-err` alert on odometer rollback or amber `.is-warn` when `MPG = 0`).
- **Smooth mode transitions**: `.tab-stage` (`220ms`) on mode switches, `.row-new` highlight on newly added ledger rows, and `acc-collapse` grid-row accordions.

## 6. Motion & Accessibility

- Explicit CSS transitions (`140ms–340ms cubic-bezier(0.22, 1, 0.36, 1)`), zero `transition: all`, zero idle bobbing loops.
- Full `@media (prefers-reduced-motion: reduce)` reset collapsing transitions, animations, and card tilt.
- WCAG 2.2 AA: keyboard `.skip-link` to `#main-content`, visible `2px solid var(--copper-fill)` focus rings, accessible labels on every interactive input/select, semantic table status indicators, and full static crawlable HTML with JS disabled.

## 7. Guardrails & Provenance

- Zero third-party font CDNs, zero external trackers, zero ads at launch.
- Self-hosted SIL OFL fonts live in `public/fonts/`; owned original artwork lives in `prototypes/assets/` (copied to `public/assets/`).
- `/private/` disables Service Worker registration and runs strictly in RAM with zero browser persistence.
