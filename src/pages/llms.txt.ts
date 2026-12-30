import type { APIRoute } from 'astro';
import { SITE_ORIGIN } from '../config/site';

export const GET: APIRoute = () => {
  const base = SITE_ORIGIN;
  const body = `# Mileage & Expense Studio

> Free, zero-account, browser-local mileage reimbursement calculator, 2026 IRS standard mileage rate reference, mileage logbook, employee claim form builder, and small business expense & petty cash studio.

## Core Principles
- **Browser-local privacy**: All calculations, IndexedDB storage, self-hosted fonts, and CSV/XLSX/PDF exports run directly on the user's device with no accounts, server databases, third-party font CDNs, or advertising trackers.
- **Three independent calculations (never added together)**:
  1. Employer mileage reimbursement (confirmed business miles * company rate + policy-allowed parking/tolls).
  2. IRS standard mileage estimate (grouped by purpose and effective date period; recordkeeping estimate only, not tax advice).
  3. Gasoline fuel cost estimate (miles / MPG * gas price per gallon; excludes parking and non-fuel ownership costs).
- **Fixed-point arithmetic**: Integer USD cents, integer hundredths of a mile (0.01 mi), up to 4-decimal company rates ($0.0001/mi), local YYYY-MM-DD dates, and per-trip half-up rounding to $0.01.

## Official IRS Standard Mileage Rate Benchmarks (Table v2027.1, 2020–2027)
- **2027 full year (2027-01-01 to 2027-12-31, announced 2026-12-28 via IR-2026-155 / Notice 2027-2)**: Business 76.5c/mi (36c depreciation, up from 35c in 2026), Medical or qualified moving 22.5c/mi, Charity 14c/mi.
- **2020 full year (2020-01-01 to 2020-12-31)**: Business 57.5c/mi, Medical or qualified moving 17c/mi, Charity 14c/mi.
- **2021 full year (2021-01-01 to 2021-12-31)**: Business 56c/mi, Medical or qualified moving 16c/mi, Charity 14c/mi.
- **Jan to Jun 2022 (2022-01-01 to 2022-06-30)**: Business 58.5c/mi, Medical or qualified moving 18c/mi, Charity 14c/mi.
- **Jul to Dec 2022 (2022-07-01 to 2022-12-31)**: Business 62.5c/mi, Medical or qualified moving 22c/mi, Charity 14c/mi.
- **2023 full year (2023-01-01 to 2023-12-31)**: Business 65.5c/mi, Medical or qualified moving 22c/mi, Charity 14c/mi.
- **2024 full year (2024-01-01 to 2024-12-31)**: Business 67c/mi, Medical or qualified moving 21c/mi, Charity 14c/mi.
- **2025 full year (2025-01-01 to 2025-12-31)**: Business 70c/mi, Medical or qualified moving 21c/mi, Charity 14c/mi.
- **Jan to Jun 2026 (2026-01-01 to 2026-06-30)**: Business 72.5c/mi, Medical or qualified moving 20.5c/mi, Charity 14c/mi.
- **Jul to Dec 2026 (2026-07-01 to 2026-12-31)**: Business 76c/mi, Medical or qualified moving 23.5c/mi, Charity 14c/mi.
- **2026 mid-year employee reimbursement rule**: Both the incurred trip date and payment date must be on or after 2026-07-01 to apply 76c/mi.

## Key Pages
- [Mileage Reimbursement Calculator](${base}/)
- [IRS Mileage Rate 2027 (76.5c) and 2020-2026 History](${base}/irs-mileage-rate/)
- [Free IRS Mileage Log Template](${base}/irs-mileage-log-template/)
- [Employee Mileage Reimbursement Form](${base}/mileage-reimbursement-form/)
- [Small Business Expense Tracker](${base}/business-expense-tracker/)
- [Petty Cash Log Template](${base}/petty-cash-log-template/)
- [California Mileage Reimbursement Guide](${base}/california-mileage-reimbursement/)
- [Bookkeeping Price Calculator](${base}/bookkeeping-price-calculator/)
- [Calculation Methodology](${base}/methodology/)
- [Privacy Policy](${base}/privacy/)
- [About](${base}/about/)

## Blank Downloadable Templates
- [IRS Mileage Log Blank XLSX](${base}/downloads/irs-mileage-log-template.xlsx)
- [IRS Mileage Log Blank PDF](${base}/downloads/irs-mileage-log-printable-blank.pdf)
- [Employee Reimbursement Form Blank PDF](${base}/downloads/employee-mileage-reimbursement-form.pdf)
- [Employee Reimbursement Form Blank XLSX](${base}/downloads/employee-mileage-reimbursement-form.xlsx)
- [Business Income and Expense Blank XLSX](${base}/downloads/small-business-income-expense-tracker.xlsx)
- [Business Income and Expense Blank PDF](${base}/downloads/small-business-income-expense-printable.pdf)
- [Trip Expense Report Blank XLSX](${base}/downloads/trip-expense-report-template.xlsx)
- [Petty Cash Log Blank PDF](${base}/downloads/petty-cash-log-template.pdf)
- [Petty Cash Log Blank XLSX](${base}/downloads/petty-cash-log-template.xlsx)
`;

  return new Response(body, {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
};
