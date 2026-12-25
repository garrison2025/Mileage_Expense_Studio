# DESIGN.md — Mileage & Expense Studio

Status: **Candidate Final Lock** (awaiting owner sign-off to hash into `tests/design-lock.json`)  
Date: 2026-12-25  
Design families: **Ledger** (primary — tabular financial assumptions, reconciliation, disclosures) + **Precision** (elevated live calculator card with inline units and zero-jump mode switching).  
Reference craft: Synthesizes owner-approved warm atlas direction (`Ore Finder Tools` + `Price every work trip, three ways` reference) with Google's `gemini-frontend-design` hygiene rules (`google-gemini/demolab`).

## 1. Visual Theme & Identity Thesis

An approachable, trustworthy American mileage ledger and reimbursement studio built on warm archival parchment (`#FBF7EE`), deep pine forest (`#163A2B`), and burnished copper (`#A05414` text / `#C26B1F` controls), framed by a softened illustrated scenic highway panorama and four original 3D isometric tool icons.

## 2. Semantic Color Tokens (WCAG 2.2 AA)

| Token | Value | Role |
|---|---|---|
| `--bg` | `#FBF7EE` | Primary page background (warm archival parchment) |
| `--bg-bar` | `#F3EDE0` | Utility notice bar and footer ground |
| `--card` | `#FFFFFF` | Elevated calculator card, ledger panel, inactive tool cards |
| `--sand` | `#EAE0CC` | Segmented toggle track |
| `--sand-soft` | `#F7F1E4` | Inactive answer cards, accordion bar, table header tint, current tool card tint |
| `--forest` | `#163A2B` | Brand wordmark, primary action buttons, active nav pill, active answer card, headings |
| `--forest-dark` | `#0F2B1F` | Hover state for primary buttons and Private Mode banner |
| `--copper` | `#A05414` | Accessible link/label accent on light surfaces |
| `--copper-fill` | `#C26B1F` | Slider thumb, rate dot, active tool-card arrow fill |
| `--ink` | `#1B2921` | Primary body copy and table text |
| `--muted` | `#4B554D` | Secondary copy, table headers, notes (calibrated for >= 4.5:1 on white and parchment) |
| `--border` | `#DFD5C0` | Hairlines and soft card borders |
| `--border-input` | `#C6B9A0` | Form control borders |
| `--err` / `--err-bg` | `#B42318` / `#FEF2F0` | Blocking calculation or odometer rollback errors |

## 3. Typography System

- **Pairing (max 2 families)**:
  - Display / Brand / Section headings: `Georgia, Cambria, "Times New Roman", serif`
  - Body / UI / Numerals: `"Segoe UI", system-ui, -apple-system, Roboto, "Helvetica Neue", Arial, sans-serif` with `font-variant-numeric: tabular-nums` (no 3rd monospace font)
- **Strict 3-step body scale** (brand wordmark, hero `<h1>`, and primary answer numerals exempt):
  - `--t-h`: `1.125rem` (18px) — card titles, panel headers
  - `--t-body`: `0.9375rem` (15px) — body prose, table cells, inputs, primary buttons
  - `--t-sm`: `0.8125rem` (13px) — labels, table headers, utility bar, notes (**zero `< 13px` text above the fold**)
- **Case & copy rules**: Sentence case for all UI labels, nav items, and table headers. No tracked-out `ALL CAPS` micro-labels/eyebrow kickers, no em-dashes in generated copy, concise user-facing text.

## 4. Layout Rails & Responsive Behavior

- **Max container width**: `1380px`, `28px` desktop horizontal padding (`16px` mobile).
- **Header**: Single-line sticky navigation at `y = 0` with icon-equipped links (`Calculator`, `Mileage log`, `Expenses`, `Claim form`, `IRS rates`, `My logs`) and deep-forest active pill.
- **Hero (`/`)**: Two-column desktop stage (`0.9fr` editorial intro + actions / `1.1fr` elevated `Trip calculator` card). At `<= 1120px`, reorders cleanly via CSS grid areas so the compact `<h1>` sits above the `Trip calculator` card right in the first viewport, with secondary CTAs below.
- **Tool cards row**: 4 equal cards using bespoke 3D isometric icons (`assets/icon-calculator.jpg`, `icon-logbook.jpg`, `icon-claim.jpg`, `icon-expense.jpg`). Current route receives `border-color: var(--forest)`, `--sand-soft` fill, and filled copper arrow button.
- **Workbench (V4 §3B)**: Desktop `1.6fr` trip ledger + `0.8fr` sticky right summary/claim control column. Narrow screens (`<= 640px`) render a fixed bottom `Save and next trip` action bar showing the active estimate.

## 5. Signature Interaction & Zero-Jump Rules

- **Segmented input toggle (`Trip distance | Odometer`)** sits **above** the 2×2 input grid. In `Odometer` mode, the `Distance` cell swaps in-place to a fixed-height `Start to End` dual input pair while the slider row stays visible (disabled with live calculated span readout) so card height never jumps.
- **Three independent answers**: `Employer`, `IRS estimate`, and `Fuel cost` sit side by side, clickable to switch the active ledger column. Never summed together.
- **Same-basis comparison line** sits directly beneath the three answers, explicitly stating the business-mileage delta excluding parking (or pausing cleanly when `MPG = 0`).
- **Collapsible assumptions accordion** (`Parking, tolls and fuel`) holds parking/tolls, MPG, gas price, and the `Round trip (×2)` checkbox (auto-disabled in Odometer mode).
- **Private mode** switch reveals a dark pine memory-only notice with one-click `Wipe memory`.

## 6. Motion & Accessibility

- Native CSS transitions naming explicit properties (`background`, `border-color`, `color`, `transform`, `box-shadow`), `140ms–160ms cubic-bezier(0.22, 1, 0.36, 1)`. Zero `transition: all`, zero idle bobbing loops.
- Full `@media (prefers-reduced-motion: reduce)` reset.
- Keyboard accessible segmented toggles, radio cards, accordion, table controls, and visible `2px solid var(--copper)` focus rings.
- All public SEO content readable with JS disabled.

## 7. Guardrails

- No decorative pill/chip clusters, no nested bordered card-in-card cages, no marketing banners blocking the tool workspace.
- No external font CDNs, tracking scripts, or ads inside editing, history, backup, or private mode views.
- Owned local art assets live in `prototypes/assets/` (copied to `public/assets/` during production build): `hero-atlas.jpg`, `icon-calculator.jpg`, `icon-logbook.jpg`, `icon-claim.jpg`, `icon-expense.jpg`, `brand-mark.svg`.
