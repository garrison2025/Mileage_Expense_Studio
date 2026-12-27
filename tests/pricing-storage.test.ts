import 'fake-indexeddb/auto';
import { it, expect } from 'vitest';
import ExcelJS from 'exceljs';
import { evaluateTrip, priceTrip } from '../src/core/trip-pricing';
import { exportMileageLogCsv } from '../src/core/exporters/csv';
import { buildClaimFormWorkbook, buildMileageLogWorkbook } from '../src/core/exporters/xlsx';
import { buildBackupJson, loadBrowserWorkspace, updateBrowserWorkspace, previousBackup, wipeBrowserWorkspace } from '../src/core/browser-workspace';
import { validateBackup } from '../src/core/storage';

const trip = priceTrip({
  tripId: 'one', vehicleId: 'car', route: 'Work', purpose: 'business',
  incurredDate: '2026-07-15', miles100: 10000, parkingTollsCents: 600,
  inputMode: 'total', revision: 1,
});
const irs = { ...trip, pricing: { ...trip.pricing!, employerUsesIrsRate: true, paidDate: '2026-07-16', mpg: 0 } };

it('keeps IRS and custom rates separate after default changes across CSV and both Excel workbooks', async () => {
  const trips = [irs, { ...trip, tripId: 'two' }];
  expect(evaluateTrip(irs).employer.totalCents).toBe(8200);
  const csv = exportMileageLogCsv(trips, {companyRate: 0.99});
  expect(csv).toContain('6.00,82.00,76.00,Jul to Dec 2026,,');
  expect(csv).toContain('6.00,56.00,76.00,Jul to Dec 2026,14.00');
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await buildMileageLogWorkbook(trips, { companyRate: 0.99 }));
  expect(wb.worksheets[0].getCell('G2').value).toBe(0.76);
  expect(wb.worksheets[0].getCell('G3').value).toBe(0.5);
  await wb.xlsx.load(await buildClaimFormWorkbook({ trips, companyRate: 0.99 }));
  expect(wb.worksheets[0].getCell('E8').value).toBe(0.76);
  expect(wb.worksheets[0].getCell('E9').value).toBe(0.5);
});

it('isolates tiny MPG and preserves missing rates', () => {
  expect(evaluateTrip({ ...irs, pricing: { ...irs.pricing, mpg: 0.0001 } }).fuel.cents).toBeNull();
  expect(evaluateTrip({ ...irs, frozenRateCents100: null }).irs.cents).toBeNull();
});

it('rejects stale full-list saves, recovers removals, and clears recovery data on reset', async () => {
  await wipeBrowserWorkspace();
  const first = await loadBrowserWorkspace();
  const second = await loadBrowserWorkspace();
  const saved = await updateBrowserWorkspace(ws => ({...ws, trips:[irs]}), first);
  await expect(updateBrowserWorkspace(ws => ({...ws, trips:[]}), second)).rejects.toThrow('Workspace changed');
  const copy = JSON.parse(JSON.stringify(buildBackupJson(await loadBrowserWorkspace())));
  expect(validateBackup(copy).valid).toBe(true);
  expect(evaluateTrip(copy.trips[0]).employer.totalCents).toBe(8200);
  copy.trips[0].linkedClaimId = 'missing';
  expect(validateBackup(copy).valid).toBe(false);
  await updateBrowserWorkspace(ws => ({...ws, trips:[]}), saved);
  expect((await previousBackup())?.trips[0].tripId).toBe('one');
  await wipeBrowserWorkspace();
  expect(await previousBackup()).toBeUndefined();
});
