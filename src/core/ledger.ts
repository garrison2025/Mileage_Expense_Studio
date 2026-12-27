import { dollarsToCents, isValidLocalDate, milesToHundredths, type Cents, type Miles100 } from './money';
import type { TripPurpose } from './rates';

export interface TripRecord {
  tripId: string;
  vehicleId: string;
  incurredDate: string;
  route: string;
  client?: string;
  project?: string;
  purpose: TripPurpose;
  inputMode: 'oneway' | 'total' | 'odometer';
  miles100: Miles100;
  roundTrip?: boolean;
  odometerStart100?: Miles100 | null;
  odometerEnd100?: Miles100 | null;
  parkingTollsCents: Cents;
  sourceBatchId?: string | null;
  linkedClaimId?: string | null;
  pricing?: {
    companyRate: number | null;
    mpg: number | null;
    gasPrice: number | null;
    employerUsesIrsRate: boolean;
    paidDate: string | null;
  };
  frozenRateCents100?: number | null;
  frozenRateLabel?: string | null;
  revision: number;
}

export interface ExpenseTransferRecord {
  expenseId: string;
  sourceId: string;
  expenseType: 'parking' | 'tolls' | 'fuel' | 'meals' | 'office' | 'travel' | 'supplies' | 'software' | 'contract_labor' | 'other';
  vehicleId: string;
  period: string; // e.g. YYYY-MM
  actualCents: Cents;
  date: string;
  note?: string;
}

export interface OdometerIssue {
  rowIndex: number; // 0-based index in supplied array
  tripId: string;
  vehicleId: string;
  type: 'rollback' | 'gap';
  message: string;
}

/**
 * Audit odometer continuity per vehicle strictly independently (M12).
 * Vehicle A readings never interfere with Vehicle B readings.
 */
export function auditOdometerByVehicle(trips: TripRecord[]): OdometerIssue[] {
  const issues: OdometerIssue[] = [];
  const lastEndByVehicle = new Map<string, number>();

  for (let i = 0; i < trips.length; i++) {
    const t = trips[i];
    if (t.inputMode !== 'odometer') continue;
    const start = t.odometerStart100;
    const end = t.odometerEnd100;
    if (start === null || start === undefined || end === null || end === undefined) continue;

    if (end < start) {
      issues.push({
        rowIndex: i,
        tripId: t.tripId,
        vehicleId: t.vehicleId,
        type: 'rollback',
        message: `Row ${i + 1} (${t.vehicleId}): end odometer (${end / 100}) is less than start odometer (${start / 100}).`,
      });
      // Do not advance lastEnd on an invalid rollback reading
      continue;
    }

    const prevEnd = lastEndByVehicle.get(t.vehicleId);
    if (prevEnd !== undefined && start !== prevEnd) {
      issues.push({
        rowIndex: i,
        tripId: t.tripId,
        vehicleId: t.vehicleId,
        type: 'gap',
        message: `Row ${i + 1} (${t.vehicleId}): odometer gap from ${prevEnd / 100} to ${start / 100} (possible personal miles).`,
      });
    }
    lastEndByVehicle.set(t.vehicleId, end);
  }

  return issues;
}

export interface ImportRowPreview {
  rowNumber: number; // 1-based original row number
  status: 'valid' | 'duplicate' | 'error';
  reason?: string;
  trip?: TripRecord;
}

export interface ImportPreviewResult {
  rows: ImportRowPreview[];
  validCount: number;
  duplicateCount: number;
  errorCount: number;
}

function tripDedupeKey(vehicleId: string, date: string, route: string, miles100: number): string {
  return `${vehicleId}|${date}|${route.trim().toLowerCase()}|${miles100}`;
}

export interface RawImportRow {
  snapshot?: Pick<TripRecord, 'pricing' | 'frozenRateCents100' | 'frozenRateLabel'>;
  date: string;
  vehicleId: string;
  route: string;
  client?: string;
  project?: string;
  purpose: string;
  miles?: string | number;
  odometerStart?: string | number;
  odometerEnd?: string | number;
  parking?: string | number;
}

