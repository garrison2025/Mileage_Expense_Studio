import ExcelJS from 'exceljs';
import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import {
  buildAnnualVehicleReport,
  filterTripsByCriteria,
  previewBatchDateShift,
  shiftDateToMonth,
} from '../src/core/advanced-ledger';
import { estimateBookkeepingPrice } from '../src/core/bookkeeping-estimator';
import { buildPettyCashPdf } from '../src/core/exporters/pdf';
import { buildPettyCashWorkbook } from '../src/core/exporters/xlsx';
import type { TripRecord } from '../src/core/ledger';
import {
  calculatePettyCashLedger,
  exportPettyCashCsv,
  INITIAL_PETTY_CASH_FUND_CENTS,
  SAMPLE_PETTY_CASH_ENTRIES,
} from '../src/core/petty-cash';

const FIXTURE_TRIPS: TripRecord[] = [
  {
    tripId: 'a1',
    vehicleId: 'Camry Hybrid',
    incurredDate: '2026-06-30',
    route: 'June client visit',
    client: 'Client A',
    project: 'Audit',
    purpose: 'business',
    inputMode: 'odometer',
    miles100: 10000,
    odometerStart100: 10000,
    odometerEnd100: 20000,
    parkingTollsCents: 600,
    linkedClaimId: 'cl-old',
    revision: 1,
  },
  {
    tripId: 'a2',
    vehicleId: 'Camry Hybrid',
    incurredDate: '2026-07-15',
    route: 'July follow-up with gap',
    client: 'Client B',
    project: 'Rollout',
    purpose: 'business',
    inputMode: 'odometer',
    miles100: 5000,
    odometerStart100: 22500, // 25-mile gap from 200.00 to 225.00
    odometerEnd100: 27500,
    parkingTollsCents: 0,
    revision: 1,
  },
  {
    tripId: 'a3',
    vehicleId: 'Camry Hybrid',
    incurredDate: '2026-03-31',
    route: 'Month-end trip',
    client: 'Client A',
    project: 'Audit',
    purpose: 'business',
    inputMode: 'total',
    miles100: 5000,
    parkingTollsCents: 0,
    revision: 1,
  },
];

