import rateTableJson from '../data/irs-rates.json';
import { compareLocalDates, isValidLocalDate, rateCentsToHundredths, type RateCents100 } from './money';

export type TripPurpose = 'business' | 'medical' | 'charity' | 'commute' | 'personal';

export interface RateBand {
  id: string;
  label: string;
  from: string;
  to: string;
  ratesCentsPerMile: {
    business: number;
    medical: number;
    charity: number;
  };
}

export interface RateTable {
  schemaVersion: number;
  version: string;
  unit: string;
  verifiedDate: string;
  sources: string[];
  notes: string;
  periods: RateBand[];
}

export interface RateLookupOptions {
  /** True when calculating an employer reimbursement referencing the IRS standard rate. */
  isEmployeeReimbursement?: boolean;
  /** Local YYYY-MM-DD payment date (required to finalize 2026 mid-year transition checks). */
  paidDate?: string | null;
  /** Optional custom table override (used for snapshot/version tests such as M09). */
  table?: RateTable;
}

export interface RateLookupResult {
  bandId: string;
  label: string;
  rateCentsPerMile: number;
  rateCents100: RateCents100;
  tableVersion: string;
  /** True when incurred on/after 2026-07-01 for employee reimbursement but paidDate is not yet confirmed. */
  provisional: boolean;
  reason?: string;
}

export const DEFAULT_RATE_TABLE: RateTable = rateTableJson as RateTable;

export function getLatestCoveredDate(table: RateTable = DEFAULT_RATE_TABLE): string {
  return table.periods.reduce((latest, p) => (p.to > latest ? p.to : latest), '');
}

const MID_YEAR_2026_CUTOFF = '2026-07-01';

/**
 * Look up the applicable IRS standard mileage rate using local calendar dates (no UTC shift).
 * Enforces the 2026 mid-year employee reimbursement rule:
 * both incurredDate and paidDate must be >= 2026-07-01 to apply 76 cents/mile.
 */
export function lookupIrsRate(
  incurredDate: string,
  purpose: TripPurpose,
  options: RateLookupOptions = {}
): RateLookupResult | null {
  const table = options.table ?? DEFAULT_RATE_TABLE;

  if (purpose === 'commute' || purpose === 'personal') {
    return {
      bandId: 'non-deductible',
      label: 'Non-deductible',
      rateCentsPerMile: 0,
      rateCents100: 0,
      tableVersion: table.version,
      provisional: false,
    };
  }

  if (!isValidLocalDate(incurredDate)) {
    return null;
  }

  const matchingBand = table.periods.find(
    (p) => compareLocalDates(incurredDate, p.from) >= 0 && compareLocalDates(incurredDate, p.to) <= 0
  );

  if (!matchingBand) {
    return null; // Uncovered date (M09)
  }

  // M02: 2026 mid-year employee reimbursement requires BOTH incurred date and paid date >= 2026-07-01
  // Scope strictly to 2026-h1 and 2026-h2 so 2020-2025 historical trips paid later keep their own period rate.
  if (
    options.isEmployeeReimbursement &&
    purpose === 'business' &&
    (matchingBand.id === '2026-h1' || matchingBand.id === '2026-h2')
  ) {
    const incurredInH2 = matchingBand.id === '2026-h2';
    const paidDate = options.paidDate ?? null;

    if (matchingBand.id === '2026-h1' && paidDate && isValidLocalDate(paidDate) && paidDate >= MID_YEAR_2026_CUTOFF) {
      // June 2026 expense paid in July 2026 MUST remain at 2026 H1 rate (72.5c/mi)
      const h1 = table.periods.find((p) => p.id === '2026-h1');
      if (h1) {
        return {
          bandId: h1.id,
          label: h1.label,
          rateCentsPerMile: h1.ratesCentsPerMile.business,
          rateCents100: rateCentsToHundredths(h1.ratesCentsPerMile.business),
          tableVersion: table.version,
          provisional: false,
          reason: 'Expense incurred before 2026-07-01 uses Jan to Jun 2026 rate even when paid later.',
        };
      }
    }

    if (incurredInH2 && (!paidDate || !isValidLocalDate(paidDate))) {
      return {
        bandId: matchingBand.id,
        label: matchingBand.label,
        rateCentsPerMile: matchingBand.ratesCentsPerMile.business,
        rateCents100: rateCentsToHundredths(matchingBand.ratesCentsPerMile.business),
        tableVersion: table.version,
        provisional: true,
        reason: 'Provisional estimate: confirm payment date on or after 2026-07-01 for formal reconciliation.',
      };
    }

    if (incurredInH2 && paidDate && paidDate < MID_YEAR_2026_CUTOFF) {
      const h1 = table.periods.find((p) => p.id === '2026-h1');
      if (h1) {
        return {
          bandId: h1.id,
          label: h1.label,
          rateCentsPerMile: h1.ratesCentsPerMile.business,
          rateCents100: rateCentsToHundredths(h1.ratesCentsPerMile.business),
          tableVersion: table.version,
          provisional: false,
          reason: 'Paid before 2026-07-01, so Jan to Jun 2026 rate applies.',
        };
      }
    }
  }

  const rateVal = matchingBand.ratesCentsPerMile[purpose];
  return {
    bandId: matchingBand.id,
    label: matchingBand.label,
    rateCentsPerMile: rateVal,
    rateCents100: rateCentsToHundredths(rateVal),
    tableVersion: table.version,
    provisional: false,
  };
}

/**
 * Validate a rate table for overlapping bands or invalid ranges.
 */
export function validateRateTable(table: RateTable): string[] {
  const issues: string[] = [];
  const sorted = [...table.periods].sort((a, b) => compareLocalDates(a.from, b.from));
  for (let i = 0; i < sorted.length; i++) {
    const cur = sorted[i];
    if (!isValidLocalDate(cur.from) || !isValidLocalDate(cur.to)) {
      issues.push(`Invalid date in band ${cur.id}`);
    } else if (compareLocalDates(cur.from, cur.to) > 0) {
      issues.push(`Band ${cur.id} has start date after end date`);
    }
    if (i > 0) {
      const prev = sorted[i - 1];
      if (compareLocalDates(cur.from, prev.to) <= 0) {
        issues.push(`Overlap between ${prev.id} (${prev.to}) and ${cur.id} (${cur.from})`);
      }
    }
  }
  return issues;
}
