# UI Research & Frontier Reference Study — Mileage & Expense Studio V4

Date: 2026-12-25  
Design family selection: **Ledger** (primary — tabular financial assumptions, reconciliation, disclosures) + **Precision** (secondary — instant calculator strip with live validation and clear units).

> Note: Entries below synthesize documented public product patterns and published design articles (`VoltAgent/awesome-design-md` / official design refresh essays / V4 competitive snapshot). Live authenticated screenshots of third-party products were **not** captured in this offline session; no external brand assets, code, fonts, or palettes are copied.

## 1. Frontier Product Patterns (5 Products Across 3 Domains)

| Product | Domain | Observed / Documented Pattern | Transferable Decision for Mileage & Expense Studio |
|---|---|---|---|
| **Linear** | Developer / issue operations | Reduced competing surface layers, crisp 1px hairlines, clear separation between view controls and data rows (`Behind the latest design refresh`, 2026-03-12). | Keep the compact workbench header strictly for context (Month, Vehicle, Mode, Quick Calc) and use subtle hairlines instead of nested card boxes. |
| **Stripe Billing / Ledger** | Fintech / accounting | Strict right-aligned tabular numerals (`tabular-nums`), explicit status chips (Draft / Submitted / Approved / Reconciled), unmistakable distinction between billed, approved, and settled amounts. | Separate **Claimed (A)**, **Approved (B)**, **Net Paid (N)**, **Unapproved (A−B)**, **Due**, and **Overpaid** as distinct labeled readouts—never conflate blank approval with zero. |
| **Airtable Grid** | Spreadsheet / structured data | Dense inline-editable rows with clear active-cell focus rings, sticky headers, and subtle contextual validation flags without kicking users to a modal for every cell. | Support direct desktop inline editing with keyboard tabbing and a clean single-row mobile editor with "Save & Next". |
| **Figma Web System** | Design tooling | Semantic typography roles tested against real long labels, numeric extremes, and error states before freezing component variants (`Updating our web system`, 2024). | Use distinct roles for display heading, compact UI labels, body prose, and tabular financial numerals; never use decorative display fonts on numbers or form labels. |
| **Vercel Geist** | Developer infrastructure | High-contrast monochrome structure with restrained accent signaling reserved exclusively for active state and semantic status. | Reserve warm brass/cobalt/teal exclusively for active controls, selected mode, and primary actions; keep financial tables calm and ink-on-paper legible. |

## 2. Analogous Task & Competitor UX Analysis

| Site / Task | Strength to Respect | UX Friction / Opportunity for Us |
|---|---|---|
| **Ramp Mileage Calculator** | Fast above-the-fold single-number answer; clean rate breakdown. | Primarily single-trip quick math; lacks multi-trip local ledger, odometer gap audits, split-year 2026 H1/H2 batching, and printable signed claim forms. |
| **Driversnote** | Clear evergreen IRS mileage rate page and downloadable log templates; strong Schedule C expense spreadsheet angle. | Pushes users toward account/app signup for full workflows; our zero-account browser-local workbench delivers filled XLSX/CSV/PDF exports immediately. |
| **Timesheets.com** | Transparent formula explanation and clear FAQ directly below the calculator. | Dated dense form chrome and weaker visual hierarchy between employer reimbursement vs IRS estimate vs fuel cost. |
| **ExpressMileage** | High image-pack visibility for printable mileage log layouts. | Visual previews should reflect real exported sheets (not static mockups) with watermark-free PDF/XLSX parity. |

## 3. Three Structurally Distinct Prototype Directions

All three share identical content, navigation (`Calculator` | `Mileage Log` | `Expense Tracker` | `Claim Form` | `IRS Rates` | `My Logs`), 3 sample datasets (`Weekly Sales Visits`, `1099 Gig Driver`, `Client Site Round Trip`), and real working V4 math:

1. **Direction A — Editorial Ledger Workbench (`direction-a-ledger-workbench.html`)**
   - *Aesthetic*: Archival ledger paper (`#F7F5F0`), crisp white table sheet (`#FFFFFF`), deep forest ink (`#14241E`), brass accent (`#9A6B16`).
   - *Structure*: Unified top compact control ribbon → 2/3 editable accounting ledger table + 1/3 sticky Right Inspector (Purpose summary, 3-mode comparison, audit flags, live Claim preview). Clicking a summary row highlights matching trips.
2. **Direction B — Precision Split Console (`direction-b-precision-split.html`)**
   - *Aesthetic*: Cool architectural slate (`#F4F6F9`), deep cobalt-navy (`#16324F`), crisp steel borders (`#D6DEE8`), amber alert (`#B45309`).
   - *Structure*: Asymmetric split console — fixed 420px Left Quick-Calc + 3-Mode Comparison panel (Employer / IRS / Fuel clearly isolated and never summed) alongside a Right Multi-Trip Workspace with tabbed views (Trip Log / Audit Flags / Claim Preview).
3. **Direction C — Audit-Ready Document Sheet (`direction-c-document-sheet.html`)**
   - *Aesthetic*: Drafting-desk neutral backdrop (`#ECEFF3`) framing a sharp white printable sheet (`#FFFFFF`), charcoal ink (`#111827`), verified teal (`#0F766E`).
   - *Structure*: Full-width spreadsheet-first document sheet — top utility toolbar (Period, Vehicle, Sample, Private Mode toggle, Export preview) → inline Quick-Add strip → full-width dense grid with inline audit pills → collapsible Reconciliation & Export Drawer.