describe('Advanced P1/P2 features — batch shift, quarterly/client filter, annual report, petty cash & bookkeeping estimator', () => {
  it('previewBatchDateShift (+1 week) detects 2026 H1->H2 cross-rate-period delta and clears odometer/claim links', () => {
    const res = previewBatchDateShift([FIXTURE_TRIPS[0]], { mode: 'days', deltaDays: 7 });
    expect(res.items).toHaveLength(1);
    const item = res.items[0];
    expect(item.originalDate).toBe('2026-06-30');
    expect(item.newDate).toBe('2026-07-07');
    expect(item.ratePeriodChanged).toBe(true);
    expect(item.oldIrsCents).toBe(7250);
    expect(item.newIrsCents).toBe(7600);
    expect(item.diffCents).toBe(350);
    expect(item.draftTrip.odometerStart100).toBeNull();
    expect(item.draftTrip.linkedClaimId).toBeNull();
  });

  it('previewBatchDateShift (target month) clamps March 31 to February 28 with warning note', () => {
    const res = previewBatchDateShift([FIXTURE_TRIPS[2]], { mode: 'month', targetYearMonth: '2026-02' });
    expect(res.clampedDateCount).toBe(1);
    expect(res.items[0].newDate).toBe('2026-02-28');
    expect(res.items[0].dateClampedNote).toContain('28 days');
  });

  it('shiftDateToMonth uses UTC month-end clamping across leap years, non-leap years, and 30-day months', () => {
    expect(shiftDateToMonth('2026-01-31', '2028-02')).toEqual({
      date: '2028-02-29',
      clamped: true,
      maxDay: 29,
      originalDay: 31,
    });
    expect(shiftDateToMonth('2026-01-31', '2026-02')).toEqual({
      date: '2026-02-28',
      clamped: true,
      maxDay: 28,
      originalDay: 31,
    });
    expect(shiftDateToMonth('2026-01-31', '2026-04')).toEqual({
      date: '2026-04-30',
      clamped: true,
      maxDay: 30,
      originalDay: 31,
    });
  });

  it('filterTripsByCriteria filters cleanly by quarter, client, and project', () => {
    expect(filterTripsByCriteria(FIXTURE_TRIPS, { quarter: 'Q2' }).map((t) => t.tripId)).toEqual(['a1']);
    expect(filterTripsByCriteria(FIXTURE_TRIPS, { quarter: 'Q3', client: 'Client B' }).map((t) => t.tripId)).toEqual(['a2']);
    expect(filterTripsByCriteria(FIXTURE_TRIPS, { client: 'Client A', project: 'Audit' }).map((t) => t.tripId)).toEqual(['a1', 'a3']);
  });

  it('buildAnnualVehicleReport calculates business %, odometer span, and unclassified gap miles', () => {
    const report = buildAnnualVehicleReport(FIXTURE_TRIPS.slice(0, 2), '2026');
    expect(report).toHaveLength(1);
    const r = report[0];
    expect(r.businessMiles100).toBe(15000); // 100 + 50 mi
    expect(r.odometerSpan100).toBe(17500); // 275 - 100 mi
    expect(r.unclassifiedGapMiles100).toBe(2500); // 25 mi unclassified gap
    expect(r.businessSharePct).toBeCloseTo(85.7, 1);
    expect(r.irsEstimateCents).toBe(7250 + 3800); // $72.50 + $38.00
  });

  it('Petty cash ledger computes exact running balances, replenishment, and exports CSV/XLSX/PDF cleanly', async () => {
    const summary = calculatePettyCashLedger(INITIAL_PETTY_CASH_FUND_CENTS, SAMPLE_PETTY_CASH_ENTRIES);
    expect(summary.totalDisbursedCents).toBe(5930);
    expect(summary.endingBalanceCents).toBe(19070);
    expect(summary.replenishmentNeededCents).toBe(5930);
    expect(summary.missingReceiptCount).toBe(1);

    const csv = exportPettyCashCsv(summary);
    expect(csv).toContain('PC-101');
    expect(csv).toContain('190.70');

    const wbBuf = await buildPettyCashWorkbook(INITIAL_PETTY_CASH_FUND_CENTS, SAMPLE_PETTY_CASH_ENTRIES);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(wbBuf);
    const ws = wb.getWorksheet('Petty Cash Log')!;
    expect((ws.getCell('I3').value as { formula?: string }).formula).toContain('I2');

    const pdfBytes = await buildPettyCashPdf({ title: 'Petty Cash Log', summary });
    const pdf = await PDFDocument.load(pdfBytes);
    expect(pdf.getPageCount()).toBe(1);
  });

  it('estimateBookkeepingPrice scales logically across tiers, payroll, accrual, and catch-up months', () => {
    const diy = estimateBookkeepingPrice({
      monthlyTransactions: 80,
      bankAndCardAccounts: 2,
      serviceTier: 'diy_software',
      includePayroll: false,
      payrollEmployees: 0,
      accrualAccounting: false,
      catchUpMonths: 0,
    });
    const firm = estimateBookkeepingPrice({
      monthlyTransactions: 250,
      bankAndCardAccounts: 5,
      serviceTier: 'full_service_firm',
      includePayroll: true,
      payrollEmployees: 6,
      accrualAccounting: true,
      catchUpMonths: 4,
    });
    expect(diy.monthlyLowCents).toBeLessThan(diy.monthlyMidCents);
    expect(diy.monthlyMidCents).toBeLessThan(diy.monthlyHighCents);
    expect(firm.monthlyMidCents).toBeGreaterThan(diy.monthlyMidCents * 5);
    expect(firm.catchUpOneTimeMidCents).toBeGreaterThan(0);
  });
});
