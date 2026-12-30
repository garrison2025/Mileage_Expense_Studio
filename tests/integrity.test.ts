import { describe, expect, it } from 'vitest';
import { buildBackupJson, DEFAULT_ROUTES, DEFAULT_VEHICLES, type WorkspaceState } from '../src/core/browser-workspace';
import { calculateTrip, summarizeTripCalculations } from '../src/core/calculator';
import { recordReimbursementEvent, type ReimbursementEvent } from '../src/core/claims';
import { allocatePercentages } from '../src/core/money';
import { getNextPettyCashVoucherNo, SAMPLE_PETTY_CASH_ENTRIES } from '../src/core/petty-cash';
import { validateBackup } from '../src/core/storage';

describe('Data integrity & 2026/2027/2028 transition rules', () => {
  it('employerUsesIrsRate applies 2026 mid-year incurred-vs-paid rule and pauses on uncovered 2028 dates', () => {
    const junePaidJuly = calculateTrip({
      incurredDate: '2026-06-30',
      purpose: 'business',
      inputMode: 'total',
      miles: 100,
      employerUsesIrsRate: true,
      isEmployeeReimbursement: true,
      paidDate: '2026-07-05',
      parkingTollsCents: 600,
    });
    expect(junePaidJuly.employer.status).toBe('ok');
    expect(junePaidJuly.employer.mileageCents).toBe(7250);
    expect(junePaidJuly.employer.totalCents).toBe(7850);
    expect(junePaidJuly.employer.provisional).toBe(false);

    const julyNoPaidDate = calculateTrip({
      incurredDate: '2026-07-15',
      purpose: 'business',
      inputMode: 'total',
      miles: 100,
      employerUsesIrsRate: true,
      isEmployeeReimbursement: true,
      paidDate: null,
    });
    expect(julyNoPaidDate.employer.mileageCents).toBe(7600);
    expect(julyNoPaidDate.employer.provisional).toBe(true);

    const future2028 = calculateTrip({
      incurredDate: '2028-01-02',
      purpose: 'business',
      inputMode: 'total',
      miles: 100,
      employerUsesIrsRate: true,
      isEmployeeReimbursement: true,
      paidDate: '2028-01-10',
    });
    expect(future2028.employer.status).toBe('unavailable');
    expect(future2028.irs.status).toBe('uncovered');
  });

  it('buildBackupJson captures full workspace (bookEntries, vehicles, routes, settings) and keeps stable claimId event refs valid', () => {
    const stableClaimId = 'cl-1735100000-abcd';
    const state: WorkspaceState = {
      trips: [
        {
          tripId: 't-1',
          vehicleId: 'Camry Hybrid',
          incurredDate: '2026-07-01',
          route: 'Office to Client',
          purpose: 'business',
          inputMode: 'total',
          miles100: 10000,
          parkingTollsCents: 600,
          linkedClaimId: stableClaimId,
          revision: 2,
        },
      ],
      expenses: [],
      claims: [
        {
          claimId: stableClaimId,
          sourceId: 'workspace-trips',
          status: 'submitted',
          claimedCents: 5600,
          approvedCents: 5600,
          revision: 2,
          createdAt: '2026-07-02',
        },
      ],
      reimbursements: [
        {
          eventId: 'pay-1',
          claimId: stableClaimId,
          type: 'payment',
          amountCents: 2000,
          date: '2026-07-03',
          idempotencyKey: 'idem-1',
        },
      ],
      vehicles: DEFAULT_VEHICLES,
      routes: DEFAULT_ROUTES,
      bookEntries: [
        { date: '2026-07-01', type: 'income', category: 'Other', description: 'Retainer', amountCents: 90000 },
        { date: '2026-07-03', type: 'expense', category: 'Parking', description: 'Garage', amountCents: 600 },
      ],
      autoSave: true,
      companyRate: 0.55,
      mpg: 32,
      gasPrice: 3.45,
    };

    const backup = buildBackupJson(state);
    const check = validateBackup(backup);
    expect(check.valid).toBe(true);
    expect(check.brokenRefs).toHaveLength(0);
    expect(backup.vehicles).toHaveLength(2);
    expect(backup.routes).toHaveLength(2);
    expect(backup.bookEntries).toHaveLength(2);
    expect(backup.settings?.companyRate).toBe(0.55);
  });

  it('summarizeTripCalculations keeps frozen rate snapshots separated by rate period (no false rounding diff across H1 and H2)', () => {
    const h1Frozen = calculateTrip({
      incurredDate: '2026-06-30',
      purpose: 'business',
      inputMode: 'total',
      miles: 100,
      frozenRateCents100: 7250,
      frozenRateLabel: 'Jan to Jun 2026',
    });
    const h2Frozen = calculateTrip({
      incurredDate: '2026-07-01',
      purpose: 'business',
      inputMode: 'total',
      miles: 100,
      frozenRateCents100: 7600,
      frozenRateLabel: 'Jul to Dec 2026',
    });

    const summary = summarizeTripCalculations([
      { purpose: 'business', result: h1Frozen },
      { purpose: 'business', result: h2Frozen },
    ]);
    expect(summary.irsBusinessCents).toBe(14850);
    expect(summary.roundingDifferences).toHaveLength(0);

    // Genuine per-trip rounding difference within the SAME frozen rate band still discloses cleanly
    const t1 = calculateTrip({
      incurredDate: '2026-06-15',
      purpose: 'business',
      inputMode: 'total',
      miles: 1,
      frozenRateCents100: 7250,
      frozenRateLabel: 'Jan to Jun 2026',
    });
    const t2 = calculateTrip({
      incurredDate: '2026-06-16',
      purpose: 'business',
      inputMode: 'total',
      miles: 1,
      frozenRateCents100: 7250,
      frozenRateLabel: 'Jan to Jun 2026',
    });
    const sameBandSummary = summarizeTripCalculations([
      { purpose: 'business', result: t1 },
      { purpose: 'business', result: t2 },
    ]);
    expect(sameBandSummary.irsBusinessCents).toBe(146);
    expect(sameBandSummary.roundingDifferences).toHaveLength(1);
    expect(sameBandSummary.roundingDifferences[0].diffCents).toBe(1);
  });

  it('allocatePercentages sums strictly to 100% without 101% rounding drift', () => {
    // Previously 54 + 17 + 15 + 15 = 101 when rounded independently
    const pcts = allocatePercentages([16500, 5250, 4500, 4500]);
    expect(pcts.reduce((a, b) => a + b, 0)).toBe(100);
    expect(pcts).toEqual([54, 17, 15, 14]);
    expect(allocatePercentages([0, 0])).toEqual([0, 0]);
  });

  it('recordReimbursementEvent formats remaining refundable balance as USD currency (never raw cents)', () => {
    const existing: ReimbursementEvent[] = [
      { eventId: 'p1', claimId: 'cl-1', type: 'payment', amountCents: 15000, date: '2026-07-06', idempotencyKey: 'k1' },
    ];
    const res = recordReimbursementEvent(existing, {
      eventId: 'r1',
      claimId: 'cl-1',
      type: 'refund',
      amountCents: 20000,
      date: '2026-07-07',
      reversesEventId: 'p1',
      idempotencyKey: 'k2',
    });
    expect(res.ok).toBe(false);
    expect(res.error).toContain('$150.00 remaining');
    expect(res.error).not.toContain('15000 cents');
  });

  it('getNextPettyCashVoucherNo increments monotonically from max existing PC-NNN without colliding or decrementing', () => {
    expect(getNextPettyCashVoucherNo([])).toBe('PC-101');
    expect(getNextPettyCashVoucherNo(SAMPLE_PETTY_CASH_ENTRIES)).toBe('PC-104');
    // Even if only 2 real entries exist (PC-104, PC-105), next must be PC-106 (never PC-103)
    const sparse = [
      { ...SAMPLE_PETTY_CASH_ENTRIES[0], entryId: 'a', voucherNo: 'PC-104' },
      { ...SAMPLE_PETTY_CASH_ENTRIES[1], entryId: 'b', voucherNo: 'PC-105' },
    ];
    expect(getNextPettyCashVoucherNo(sparse)).toBe('PC-106');
  });

  it('supports 2020-2024 historical IRS rates (including 2022 mid-year split) without leaking 2026 transition logic', () => {
    const r2020 = calculateTrip({ incurredDate: '2020-05-10', purpose: 'business', inputMode: 'total', miles: 100 });
    expect(r2020.irs.status).toBe('ok');
    expect(r2020.irs.cents).toBe(5750);

    const r2021 = calculateTrip({ incurredDate: '2021-05-10', purpose: 'business', inputMode: 'total', miles: 100 });
    expect(r2021.irs.cents).toBe(5600);

    const r2022h1 = calculateTrip({ incurredDate: '2022-06-30', purpose: 'business', inputMode: 'total', miles: 100 });
    const r2022h2 = calculateTrip({ incurredDate: '2022-07-01', purpose: 'business', inputMode: 'total', miles: 100 });
    expect(r2022h1.irs.cents).toBe(5850);
    expect(r2022h2.irs.cents).toBe(6250);

    const r2023 = calculateTrip({ incurredDate: '2023-08-15', purpose: 'business', inputMode: 'total', miles: 100 });
    expect(r2023.irs.cents).toBe(6550);

    const r2024Paid2026 = calculateTrip({
      incurredDate: '2024-11-15',
      purpose: 'business',
      inputMode: 'total',
      miles: 100,
      employerUsesIrsRate: true,
      isEmployeeReimbursement: true,
      paidDate: '2026-07-15',
    });
    expect(r2024Paid2026.irs.cents).toBe(6700);
    expect(r2024Paid2026.employer.mileageCents).toBe(6700);
    expect(r2024Paid2026.employer.provisional).toBe(false);
  });

  it('applies official 2027 IRS rates (IR-2026-155 / Notice 2027-2) effective 2027-01-01 while keeping 2026-12-31 at 76c/mi', () => {
    const dec31 = calculateTrip({ incurredDate: '2026-12-31', purpose: 'business', inputMode: 'total', miles: 100 });
    expect(dec31.irs.status).toBe('ok');
    expect(dec31.irs.cents).toBe(7600);

    const jan1Biz = calculateTrip({ incurredDate: '2027-01-01', purpose: 'business', inputMode: 'total', miles: 100 });
    expect(jan1Biz.irs.status).toBe('ok');
    expect(jan1Biz.irs.cents).toBe(7650);

    const jan1Med = calculateTrip({ incurredDate: '2027-01-01', purpose: 'medical', inputMode: 'total', miles: 100 });
    expect(jan1Med.irs.status).toBe('ok');
    expect(jan1Med.irs.cents).toBe(2250);

    const jan1Char = calculateTrip({ incurredDate: '2027-01-01', purpose: 'charity', inputMode: 'total', miles: 100 });
    expect(jan1Char.irs.status).toBe('ok');
    expect(jan1Char.irs.cents).toBe(1400);
  });
});
