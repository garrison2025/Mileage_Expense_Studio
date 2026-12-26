import { calculateTrip } from './calculator';
import { auditOdometerByVehicle, type TripRecord } from './ledger';
import { isValidLocalDate, type Cents, type Miles100 } from './money';
import { lookupIrsRate } from './rates';

export type TaxQuarter = 'ALL' | 'Q1' | 'Q2' | 'Q3' | 'Q4';

export function getQuarterForDate(dateStr: string): Exclude<TaxQuarter, 'ALL'> | null {
  if (!isValidLocalDate(dateStr)) return null;
  const month = Number(dateStr.slice(5, 7));
  if (month <= 3) return 'Q1';
  if (month <= 6) return 'Q2';
  if (month <= 9) return 'Q3';
  return 'Q4';
}

export function addLocalDays(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return `${String(dt.getUTCFullYear()).padStart(4, '0')}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

export function shiftDateToMonth(dateStr: string, targetYearMonth: string): { date: string; clamped: boolean; maxDay: number; originalDay: number } {
  const originalDay = Number(dateStr.slice(8, 10)) || 1;
  const [ty, tm] = targetYearMonth.split('-').map(Number);
  const maxDay = new Date(Date.UTC(ty, tm, 0)).getUTCDate();
  const finalDay = Math.min(originalDay, maxDay);
  const date = `${String(ty).padStart(4, '0')}-${String(tm).padStart(2, '0')}-${String(finalDay).padStart(2, '0')}`;
  return { date, clamped: originalDay > maxDay, maxDay, originalDay };
}

export interface ShiftedTripPreviewItem {
  originalTripId: string;
  route: string;
  vehicleId: string;
  originalDate: string;
  newDate: string;
  dateClampedNote?: string;
  oldRateLabel: string;
  newRateLabel: string;
  oldIrsCents: Cents | null;
  newIrsCents: Cents | null;
  diffCents: Cents | null;
  ratePeriodChanged: boolean;
  draftTrip: TripRecord;
}

export interface BatchShiftPreview {
  items: ShiftedTripPreviewItem[];
  ratePeriodChangeCount: number;
  clampedDateCount: number;
  netIrsDiffCents: Cents;
}

/**
 * Preview batch-shifting trips by +7 days (1 week), +/- N days, or to a target YYYY-MM month.
 * Always produces unconfirmed draft trips with odometer readings and claim links cleared,
 * and surfaces every cross-rate-period delta before the user confirms (V4 §3B).
 */
export function previewBatchDateShift(
  trips: TripRecord[],
  options: { mode: 'days'; deltaDays: number } | { mode: 'month'; targetYearMonth: string }
): BatchShiftPreview {
  const items: ShiftedTripPreviewItem[] = [];
  let ratePeriodChangeCount = 0;
  let clampedDateCount = 0;
  let netIrsDiffCents = 0;

  trips.forEach((t, idx) => {
    if (!isValidLocalDate(t.incurredDate)) return;

    let newDate = t.incurredDate;
    let dateClampedNote: string | undefined;
    if (options.mode === 'days') {
      newDate = addLocalDays(t.incurredDate, options.deltaDays);
    } else {
      const shifted = shiftDateToMonth(t.incurredDate, options.targetYearMonth);
      newDate = shifted.date;
      if (shifted.clamped) {
        clampedDateCount++;
        dateClampedNote = `Day ${shifted.originalDay} adjusted to ${shifted.date} (${options.targetYearMonth} has ${shifted.maxDay} days)`;
      }
    }

    const effectiveMiles100 =
      t.inputMode === 'odometer'
        ? Math.max(0, (t.odometerEnd100 ?? 0) - (t.odometerStart100 ?? 0))
        : t.roundTrip
          ? t.miles100 * 2
          : t.miles100;

    const oldCalc = calculateTrip({
      incurredDate: t.incurredDate,
      purpose: t.purpose,
      inputMode: 'total',
      miles: effectiveMiles100 / 100,
    });
    const newCalc = calculateTrip({
      incurredDate: newDate,
      purpose: t.purpose,
      inputMode: 'total',
      miles: effectiveMiles100 / 100,
    });

    const oldBand = lookupIrsRate(t.incurredDate, t.purpose);
    const newBand = lookupIrsRate(newDate, t.purpose);
    const ratePeriodChanged = (oldBand?.bandId ?? 'uncovered') !== (newBand?.bandId ?? 'uncovered');
    if (ratePeriodChanged) ratePeriodChangeCount++;

    const diffCents =
      oldCalc.irs.cents !== null && newCalc.irs.cents !== null
        ? newCalc.irs.cents - oldCalc.irs.cents
        : null;
    if (diffCents !== null) netIrsDiffCents += diffCents;

    const draftTrip: TripRecord = {
      tripId: `shift-${Date.now()}-${idx}`,
      vehicleId: t.vehicleId,
      incurredDate: newDate,
      route: t.route.endsWith('(draft)') ? t.route : `${t.route} (draft)`,
      client: t.client,
      project: t.project,
      purpose: t.purpose,
      inputMode: 'total',
      miles100: effectiveMiles100,
      roundTrip: false,
      odometerStart100: null,
      odometerEnd100: null,
      parkingTollsCents: 0,
      linkedClaimId: null,
      frozenRateCents100: null,
      frozenRateLabel: null,
      sourceBatchId: null,
      revision: 1,
    };

    items.push({
      originalTripId: t.tripId,
      route: t.route,
      vehicleId: t.vehicleId,
      originalDate: t.incurredDate,
      newDate,
      dateClampedNote,
      oldRateLabel: oldBand ? `${oldBand.label} (${oldBand.rateCentsPerMile}c)` : 'Uncovered',
      newRateLabel: newBand ? `${newBand.label} (${newBand.rateCentsPerMile}c)` : 'Uncovered',
      oldIrsCents: oldCalc.irs.cents,
      newIrsCents: newCalc.irs.cents,
      diffCents,
      ratePeriodChanged,
      draftTrip,
    });
  });

  return { items, ratePeriodChangeCount, clampedDateCount, netIrsDiffCents };
}

export function filterTripsByCriteria(
  trips: TripRecord[],
  criteria: { year?: string; quarter?: TaxQuarter; client?: string; project?: string; vehicleId?: string }
): TripRecord[] {
  return trips.filter((t) => {
    if (criteria.year && criteria.year !== 'ALL' && !t.incurredDate.startsWith(criteria.year)) return false;
    if (criteria.quarter && criteria.quarter !== 'ALL' && getQuarterForDate(t.incurredDate) !== criteria.quarter) return false;
    if (criteria.client && criteria.client !== 'ALL' && (t.client ?? '') !== criteria.client) return false;
    if (criteria.project && criteria.project !== 'ALL' && (t.project ?? '') !== criteria.project) return false;
    if (criteria.vehicleId && criteria.vehicleId !== 'ALL' && t.vehicleId !== criteria.vehicleId) return false;
    return true;
  });
}

export interface AnnualVehicleReportRow {
  vehicleId: string;
  tripCount: number;
  businessMiles100: Miles100;
  medicalMiles100: Miles100;
  charityMiles100: Miles100;
  commuteMiles100: Miles100;
  personalMiles100: Miles100;
  recordedSubtotal100: Miles100;
  businessSharePct: number;
  odometerMin100: Miles100 | null;
  odometerMax100: Miles100 | null;
  odometerSpan100: Miles100 | null;
  unclassifiedGapMiles100: Miles100;
  gapCount: number;
  rollbackCount: number;
  irsEstimateCents: Cents;
}

/**
 * Build annual per-vehicle mileage report including business %, odometer span, and unclassified gaps.
 */
export function buildAnnualVehicleReport(trips: TripRecord[], yearFilter?: string): AnnualVehicleReportRow[] {
  const scoped = yearFilter && yearFilter !== 'ALL'
    ? trips.filter((t) => t.incurredDate.startsWith(yearFilter))
    : trips;
  const odoIssues = auditOdometerByVehicle(scoped);
  const byVeh = new Map<string, TripRecord[]>();
  for (const t of scoped) {
    const arr = byVeh.get(t.vehicleId) ?? [];
    arr.push(t);
    byVeh.set(t.vehicleId, arr);
  }

  const rows: AnnualVehicleReportRow[] = [];
  for (const [vehicleId, list] of byVeh.entries()) {
    let businessMiles100 = 0;
    let medicalMiles100 = 0;
    let charityMiles100 = 0;
    let commuteMiles100 = 0;
    let personalMiles100 = 0;
    let irsEstimateCents = 0;
    let odoMin: number | null = null;
    let odoMax: number | null = null;

    for (const t of list) {
      const calc = calculateTrip({
        incurredDate: t.incurredDate,
        purpose: t.purpose,
        inputMode: t.inputMode,
        miles: t.inputMode === 'odometer' ? undefined : t.miles100 / 100,
        roundTrip: t.roundTrip,
        odometerStart: t.odometerStart100 !== null && t.odometerStart100 !== undefined ? t.odometerStart100 / 100 : undefined,
        odometerEnd: t.odometerEnd100 !== null && t.odometerEnd100 !== undefined ? t.odometerEnd100 / 100 : undefined,
        frozenRateCents100: t.frozenRateCents100,
        frozenRateLabel: t.frozenRateLabel,
      });
      if (calc.errors.length > 0) continue;

      if (t.purpose === 'business') businessMiles100 += calc.effectiveMiles100;
      else if (t.purpose === 'medical') medicalMiles100 += calc.effectiveMiles100;
      else if (t.purpose === 'charity') charityMiles100 += calc.effectiveMiles100;
      else if (t.purpose === 'commute') commuteMiles100 += calc.effectiveMiles100;
      else personalMiles100 += calc.effectiveMiles100;

      if (calc.irs.cents !== null) irsEstimateCents += calc.irs.cents;

      if (t.inputMode === 'odometer' && t.odometerStart100 !== null && t.odometerStart100 !== undefined && t.odometerEnd100 !== null && t.odometerEnd100 !== undefined) {
        odoMin = odoMin === null ? t.odometerStart100 : Math.min(odoMin, t.odometerStart100);
        odoMax = odoMax === null ? t.odometerEnd100 : Math.max(odoMax, t.odometerEnd100);
      }
    }

    const recordedSubtotal100 = businessMiles100 + medicalMiles100 + charityMiles100 + commuteMiles100 + personalMiles100;
    const odometerSpan100 = odoMin !== null && odoMax !== null ? Math.max(0, odoMax - odoMin) : null;
    const unclassifiedGapMiles100 = odometerSpan100 !== null ? Math.max(0, odometerSpan100 - recordedSubtotal100) : 0;
    const denominator = odometerSpan100 !== null && odometerSpan100 > recordedSubtotal100 ? odometerSpan100 : recordedSubtotal100;
    const businessSharePct = denominator > 0 ? Math.round((businessMiles100 / denominator) * 1000) / 10 : 0;

    const vehIssues = odoIssues.filter((i) => i.vehicleId === vehicleId);
    rows.push({
      vehicleId,
      tripCount: list.length,
      businessMiles100,
      medicalMiles100,
      charityMiles100,
      commuteMiles100,
      personalMiles100,
      recordedSubtotal100,
      businessSharePct,
      odometerMin100: odoMin,
      odometerMax100: odoMax,
      odometerSpan100,
      unclassifiedGapMiles100,
      gapCount: vehIssues.filter((i) => i.type === 'gap').length,
      rollbackCount: vehIssues.filter((i) => i.type === 'rollback').length,
      irsEstimateCents,
    });
  }
  return rows.sort((a, b) => a.vehicleId.localeCompare(b.vehicleId));
}
