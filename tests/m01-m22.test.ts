import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { calculateTrip, summarizeTripCalculations } from '../src/core/calculator';
import {
  getRemainingSourceQuota,
  reconcileClaim,
  recordReimbursementEvent,
  voidUnpaidClaim,
  type ClaimRecord,
  type ReimbursementEvent,
} from '../src/core/claims';
import {
  auditOdometerByVehicle,
  calculateBookCashflow,
  commitImportBatch,
  previewImportBatch,
  transferExpenseOnce,
  undoImportBatch,
  type ExpenseTransferRecord,
  type RawImportRow,
  type TripRecord,
} from '../src/core/ledger';
import { DEFAULT_RATE_TABLE, lookupIrsRate, type RateTable } from '../src/core/rates';
import {
  openWorkspaceDb,
  PrivateMemoryStore,
  PRODUCT_ID,
  restoreBackupTransactional,
  SCHEMA_VERSION,
  submitClaimTransactional,
  validateBackup,
  type WorkspaceBackup,
} from '../src/core/storage';

describe('Mileage & Expense Studio V4 — Acceptance Cases M01–M22', () => {
  it('M01: 2026-06-30 and 2026-07-01, 100 business miles each = $72.50 + $76.00 = $148.50', () => {
    const jun30 = calculateTrip({ incurredDate: '2026-06-30', purpose: 'business', inputMode: 'total', miles: 100 });
    const jul01 = calculateTrip({ incurredDate: '2026-07-01', purpose: 'business', inputMode: 'total', miles: 100 });
    expect(jun30.irs.cents).toBe(7250);
    expect(jul01.irs.cents).toBe(7600);
    const sum = summarizeTripCalculations([
      { purpose: 'business', result: jun30 },
      { purpose: 'business', result: jul01 },
    ]);
    expect(sum.irsBusinessCents).toBe(14850);
  });

  it('M02: June expense paid in July referencing IRS employee rate stays $72.50', () => {
    const rate = lookupIrsRate('2026-06-25', 'business', {
      isEmployeeReimbursement: true,
      paidDate: '2026-07-10',
    });
    expect(rate?.rateCentsPerMile).toBe(72.5);
    expect(rate?.provisional).toBe(false);

    const calc = calculateTrip({
      incurredDate: '2026-06-25',
      paidDate: '2026-07-10',
      isEmployeeReimbursement: true,
      purpose: 'business',
      inputMode: 'total',
      miles: 100,
    });
    expect(calc.irs.cents).toBe(7250);

    // Also verify July expense unpaid is marked provisional
    const julUnpaid = lookupIrsRate('2026-07-10', 'business', { isEmployeeReimbursement: true });
    expect(julUnpaid?.rateCentsPerMile).toBe(76);
    expect(julUnpaid?.provisional).toBe(true);
  });

  it('M03: One-way 12.5 mi round-trip AND odometer 100-125 both yield 25 mi (never 50)', () => {
    const rt = calculateTrip({
      incurredDate: '2026-07-10',
      purpose: 'business',
      inputMode: 'oneway',
      miles: 12.5,
      roundTrip: true,
    });
    const odo = calculateTrip({
      incurredDate: '2026-07-10',
      purpose: 'business',
      inputMode: 'odometer',
      odometerStart: 100,
      odometerEnd: 125,
      roundTrip: true, // must be ignored in odometer mode
    });
    expect(rt.effectiveMiles100).toBe(2500);
    expect(odo.effectiveMiles100).toBe(2500);
    expect(odo.roundTripApplied).toBe(false);
  });

  it('M04: Two 1-mile H1 business trips round to $0.73 each ($1.46 sum vs $1.45 post-sum)', () => {
    const t1 = calculateTrip({ incurredDate: '2026-03-10', purpose: 'business', inputMode: 'total', miles: 1 });
    const t2 = calculateTrip({ incurredDate: '2026-03-11', purpose: 'business', inputMode: 'total', miles: 1 });
    expect(t1.irs.cents).toBe(73);
    expect(t2.irs.cents).toBe(73);
    const sum = summarizeTripCalculations([
      { purpose: 'business', result: t1 },
      { purpose: 'business', result: t2 },
    ]);
    expect(sum.irsBusinessCents).toBe(146);
    expect(sum.roundingDifferences.length).toBe(1);
    expect(sum.roundingDifferences[0].perTripSumCents).toBe(146);
    expect(sum.roundingDifferences[0].postSumRoundedCents).toBe(145);
    expect(sum.roundingDifferences[0].diffCents).toBe(1);
  });

  it('M05: H2 2026 medical and charity 100 miles each = $23.50 and $14.00 separately', () => {
    const med = calculateTrip({ incurredDate: '2026-08-01', purpose: 'medical', inputMode: 'total', miles: 100 });
    const chr = calculateTrip({ incurredDate: '2026-08-01', purpose: 'charity', inputMode: 'total', miles: 100 });
    expect(med.irs.cents).toBe(2350);
    expect(chr.irs.cents).toBe(1400);
    const sum = summarizeTripCalculations([
      { purpose: 'medical', result: med },
      { purpose: 'charity', result: chr },
    ]);
    expect(sum.irsMedicalCents).toBe(2350);
    expect(sum.irsCharityCents).toBe(1400);
  });

  it('M06: MPG = 0 disables fuel cost (never fake $0) while company mode stays usable', () => {
    const calc = calculateTrip({
      incurredDate: '2026-07-10',
      purpose: 'business',
      inputMode: 'total',
      miles: 100,
      companyRateDollarsPerMile: 0.5,
      mpg: 0,
      gasPriceDollarsPerGallon: 3.5,
    });
    expect(calc.fuel.status).toBe('unavailable');
    expect(calc.fuel.cents).toBeNull();
    expect(calc.employer.status).toBe('ok');
    expect(calc.employer.totalCents).toBe(5000);
  });

  it('M07: Import 50 rows (2 dup + 1 rollback, disjoint) -> skip commits 47 -> undo restores original', () => {
    const existing: TripRecord[] = [
      {
        tripId: 'orig-1',
        vehicleId: 'veh-a',
        incurredDate: '2026-07-01',
        route: 'Office to Alpha',
        purpose: 'business',
        inputMode: 'total',
        miles100: 1000,
        parkingTollsCents: 0,
        revision: 1,
      },
      {
        tripId: 'orig-2',
        vehicleId: 'veh-a',
        incurredDate: '2026-07-02',
        route: 'Office to Beta',
        purpose: 'business',
        inputMode: 'total',
        miles100: 2000,
        parkingTollsCents: 0,
        revision: 1,
      },
    ];
    const rows: RawImportRow[] = [];
    // 47 valid unique rows
    for (let i = 1; i <= 47; i++) {
      rows.push({
        date: '2026-07-05',
        vehicleId: 'veh-a',
        route: `Stop ${i}`,
        purpose: 'business',
        miles: 5 + i * 0.1,
      });
    }
    // 2 duplicates matching existing
    rows.push({ date: '2026-07-01', vehicleId: 'veh-a', route: 'Office to Alpha', purpose: 'business', miles: 10 });
    rows.push({ date: '2026-07-02', vehicleId: 'veh-a', route: 'Office to Beta', purpose: 'business', miles: 20 });
    // 1 odometer rollback
    rows.push({ date: '2026-07-06', vehicleId: 'veh-a', route: 'Bad Odo', purpose: 'business', odometerStart: 120, odometerEnd: 110 });

    expect(rows.length).toBe(50);
    const preview = previewImportBatch(rows, existing, 'batch-007');
    expect(preview.validCount).toBe(47);
    expect(preview.duplicateCount).toBe(2);
    expect(preview.errorCount).toBe(1);

    const committed = commitImportBatch(existing, preview);
    expect(committed.length).toBe(49); // 2 original + 47 new

    const undone = undoImportBatch(committed, 'batch-007');
    expect(undone.ok).toBe(true);
    expect(undone.removedCount).toBe(47);
    expect(undone.trips.length).toBe(2);
    expect(undone.trips.map((t) => t.tripId)).toEqual(['orig-1', 'orig-2']);
  });

  it('M08: Same source parking fee transferred twice blocks second and identifies existing record', () => {
    const first: ExpenseTransferRecord = {
      expenseId: 'exp-1',
      sourceId: 'trip-42',
      expenseType: 'parking',
      vehicleId: 'veh-1',
      period: '2026-07',
      actualCents: 600,
      date: '2026-07-05',
    };
    const r1 = transferExpenseOnce([], first);
    expect(r1.ok).toBe(true);
    const r2 = transferExpenseOnce(r1.list, { ...first, expenseId: 'exp-2' });
    expect(r2.ok).toBe(false);
    expect(r2.duplicateOf?.expenseId).toBe('exp-1');
    expect(r2.list.length).toBe(1);
  });

  it('M09: Uncovered date returns null IRS rate; frozen snapshot keeps historical amount after table update', () => {
    const uncovered = calculateTrip({
      incurredDate: '2027-03-01',
      purpose: 'business',
      inputMode: 'total',
      miles: 100,
      companyRateDollarsPerMile: 0.5,
    });
    expect(uncovered.irs.status).toBe('uncovered');
    expect(uncovered.irs.cents).toBeNull();
    expect(uncovered.employer.totalCents).toBe(5000);

    // Update rate table in memory and verify frozen historical trip stays $72.50
    const updatedTable: RateTable = {
      ...DEFAULT_RATE_TABLE,
      version: '2026.9-test',
      periods: DEFAULT_RATE_TABLE.periods.map((p) =>
        p.id === '2026-h1' ? { ...p, ratesCentsPerMile: { ...p.ratesCentsPerMile, business: 90 } } : p
      ),
    };
    const frozenTrip = calculateTrip({
      incurredDate: '2026-06-30',
      purpose: 'business',
      inputMode: 'total',
      miles: 100,
      frozenRateCents100: 7250,
      frozenRateLabel: 'Jan to Jun 2026 (snapshot)',
      rateTable: updatedTable,
    });
    expect(frozenTrip.irs.cents).toBe(7250);
  });

  it('M10: $0.50/mi, 100 mi, parking $6, approved $56, paid $20 -> claimed $56, due $36', () => {
    const trip = calculateTrip({
      incurredDate: '2026-07-01',
      purpose: 'business',
      inputMode: 'total',
      miles: 100,
      companyRateDollarsPerMile: 0.5,
      parkingTollsCents: 600,
      allowParkingInEmployer: true,
    });
    expect(trip.employer.totalCents).toBe(5600);

    const claim: ClaimRecord = {
      claimId: 'cl-m10',
      sourceId: 'src-m10',
      status: 'approved',
      claimedCents: 5600,
      approvedCents: 5600,
      revision: 1,
      createdAt: '2026-07-02',
    };
    const events: ReimbursementEvent[] = [
      { eventId: 'ev-1', claimId: 'cl-m10', type: 'payment', amountCents: 2000, date: '2026-07-05', idempotencyKey: 'k-m10' },
    ];
    const rec = reconcileClaim(claim, events);
    expect(rec.claimedCents).toBe(5600);
    expect(rec.dueCents).toBe(3600);
  });

  it('M11: Income $900, actual expenses $250, mileage estimate $76 -> book net $650, estimate separate', () => {
    const cf = calculateBookCashflow({
      incomeCents: 90000,
      actualExpensesCents: 25000,
      mileageEstimateCents: 7600,
    });
    expect(cf.bookNetCents).toBe(65000);
    expect(cf.mileageEstimateSeparateCents).toBe(7600);
    expect(cf.label.toLowerCase()).toContain('not taxable profit');
  });

  it('M12: Vehicle A odometer 120->110 flagged on row 1; Vehicle B 0->10 isolated', () => {
    const trips: TripRecord[] = [
      {
        tripId: 't-a',
        vehicleId: 'Car A',
        incurredDate: '2026-07-01',
        route: 'Bad A',
        purpose: 'business',
        inputMode: 'odometer',
        miles100: 0,
        odometerStart100: 12000,
        odometerEnd100: 11000,
        parkingTollsCents: 0,
        revision: 1,
      },
      {
        tripId: 't-b',
        vehicleId: 'Car B',
        incurredDate: '2026-07-01',
        route: 'Good B',
        purpose: 'business',
        inputMode: 'odometer',
        miles100: 1000,
        odometerStart100: 0,
        odometerEnd100: 1000,
        parkingTollsCents: 0,
        revision: 1,
      },
    ];
    const issues = auditOdometerByVehicle(trips);
    expect(issues.length).toBe(1);
    expect(issues[0].rowIndex).toBe(0);
    expect(issues[0].vehicleId).toBe('Car A');
    expect(issues[0].type).toBe('rollback');
  });

  it('M13: Claimed $100, approved $80, paid $60 -> unapproved $20, due $20, overpaid $0', () => {
    const rec = reconcileClaim(
      { claimId: 'c13', sourceId: 's13', status: 'approved', claimedCents: 10000, approvedCents: 8000, revision: 1, createdAt: '2026-07-01' },
      [{ eventId: 'p13', claimId: 'c13', type: 'payment', amountCents: 6000, date: '2026-07-05', idempotencyKey: 'k13' }]
    );
    expect(rec.unapprovedCents).toBe(2000);
    expect(rec.dueCents).toBe(2000);
    expect(rec.overpaidCents).toBe(0);
  });

  it('M14: Approved $100, paid $120, refunded $20 -> overpaid drops 20->0, net $100, both events retained', () => {
    const claim: ClaimRecord = { claimId: 'c14', sourceId: 's14', status: 'approved', claimedCents: 10000, approvedCents: 10000, revision: 1, createdAt: '2026-07-01' };
    const r1 = recordReimbursementEvent([], { eventId: 'p14', claimId: 'c14', type: 'payment', amountCents: 12000, date: '2026-07-05', idempotencyKey: 'k14-1' });
    expect(reconcileClaim(claim, r1.events).overpaidCents).toBe(2000);

    const r2 = recordReimbursementEvent(r1.events, { eventId: 'rf14', claimId: 'c14', type: 'refund', amountCents: 2000, date: '2026-07-06', reversesEventId: 'p14', idempotencyKey: 'k14-2' });
    expect(r2.ok).toBe(true);
    expect(r2.events.length).toBe(2);
    const rec = reconcileClaim(claim, r2.events);
    expect(rec.overpaidCents).toBe(0);
    expect(rec.netPaidCents).toBe(10000);
    expect(rec.status).toBe('settled');
  });

  it('M15: Paid $100, refunded $20, attempt refund $81 -> rejected, net remains $80', () => {
    const e1 = recordReimbursementEvent([], { eventId: 'p15', claimId: 'c15', type: 'payment', amountCents: 10000, date: '2026-07-01', idempotencyKey: 'k15-1' });
    const e2 = recordReimbursementEvent(e1.events, { eventId: 'r15-1', claimId: 'c15', type: 'refund', amountCents: 2000, date: '2026-07-02', reversesEventId: 'p15', idempotencyKey: 'k15-2' });
    const e3 = recordReimbursementEvent(e2.events, { eventId: 'r15-2', claimId: 'c15', type: 'refund', amountCents: 8100, date: '2026-07-03', reversesEventId: 'p15', idempotencyKey: 'k15-3' });
    expect(e3.ok).toBe(false);
    const rec = reconcileClaim(
      { claimId: 'c15', sourceId: 's15', status: 'approved', claimedCents: 10000, approvedCents: 10000, revision: 1, createdAt: '2026-07-01' },
      e3.events
    );
    expect(rec.netPaidCents).toBe(8000);
  });

  it('M16: Concurrent claims of $60 and $50 on $100 quota -> only one succeeds', async () => {
    const db = await openWorkspaceDb();
    const [resA, resB] = await Promise.all([
      submitClaimTransactional(db, 10000, {
        claimId: 'c16-a',
        sourceId: 'src-m16',
        status: 'draft',
        claimedCents: 6000,
        approvedCents: null,
        revision: 1,
        createdAt: '2026-07-01',
      }),
      submitClaimTransactional(db, 10000, {
        claimId: 'c16-b',
        sourceId: 'src-m16',
        status: 'draft',
        claimedCents: 5000,
        approvedCents: null,
        revision: 1,
        createdAt: '2026-07-01',
      }),
    ]);
    const successes = [resA, resB].filter((r) => r.ok);
    const failures = [resA, resB].filter((r) => !r.ok);
    expect(successes.length).toBe(1);
    expect(failures.length).toBe(1);
    expect(failures[0].remainingQuotaCents).toBeLessThan(failures[0] === resA ? 6000 : 5000);
    db.close();
  });

  it('M17: Quota $100, submit $60 then $40, void first (unpaid) -> second kept, $60 restored', () => {
    const claims: ClaimRecord[] = [
      { claimId: 'c17-1', sourceId: 'src-17', status: 'submitted', claimedCents: 6000, approvedCents: null, revision: 1, createdAt: '2026-07-01' },
      { claimId: 'c17-2', sourceId: 'src-17', status: 'submitted', claimedCents: 4000, approvedCents: null, revision: 1, createdAt: '2026-07-02' },
    ];
    expect(getRemainingSourceQuota('src-17', 10000, claims)).toBe(0);
    const voided = voidUnpaidClaim(claims, [], 'c17-1');
    expect(voided.ok).toBe(true);
    expect(getRemainingSourceQuota('src-17', 10000, voided.claims)).toBe(6000);
    expect(voided.claims.find((c) => c.claimId === 'c17-2')?.status).toBe('submitted');
  });

  it('M18: Duplicate click & re-import same idempotency key counts event only once', () => {
    const ev: ReimbursementEvent = { eventId: 'p18', claimId: 'c18', type: 'payment', amountCents: 5000, date: '2026-07-01', idempotencyKey: 'idem-18' };
    const r1 = recordReimbursementEvent([], ev);
    const r2 = recordReimbursementEvent(r1.events, { ...ev, eventId: 'p18-dup' });
    expect(r2.ok).toBe(true);
    expect(r2.duplicate).toBe(true);
    expect(r2.events.length).toBe(1);
  });

  it('M19: Payment $50 received before approval (null) shows pending_reconciliation', () => {
    const rec = reconcileClaim(
      { claimId: 'c19', sourceId: 's19', status: 'submitted', claimedCents: 10000, approvedCents: null, revision: 1, createdAt: '2026-07-01' },
      [{ eventId: 'p19', claimId: 'c19', type: 'payment', amountCents: 5000, date: '2026-07-02', idempotencyKey: 'k19' }]
    );
    expect(rec.status).toBe('pending_reconciliation');
    expect(rec.overpaidCents).toBeNull();
    expect(rec.dueCents).toBeNull();
  });

  it('M20: Private mode memory store isolates data and wipes cleanly', () => {
    const mem = new PrivateMemoryStore();
    const secretToken = 'PRIVATE-ONLY-TOKEN-991';
    mem.addTrip({
      tripId: 'priv-1',
      vehicleId: 'v-priv',
      incurredDate: '2026-07-01',
      route: secretToken,
      purpose: 'business',
      inputMode: 'total',
      miles100: 1000,
      parkingTollsCents: 0,
      revision: 1,
    });
    expect(mem.getSnapshot().trips[0].route).toBe(secretToken);
    mem.wipe();
    expect(mem.getSnapshot().trips.length).toBe(0);
    expect(JSON.stringify(mem.getSnapshot())).not.toContain(secretToken);
  });

  it('M21: Backup missing referenced expense fails validation and leaves DB untouched', async () => {
    const db = await openWorkspaceDb();
    const badBackup: WorkspaceBackup = {
      productId: PRODUCT_ID,
      schemaVersion: SCHEMA_VERSION,
      exportedAt: '2026-07-10T00:00:00Z',
      trips: [{ tripId: 'm21-trip', vehicleId: 'v1', incurredDate: '2026-07-01', route: 'X', purpose: 'business', inputMode: 'total', miles100: 500, parkingTollsCents: 0, revision: 1 }],
      expenses: [], // missing exp-missing
      claims: [{ claimId: 'm21-claim', sourceId: 'm21-src', status: 'submitted', claimedCents: 500, approvedCents: null, revision: 1, createdAt: '2026-07-01' }],
      reimbursements: [],
      claimExpenseRefs: [{ claimId: 'm21-claim', expenseId: 'exp-missing' }],
    };
    const check = validateBackup(badBackup);
    expect(check.valid).toBe(false);
    expect(check.brokenRefs[0]).toContain('exp-missing');

    const res = await restoreBackupTransactional(db, badBackup);
    expect(res.ok).toBe(false);

    // Ensure m21-trip was NOT inserted
    const count = await new Promise<number>((resolve, reject) => {
      const tx = db.transaction(['trips'], 'readonly');
      const r = tx.objectStore('trips').get('m21-trip');
      r.onsuccess = () => resolve(r.result ? 1 : 0);
      r.onerror = () => reject(r.error);
    });
    expect(count).toBe(0);
    db.close();
  });

  it('M22: Batch undo blocked when a trip is linked to a submitted claim', () => {
    const trips: TripRecord[] = [
      {
        tripId: 'b22-1',
        vehicleId: 'v1',
        incurredDate: '2026-07-01',
        route: 'Linked Trip',
        purpose: 'business',
        inputMode: 'total',
        miles100: 1000,
        parkingTollsCents: 0,
        sourceBatchId: 'batch-22',
        linkedClaimId: 'claim-22',
        revision: 1,
      },
      {
        tripId: 'b22-2',
        vehicleId: 'v1',
        incurredDate: '2026-07-02',
        route: 'Unlinked Trip',
        purpose: 'business',
        inputMode: 'total',
        miles100: 500,
        parkingTollsCents: 0,
        sourceBatchId: 'batch-22',
        linkedClaimId: null,
        revision: 1,
      },
    ];
    const undone = undoImportBatch(trips, 'batch-22');
    expect(undone.ok).toBe(false);
    expect(undone.trips.length).toBe(2);
    expect(undone.blockedConflicts).toEqual([{ tripId: 'b22-1', linkedClaimId: 'claim-22' }]);
  });

  it('Negative company rate isolates Employer error without failing distance, IRS, or Fuel calculations', () => {
    const res = calculateTrip({
      incurredDate: '2026-07-15',
      purpose: 'business',
      inputMode: 'total',
      miles: 100,
      companyRateDollarsPerMile: -0.5,
      mpg: 25,
      gasPriceDollarsPerGallon: 3.5,
    });
    expect(res.errors).toEqual([]);
    expect(res.employer.status).toBe('unavailable');
    expect(res.employer.reason).toBe('negative_rate');
    expect(res.employer.totalCents).toBeNull();
    expect(res.irs.status).toBe('ok');
    expect(res.irs.cents).toBe(7600);
    expect(res.fuel.status).toBe('ok');
    expect(res.fuel.cents).toBe(1400);
  });

  it('Negative gas price returns fuel gas_price_required without marking MPG or distance invalid', () => {
    const res = calculateTrip({
      incurredDate: '2026-07-15',
      purpose: 'business',
      inputMode: 'total',
      miles: 100,
      companyRateDollarsPerMile: 0.5,
      mpg: 25,
      gasPriceDollarsPerGallon: -3.5,
    });
    expect(res.errors).toEqual([]);
    expect(res.employer.status).toBe('ok');
    expect(res.employer.totalCents).toBe(5000);
    expect(res.irs.status).toBe('ok');
    expect(res.irs.cents).toBe(7600);
    expect(res.fuel.status).toBe('unavailable');
    expect(res.fuel.reason).toBe('gas_price_required');
  });
});