/**
 * Preview CSV/TSV rows against existing trips before atomic batch commit (M07).
 * Detects exact duplicates, negative distances, invalid dates, and odometer rollbacks.
 */
export function previewImportBatch(
  rawRows: RawImportRow[],
  existingTrips: TripRecord[],
  batchId: string
): ImportPreviewResult {
  const seen = new Set(
    existingTrips.map((t) => tripDedupeKey(t.vehicleId, t.incurredDate, t.route, t.inputMode === 'oneway' && t.roundTrip ? t.miles100 * 2 : t.miles100))
  );
  const rows: ImportRowPreview[] = [];
  let validCount = 0;
  let duplicateCount = 0;
  let errorCount = 0;

  rawRows.forEach((raw, idx) => {
    const rowNumber = idx + 1;
    if (!isValidLocalDate(raw.date)) {
      errorCount++;
      rows.push({ rowNumber, status: 'error', reason: `Invalid date "${raw.date}". Use YYYY-MM-DD.` });
      return;
    }

    const purpose = raw.purpose.trim().toLowerCase() as TripPurpose;
    if (!['business', 'medical', 'charity', 'commute', 'personal'].includes(purpose)) {
      errorCount++;
      rows.push({ rowNumber, status: 'error', reason: `Invalid purpose "${raw.purpose}".` });
      return;
    }

    const snap = raw.snapshot;
    const prices = snap?.pricing;
    if ([raw.miles, raw.parking, raw.odometerStart, raw.odometerEnd].some(v =>
      v != null && v !== '' && (!/^\d+(?:\.\d+)?$/.test(String(v)) || Number(v) > 1e9))
      || (prices && [prices.companyRate, prices.mpg, prices.gasPrice].some(v => v !== null && (!Number.isFinite(v) || v < 0 || v > 1e9)))
      || (prices?.paidDate && !isValidLocalDate(prices.paidDate))
      || (snap?.frozenRateCents100 != null && (!Number.isSafeInteger(snap.frozenRateCents100) || snap.frozenRateCents100 < 0))) {
      errorCount++;
      rows.push({ rowNumber, status: 'error', reason: 'Invalid distance, expense, or rate data.' });
      return;
    }
    let inputMode: TripRecord['inputMode'] = 'total';
    let miles100 = 0;
    let odoStart100: number | null = null;
    let odoEnd100: number | null = null;

    if (raw.odometerStart !== undefined && raw.odometerStart !== '' && raw.odometerEnd !== undefined && raw.odometerEnd !== '') {
      inputMode = 'odometer';
      odoStart100 = milesToHundredths(raw.odometerStart);
      odoEnd100 = milesToHundredths(raw.odometerEnd);
      if (odoEnd100 < odoStart100) {
        errorCount++;
        rows.push({
          rowNumber,
          status: 'error',
          reason: `Odometer rollback (${odoStart100 / 100} to ${odoEnd100 / 100}).`,
        });
        return;
      }
      miles100 = odoEnd100 - odoStart100;
    } else if (raw.miles !== undefined && raw.miles !== '') {
      miles100 = milesToHundredths(raw.miles);
      if (miles100 < 0) {
        errorCount++;
        rows.push({ rowNumber, status: 'error', reason: 'Distance cannot be negative.' });
        return;
      }
    } else {
      errorCount++;
      rows.push({ rowNumber, status: 'error', reason: 'Missing miles or odometer readings.' });
      return;
    }

    const key = tripDedupeKey(raw.vehicleId, raw.date, raw.route, miles100);
    if (seen.has(key)) {
      duplicateCount++;
      rows.push({ rowNumber, status: 'duplicate', reason: 'Duplicate trip row.' });
      return;
    }
    seen.add(key);

    const parkingTollsCents =
      raw.parking !== undefined && raw.parking !== '' ? Math.max(0, dollarsToCents(raw.parking)) : 0;

    validCount++;
    rows.push({
      rowNumber,
      status: 'valid',
      trip: {
        ...raw.snapshot,
        tripId: `${batchId}-r${rowNumber}`,
        vehicleId: raw.vehicleId,
        incurredDate: raw.date,
        route: raw.route,
        client: raw.client?.trim() || undefined,
        project: raw.project?.trim() || undefined,
        purpose,
        inputMode,
        miles100,
        odometerStart100: odoStart100,
        odometerEnd100: odoEnd100,
        parkingTollsCents,
        sourceBatchId: batchId,
        linkedClaimId: null,
        revision: 1,
      },
    });
  });

  return { rows, validCount, duplicateCount, errorCount };
}

