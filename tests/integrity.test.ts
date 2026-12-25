import { describe, expect, it } from 'vitest';
import { buildBackupJson, DEFAULT_ROUTES, DEFAULT_VEHICLES, type WorkspaceState } from '../src/core/browser-workspace';
import { calculateTrip } from '../src/core/calculator';
import { validateBackup } from '../src/core/storage';

describe('Data integrity & 2026/2027 transition rules', () => {
  it('employerUsesIrsRate applies 2026 mid-year incurred-vs-paid rule and pauses on uncovered 2027 dates', () => {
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

    const future2027 = calculateTrip({
      incurredDate: '2027-01-02',
      purpose: 'business',
      inputMode: 'total',
      miles: 100,
      employerUsesIrsRate: true,
      isEmployeeReimbursement: true,
      paidDate: '2027-01-10',
    });
    expect(future2027.employer.status).toBe('unavailable');
    expect(future2027.irs.status).toBe('uncovered');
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
});
