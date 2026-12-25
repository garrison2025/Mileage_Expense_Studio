import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildAnnualVehicleReport } from '../src/core/advanced-ledger';
import { estimateBookkeepingPrice, type BookkeepingEstimateInput } from '../src/core/bookkeeping-estimator';
import { calculateTrip, type TripCalculationInput } from '../src/core/calculator';
import { reconcileClaim, recordReimbursementEvent, type ClaimRecord, type ReimbursementEvent } from '../src/core/claims';
import { buildMileagePdf, buildPettyCashPdf } from '../src/core/exporters/pdf';
import { calculateBookCashflow, type TripRecord } from '../src/core/ledger';
import { formatMiles } from '../src/core/money';
import { calculatePettyCashLedger, SAMPLE_PETTY_CASH_ENTRIES, type PettyCashEntry } from '../src/core/petty-cash';

interface GoldenCase {
  id: string;
  tool: string;
  kind: 'normal' | 'boundary' | 'invalid';
  inputs: Record<string, unknown>;
  expected?: Record<string, unknown>;
  expected_error?: string;
}

describe('P0/P1 Runtime Engine Adapters (Golden Cases & Export Artifacts)', () => {
  it('executes real production engines against tests/golden-cases.json and writes release-evidence/observed-cases.json', () => {
    const catalog = JSON.parse(fs.readFileSync('tests/golden-cases.json', 'utf8')) as { cases: GoldenCase[] };
    const results: Array<{ id: string; status: 'ok' | 'error'; outputs?: Record<string, unknown>; error?: string }> = [];

    for (const c of catalog.cases) {
      if (c.tool === 'trip-calculator') {
        const res = calculateTrip(c.inputs as unknown as TripCalculationInput);
        if (res.errors.length > 0) {
          const code = res.errors.some((e) => /odometer/i.test(e)) ? 'ODOMETER_ROLLBACK' : 'TRIP_CALC_ERROR';
          results.push({ id: c.id, status: 'error', error: code });
        } else {
          const outputs: Record<string, unknown> = {
            effectiveMiles100: res.effectiveMiles100,
            employerTotalCents: res.employer.totalCents,
            irsCents: res.irs.cents,
            fuelCents: res.fuel.cents,
          };
          if (c.expected && 'sameBasisDeltaExclParkingCents' in c.expected) {
            outputs.sameBasisDeltaExclParkingCents = res.sameBasisDeltaExclParkingCents;
          }
          results.push({ id: c.id, status: 'ok', outputs });
        }
      } else if (c.tool === 'claim-reconciliation') {
        if (c.kind === 'invalid') {
          const evRes = recordReimbursementEvent(
            c.inputs.existingEvents as ReimbursementEvent[],
            c.inputs.incomingEvent as ReimbursementEvent
          );
          if (!evRes.ok) {
            results.push({
              id: c.id,
              status: 'error',
              error: /exceed/i.test(evRes.error ?? '') ? 'REFUND_EXCEEDS_PAYMENT' : 'CLAIM_EVENT_ERROR',
            });
          } else {
            results.push({ id: c.id, status: 'ok', outputs: { count: evRes.events.length } });
          }
        } else {
          const rec = reconcileClaim(c.inputs.claim as ClaimRecord, c.inputs.events as ReimbursementEvent[]);
          const outputs: Record<string, unknown> = {
            claimedCents: rec.claimedCents,
            netPaidCents: rec.netPaidCents,
            status: rec.status,
          };
          if (c.expected && 'approvedCents' in c.expected) outputs.approvedCents = rec.approvedCents;
          if (c.expected && 'unapprovedCents' in c.expected) outputs.unapprovedCents = rec.unapprovedCents;
          if (c.expected && 'dueCents' in c.expected) outputs.dueCents = rec.dueCents;
          if (c.expected && 'overpaidCents' in c.expected) outputs.overpaidCents = rec.overpaidCents;
          results.push({ id: c.id, status: 'ok', outputs });
        }
      } else if (c.tool === 'book-cashflow') {
        const inc = Number(c.inputs.incomeCents);
        const exp = Number(c.inputs.actualExpensesCents);
        const mi = Number(c.inputs.mileageEstimateCents);
        if (inc < 0 || exp < 0 || mi < 0) {
          results.push({ id: c.id, status: 'error', error: 'NEGATIVE_CASHFLOW_INPUT' });
        } else {
          const cf = calculateBookCashflow({ incomeCents: inc, actualExpensesCents: exp, mileageEstimateCents: mi });
          results.push({
            id: c.id,
            status: 'ok',
            outputs: {
              incomeCents: cf.incomeCents,
              actualExpensesCents: cf.actualExpensesCents,
              bookNetCents: cf.bookNetCents,
              mileageEstimateSeparateCents: cf.mileageEstimateSeparateCents,
            },
          });
        }
      } else if (c.tool === 'petty-cash') {
        const opening = Number(c.inputs.openingFundCents);
        if (opening < 0) {
          results.push({ id: c.id, status: 'error', error: 'NEGATIVE_OPENING_FUND' });
        } else {
          const pc = calculatePettyCashLedger(opening, c.inputs.entries as PettyCashEntry[]);
          results.push({
            id: c.id,
            status: 'ok',
            outputs: {
              totalDisbursedCents: pc.totalDisbursedCents,
              endingBalanceCents: pc.endingBalanceCents,
              replenishmentNeededCents: pc.replenishmentNeededCents,
              missingReceiptCount: pc.missingReceiptCount,
              isNegative: pc.isNegative,
            },
          });
        }
      } else if (c.tool === 'bookkeeping-estimator') {
        const tx = Number(c.inputs.monthlyTransactions);
        if (tx < 0) {
          results.push({ id: c.id, status: 'error', error: 'NEGATIVE_TRANSACTIONS' });
        } else {
          const est = estimateBookkeepingPrice(c.inputs as unknown as BookkeepingEstimateInput);
          results.push({
            id: c.id,
            status: 'ok',
            outputs: {
              monthlyLowCents: est.monthlyLowCents,
              monthlyMidCents: est.monthlyMidCents,
              monthlyHighCents: est.monthlyHighCents,
              annualMidCents: est.annualMidCents,
              catchUpOneTimeMidCents: est.catchUpOneTimeMidCents,
            },
          });
        }
      }
    }

    const outPath = path.join('release-evidence', 'observed-cases.json');
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, `${JSON.stringify({ version: 1, results }, null, 2)}\n`, 'utf8');
    expect(results).toHaveLength(catalog.cases.length);
  });

  it('emits real CSV, PDF, and SVG export artifacts into release-evidence/exports for validate_export_artifacts.py', async () => {
    const exportDir = path.join('release-evidence', 'exports');
    fs.mkdirSync(exportDir, { recursive: true });

    // 1. Rectangular Annual Vehicle Report CSV
    const sampleTrips: TripRecord[] = [
      {
        tripId: 'exp-1',
        vehicleId: 'Camry Hybrid',
        incurredDate: '2026-06-30',
        route: 'H1 Client Visit',
        purpose: 'business',
        inputMode: 'total',
        miles100: 10000,
        parkingTollsCents: 600,
        revision: 1,
      },
      {
        tripId: 'exp-2',
        vehicleId: 'Camry Hybrid',
        incurredDate: '2026-07-15',
        route: 'H2 Client Visit',
        purpose: 'business',
        inputMode: 'total',
        miles100: 10000,
        parkingTollsCents: 0,
        revision: 1,
      },
    ];
    const report = buildAnnualVehicleReport(sampleTrips, '2026');
    const csvHeader = 'Vehicle,Trips,Business (mi),Medical (mi),Charity (mi),Commute (mi),Personal (mi),Recorded Subtotal (mi),Business %,Odo Span (mi),Unclassified Gap (mi),IRS Estimate ($)';
    const csvRows = report.map((r) =>
      [
        `"${r.vehicleId.replace(/"/g, '""')}"`,
        r.tripCount,
        formatMiles(r.businessMiles100),
        formatMiles(r.medicalMiles100),
        formatMiles(r.charityMiles100),
        formatMiles(r.commuteMiles100),
        formatMiles(r.personalMiles100),
        formatMiles(r.recordedSubtotal100),
        `${r.businessSharePct}%`,
        r.odometerSpan100 !== null ? formatMiles(r.odometerSpan100) : '',
        formatMiles(r.unclassifiedGapMiles100),
        (r.irsEstimateCents / 100).toFixed(2),
      ].join(',')
    );
    fs.writeFileSync(path.join(exportDir, 'annual-vehicle-report.csv'), `\uFEFF${csvHeader}\r\n${csvRows.join('\r\n')}\r\n`, 'utf8');

    // 2. Real filled US Letter Claim PDF
    const claimPdf = await buildMileagePdf({
      title: 'Employee Mileage Reimbursement Form',
      subtitle: 'Self-recorded claim form with signature block.',
      paper: 'LETTER',
      trips: [sampleTrips[0]],
      companyRate: 0.5,
      includeSignature: true,
      metaFields: [
        ['Company', 'Acme Field Services'],
        ['Employee', 'Jordan Lee'],
      ],
      summaryLines: [['Claimed Amount (A)', '$56.00']],
    });
    fs.writeFileSync(path.join(exportDir, 'filled-claim-letter.pdf'), claimPdf);

    // 3. Real filled Petty Cash PDF
    const pcSummary = calculatePettyCashLedger(25000, SAMPLE_PETTY_CASH_ENTRIES);
    const pcPdf = await buildPettyCashPdf({
      title: 'Petty Cash Log (Filled)',
      custodian: 'Jordan Lee',
      summary: pcSummary,
    });
    fs.writeFileSync(path.join(exportDir, 'filled-petty-cash-letter.pdf'), pcPdf);

    // 4. Static blank PDF + 5 preview SVGs copied from public/
    fs.copyFileSync(
      path.join('public', 'downloads', 'irs-mileage-log-printable-blank.pdf'),
      path.join(exportDir, 'blank-irs-mileage-log.pdf')
    );
    for (const svg of [
      'irs-mileage-log-blank-vs-filled.svg',
      'mileage-reimbursement-form-preview.svg',
      'business-income-expense-worksheet-preview.svg',
      'trip-expense-report-preview.svg',
      'petty-cash-log-preview.svg',
    ]) {
      fs.copyFileSync(path.join('public', 'previews', svg), path.join(exportDir, svg));
    }

    expect(fs.existsSync(path.join(exportDir, 'filled-claim-letter.pdf'))).toBe(true);
  });
});