/**
 * Commit valid rows from an import preview, skipping duplicate/error rows (M07).
 */
export function commitImportBatch(existingTrips: TripRecord[], preview: ImportPreviewResult): TripRecord[] {
  const newTrips = preview.rows.filter((r) => r.status === 'valid' && r.trip).map((r) => r.trip!);
  return [...existingTrips, ...newTrips];
}

export interface UndoBatchResult {
  ok: boolean;
  trips: TripRecord[];
  removedCount: number;
  blockedConflicts: Array<{ tripId: string; linkedClaimId: string }>;
}

/**
 * Undo a committed import batch atomically (M07, M22).
 * Blocks deletion and lists conflicts if any trip in the batch is linked to a submitted claim.
 */
export function undoImportBatch(trips: TripRecord[], batchId: string): UndoBatchResult {
  const batchTrips = trips.filter((t) => t.sourceBatchId === batchId);
  const blockedConflicts = batchTrips
    .filter((t) => Boolean(t.linkedClaimId))
    .map((t) => ({ tripId: t.tripId, linkedClaimId: t.linkedClaimId! }));

  if (blockedConflicts.length > 0) {
    return {
      ok: false,
      trips,
      removedCount: 0,
      blockedConflicts,
    };
  }

  const remaining = trips.filter((t) => t.sourceBatchId !== batchId);
  return {
    ok: true,
    trips: remaining,
    removedCount: trips.length - remaining.length,
    blockedConflicts: [],
  };
}

/**
 * Deduplicate expense transfers by (sourceId, expenseType, vehicleId, period) (M08).
 */
export function transferExpenseOnce(
  existing: ExpenseTransferRecord[],
  incoming: ExpenseTransferRecord
): { ok: boolean; list: ExpenseTransferRecord[]; duplicateOf?: ExpenseTransferRecord } {
  const dup = existing.find(
    (e) =>
      e.sourceId === incoming.sourceId &&
      e.expenseType === incoming.expenseType &&
      e.vehicleId === incoming.vehicleId &&
      e.period === incoming.period
  );
  if (dup) {
    return { ok: false, list: existing, duplicateOf: dup };
  }
  return { ok: true, list: [...existing, incoming] };
}

/**
 * Book cashflow net difference (M11): income minus actual expenses.
 * Standard mileage estimate is kept strictly separate and NEVER labeled as taxable profit.
 */
export function calculateBookCashflow(input: {
  incomeCents: Cents;
  actualExpensesCents: Cents;
  mileageEstimateCents: Cents;
}) {
  return {
    incomeCents: input.incomeCents,
    actualExpensesCents: input.actualExpensesCents,
    bookNetCents: input.incomeCents - input.actualExpensesCents,
    mileageEstimateSeparateCents: input.mileageEstimateCents,
    label: 'Book cashflow difference (not taxable profit)',
  };
}

/**
 * Prevent CSV/XLSX formula injection on user-supplied text fields.
 * Leading whitespace/control characters followed by =, +, -, or @ are prefixed with a single quote.
 * Valid negative numbers (e.g. "-12.50") are preserved when passed as numeric fields, not text.
 */
export function sanitizeSpreadsheetText(value: string): string {
  const trimmedStart = value.replace(/^[\s\u0000-\u001F]+/, '');
  if (trimmedStart.length > 0 && ['=', '+', '-', '@'].includes(trimmedStart[0])) {
    return `'${value}`;
  }
  return value;
}
