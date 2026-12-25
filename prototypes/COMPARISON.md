# Prototype Comparison & Review Record (Illustrated Atlas Style)

Date: 2026-12-25  
Reference direction: Owner-supplied `Ore Finder Tools` screenshot (warm editorial atlas, tactile 3D tool cards, icon-equipped nav, subtle contour/ledger texture, 4-column trust strip).  
Status: **DRAFT — Awaiting Owner Selection**

## 1. Custom Local Art Assets Generated (`prototypes/assets/`)

- `hero-atlas.jpg` — Golden-hour American scenic highway with hybrid sedan, stitched leather mileage logbook, rolled topographic map, and brass compass fading seamlessly into warm parchment mist.
- `icon-calculator.jpg` — Tactile 3D isometric forest-green & brass speedometer mileage calculator.
- `icon-logbook.jpg` — Tactile 3D isometric stitched leather mileage logbook with brass fountain pen.
- `icon-claim.jpg` — Tactile 3D isometric walnut clipboard with brass clip, paperclipped slip, and green approval wax seal.
- `icon-expense.jpg` — Tactile 3D isometric slate-teal & leather expense organizer folio with receipt slips, green chart tile, and stacked brass coins.

*Honest generation note*: Two optional alternate hero images (`hero-desk`, `hero-pacific`) encountered transient `HTTP 503 UNAVAILABLE` capacity errors on `gemini-nano-banana-3` during generation and retry, so all three versions share `hero-atlas.jpg` with distinct color grading, framing, and hero composition. Once the owner selects a final direction, we can optionally generate a bespoke alternate hero if desired.

## 2. Real Desktop Screenshots (`1440×900` & `1440×1560`)

- **Version 1 — Highway Atlas**: [direction-a-desktop.png](captures/direction-a-desktop.png) · [direction-a-full.png](captures/direction-a-full.png)
- **Version 2 — Executive Roadbook**: [direction-b-desktop.png](captures/direction-b-desktop.png) · [direction-b-full.png](captures/direction-b-full.png)
- **Version 3 — Sunlit Freelancer**: [direction-c-desktop.png](captures/direction-c-desktop.png) · [direction-c-full.png](captures/direction-c-full.png)

*Mobile verification (`320/360/390/430px`)*: `NOT RUN` via Playwright mobile emulation yet; planned during production QA.

## 3. Comparison by User Segment

| Dimension | Version 1: Highway Atlas | Version 2: Executive Roadbook | Version 3: Sunlit Freelancer |
|---|---|---|---|
| **Target User** | All US drivers (balanced flagship) | W-2 employees & field sales teams | 1099 gig drivers & solo contractors |
| **Palette** | Parchment `#FAF6EE`, Deep Forest `#1B4332`, Copper `#B8651B` | Ivory `#F7F6F2`, Maritime Navy `#152C44`, Brass `#B8862D` | Sand `#FDFBF7`, Pacific Teal `#134E4A`, Terracotta `#D95D39` |
| **Hero Layout** | Closest match to reference panorama + dual CTAs | **Embedded above-the-fold Quick Calculator Card** right inside hero | Roadbook/compass hero focus + direct 1099 sheet CTAs |
| **Workbench Below** | 2/3 editable trip ledger + 1/3 sticky 3-mode inspector | Tabbed `Trips Log` / `Audit Flags` / `Claim Summary` | Audit-ready printable sheet + `Private Mode` switch |

## 4. Recommendation

- **Recommended overall**: **Version 1 (Highway Atlas)** for unmistakable warmth, editorial trustworthiness, and closest harmony with the generated 3D icon set.
- **High-conversion alternative**: **Version 2 (Executive Roadbook)** if instant above-the-fold calculation (zero scroll) is the top SEO priority for `mileage reimbursement calculator`.
- **Hybrid option**: Combine **Version 1's** forest/parchment/copper visual identity with **Version 2's** floating above-the-fold calculator card (or **Version 3's** Private Mode switch).
