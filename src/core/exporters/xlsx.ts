import ExcelJS from 'exceljs';
import { calculateTrip } from '../calculator';
import type { TripRecord } from '../ledger';
import { sanitizeSpreadsheetText } from '../ledger';
import { DEFAULT_RATE_TABLE } from '../rates';
import type { PettyCashEntry } from '../petty-cash';
import type { IncomeExpenseCsvRow } from './csv';

/**
 * Shared formula-safe text helper: forces plain string cell value and prevents formula injection.
 */
function safeText(val: string | undefined | null): string {
  return sanitizeSpreadsheetText(val ?? '');
}

function addRatesSheet(wb: ExcelJS.Workbook) {
  const ws = wb.addWorksheet('IRS Rates');
  ws.columns = [
    { header: 'Period', key: 'label', width: 20 },
    { header: 'From', key: 'from', width: 14 },
    { header: 'To', key: 'to', width: 14 },
    { header: 'Business ($/mi)', key: 'business', width: 18 },
    { header: 'Medical/Moving ($/mi)', key: 'medical', width: 22 },
    { header: 'Charity ($/mi)', key: 'charity', width: 16 },
  ];
  ws.getRow(1).font = { bold: true };
  for (const p of DEFAULT_RATE_TABLE.periods) {
    ws.addRow({
      label: p.label,
      from: p.from,
      to: p.to,
      business: p.ratesCentsPerMile.business / 100,
      medical: p.ratesCentsPerMile.medical / 100,
      charity: p.ratesCentsPerMile.charity / 100,
    });
  }
  ws.getColumn(4).numFmt = '$0.0000';
  ws.getColumn(5).numFmt = '$0.0000';
  ws.getColumn(6).numFmt = '$0.0000';
}

function addNotesSheet(wb: ExcelJS.Workbook, title: string) {
  const ws = wb.addWorksheet('Notes');
  ws.getColumn(1).width = 96;
  const notes = [
    title,
    `Rate Table Version: ${DEFAULT_RATE_TABLE.version} (verified ${DEFAULT_RATE_TABLE.verifiedDate})`,
    'Rounding Method: Per-trip calculation rounded half-up to $0.01 before summing. Parking and tolls are listed separately.',
    'Important: Employer reimbursement, IRS standard mileage estimate, and fuel cost are three independent views. Never add them together.',
    'IRS 2026 Mid-Year Rule: For IRS-referenced employee reimbursement, both expense incurred date and payment date must be on or after 2026-07-01 to apply 76 cents/mile.',
    'Disclaimer: Recordkeeping helper only. Not tax advice, guaranteed refund, audit protection, or online employer approval.',
    'Privacy: Generated locally in your browser. Zero macros, zero external links.',
    'Google Sheets: Download this .xlsx file, then use File > Import > Upload in Google Sheets. Uploading sends a copy to your Google Drive.',
  ];
  notes.forEach((line, idx) => {
    const row = ws.addRow([line]);
    if (idx === 0) row.font = { bold: true, size: 13 };
  });
}

export async function buildMileageLogWorkbook(
  trips: TripRecord[],
  options: { companyRate?: number; blankRows?: number; title?: string } = {}
): Promise<ArrayBuffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Mileage & Expense Studio';
  wb.created = new Date('2026-12-25T00:00:00Z');

  const companyRate = options.companyRate ?? 0.5;
  const inputRows = Math.max(trips.length, options.blankRows ?? 0);

  const ws = wb.addWorksheet('Mileage Log');
  ws.columns = [
    { header: 'Date (YYYY-MM-DD)', key: 'date', width: 18 },
    { header: 'Vehicle', key: 'vehicle', width: 18 },
    { header: 'Route & Business Purpose', key: 'route', width: 38 },
    { header: 'Purpose', key: 'purpose', width: 13 },
    { header: 'Miles', key: 'miles', width: 12 },
    { header: 'Parking/Tolls ($)', key: 'parking', width: 16 },
    { header: 'Company Rate ($/mi)', key: 'compRate', width: 18 },
    { header: 'Employer Total ($)', key: 'employer', width: 18 },
    { header: 'IRS Rate ($/mi)', key: 'irsRate', width: 16 },
    { header: 'IRS Estimate ($)', key: 'irsEst', width: 16 },
    { header: 'Client', key: 'client', width: 20 },
    { header: 'Project', key: 'project', width: 20 },
  ];
  ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF163A2B' } };
  ws.views = [{ state: 'frozen', ySplit: 1 }];

  for (let i = 0; i < inputRows; i++) {
    const r = i + 2;
    const t = trips[i];
    const row = ws.getRow(r);
    if (t) {
      const calc = calculateTrip({
        incurredDate: t.incurredDate,
        purpose: t.purpose,
        inputMode: t.inputMode,
        miles: t.inputMode === 'odometer' ? undefined : t.miles100 / 100,
        roundTrip: t.roundTrip,
        odometerStart: t.odometerStart100 !== null && t.odometerStart100 !== undefined ? t.odometerStart100 / 100 : undefined,
        odometerEnd: t.odometerEnd100 !== null && t.odometerEnd100 !== undefined ? t.odometerEnd100 / 100 : undefined,
        companyRateDollarsPerMile: companyRate,
        parkingTollsCents: t.parkingTollsCents,
        frozenRateCents100: t.frozenRateCents100,
        frozenRateLabel: t.frozenRateLabel,
      });
      row.getCell(1).value = safeText(t.incurredDate);
      row.getCell(2).value = safeText(t.vehicleId);
      row.getCell(3).value = safeText(t.route);
      row.getCell(4).value = safeText(t.purpose);
      row.getCell(5).value = calc.errors.length ? null : calc.effectiveMiles100 / 100;
      row.getCell(6).value = calc.errors.length ? 0 : t.parkingTollsCents / 100;
      row.getCell(7).value = companyRate;
      const band = DEFAULT_RATE_TABLE.periods.find((p) => t.incurredDate >= p.from && t.incurredDate <= p.to);
      if (t.purpose === 'commute' || t.purpose === 'personal') {
        row.getCell(9).value = 0;
      } else if (t.frozenRateCents100 !== undefined && t.frozenRateCents100 !== null) {
        row.getCell(9).value = t.frozenRateCents100 / 10000;
      } else if (band) {
        row.getCell(9).value = band.ratesCentsPerMile[t.purpose] / 100;
      } else {
        row.getCell(9).value = 'UNCOVERED';
      }
      row.getCell(11).value = safeText(t.client);
      row.getCell(12).value = safeText(t.project);
    } else {
      row.getCell(7).value = companyRate;
    }

    // Program-constructed live formulas: recalculate when user edits miles in Excel / Sheets
    row.getCell(8).value = {
      formula: `IF(E${r}="","",IF(LOWER(D${r})="business",ROUND(E${r}*G${r},2)+IF(F${r}="",0,F${r}),0))`,
    };
    row.getCell(10).value = {
      formula: `IF(E${r}="","",IF(ISNUMBER(I${r}),ROUND(E${r}*I${r},2),"UNCOVERED DATE"))`,
    };
    row.getCell(5).numFmt = '0.00';
    row.getCell(6).numFmt = '$#,##0.00';
    row.getCell(7).numFmt = '$0.0000';
    row.getCell(8).numFmt = '$#,##0.00';
    row.getCell(9).numFmt = '$0.0000';
    row.getCell(10).numFmt = '$#,##0.00';
  }

  const lastDataRow = Math.max(2, inputRows + 1);
  const totalRow = ws.getRow(lastDataRow + 1);
  totalRow.font = { bold: true };
  totalRow.getCell(3).value = 'TOTAL';
  totalRow.getCell(5).value = { formula: `SUM(E2:E${lastDataRow})` };
  totalRow.getCell(6).value = { formula: `SUM(F2:F${lastDataRow})` };
  totalRow.getCell(8).value = { formula: `SUM(H2:H${lastDataRow})` };
  totalRow.getCell(10).value = { formula: `SUM(J2:J${lastDataRow})` };
  totalRow.getCell(5).numFmt = '0.00';
  totalRow.getCell(6).numFmt = '$#,##0.00';
  totalRow.getCell(8).numFmt = '$#,##0.00';
  totalRow.getCell(10).numFmt = '$#,##0.00';

  const summary = wb.addWorksheet('Summary');
  summary.columns = [
    { header: 'Category', key: 'cat', width: 24 },
    { header: 'Total Miles', key: 'mi', width: 16 },
    { header: 'IRS Estimate ($)', key: 'irs', width: 18 },
    { header: 'Employer Total ($)', key: 'emp', width: 18 },
  ];
  summary.getRow(1).font = { bold: true };
  const cats = ['business', 'medical', 'charity', 'commute', 'personal'];
  cats.forEach((c, idx) => {
    const sr = idx + 2;
    summary.getRow(sr).getCell(1).value = c;
    summary.getRow(sr).getCell(2).value = { formula: `SUMIF('Mileage Log'!$D$2:$D$${lastDataRow},"${c}",'Mileage Log'!$E$2:$E$${lastDataRow})` };
    summary.getRow(sr).getCell(3).value = { formula: `SUMIF('Mileage Log'!$D$2:$D$${lastDataRow},"${c}",'Mileage Log'!$J$2:$J$${lastDataRow})` };
    summary.getRow(sr).getCell(4).value = { formula: `SUMIF('Mileage Log'!$D$2:$D$${lastDataRow},"${c}",'Mileage Log'!$H$2:$H$${lastDataRow})` };
    summary.getRow(sr).getCell(2).numFmt = '0.00';
    summary.getRow(sr).getCell(3).numFmt = '$#,##0.00';
    summary.getRow(sr).getCell(4).numFmt = '$#,##0.00';
  });

  addRatesSheet(wb);
  addNotesSheet(wb, options.title ?? 'Free IRS Mileage Log Template — Mileage & Expense Studio');
  return wb.xlsx.writeBuffer();
}

export async function buildExpenseWorkbook(
  rows: IncomeExpenseCsvRow[],
  options: { title?: string; blankRows?: number; mode?: 'income_expense' | 'trip_expense' } = {}
): Promise<ArrayBuffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Mileage & Expense Studio';
  const totalRows = Math.max(rows.length, options.blankRows ?? 0);

  const ws = wb.addWorksheet('Entries');
  ws.columns = [
    { header: 'Date (YYYY-MM-DD)', width: 18 },
    { header: 'Type (income/expense)', width: 20 },
    { header: 'Schedule C Label', width: 20 },
    { header: 'Description', width: 36 },
    { header: 'Vehicle', width: 18 },
    { header: 'Amount ($)', width: 16 },
    { header: 'Note', width: 26 },
  ];
  ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF163A2B' } };
  ws.views = [{ state: 'frozen', ySplit: 1 }];

  for (let i = 0; i < totalRows; i++) {
    const r = i + 2;
    const item = rows[i];
    if (item) {
      ws.getRow(r).values = [
        safeText(item.date),
        safeText(item.type),
        safeText(item.category),
        safeText(item.description),
        safeText(item.vehicleId ?? ''),
        Math.abs(item.amountCents) / 100,
        safeText(item.note ?? ''),
      ];
    }
    ws.getRow(r).getCell(6).numFmt = '$#,##0.00';
  }

  const last = Math.max(2, totalRows + 1);
  const sumWs = wb.addWorksheet('Summary');
  sumWs.columns = [
    { header: 'Line Item', width: 36 },
    { header: 'Amount ($)', width: 18 },
  ];
  sumWs.getRow(1).font = { bold: true };
  sumWs.getRow(2).values = ['Total Income', { formula: `SUMIF(Entries!$B$2:$B$${last},"income",Entries!$F$2:$F$${last})` }];
  sumWs.getRow(3).values = ['Total Actual Expenses', { formula: `SUMIF(Entries!$B$2:$B$${last},"expense",Entries!$F$2:$F$${last})` }];
  sumWs.getRow(4).values = ['Book Cashflow Difference (not taxable profit)', { formula: 'B2-B3' }];
  for (let r = 2; r <= 4; r++) sumWs.getRow(r).getCell(2).numFmt = '$#,##0.00';
  sumWs.getRow(4).font = { bold: true };

  const cats = ['Vehicle', 'Travel', 'Meals', 'Parking', 'Tolls', 'Office', 'Supplies', 'Software', 'Contract Labor', 'Other'];
  sumWs.getRow(6).values = ['By Schedule C Organizing Label', 'Expenses ($)'];
  sumWs.getRow(6).font = { bold: true };
  cats.forEach((cat, i) => {
    const r = 7 + i;
    sumWs.getRow(r).values = [cat, { formula: `SUMIFS(Entries!$F$2:$F$${last},Entries!$B$2:$B$${last},"expense",Entries!$C$2:$C$${last},"${cat}")` }];
    sumWs.getRow(r).getCell(2).numFmt = '$#,##0.00';
  });

  addRatesSheet(wb);
  addNotesSheet(wb, options.title ?? 'Small Business Income & Expense Tracker — Mileage & Expense Studio');
  return wb.xlsx.writeBuffer();
}

export async function buildClaimFormWorkbook(options: {
  company?: string;
  employee?: string;
  department?: string;
  period?: string;
  signDate?: string;
  attachments?: string;
  trips: TripRecord[];
  companyRate?: number;
  approvedCents?: number | null;
  netPaidCents?: number;
  blankRows?: number;
}): Promise<ArrayBuffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Mileage & Expense Studio';
  const ws = wb.addWorksheet('Reimbursement Claim');
  ws.columns = [
    { width: 16 },
    { width: 20 },
    { width: 34 },
    { width: 14 },
    { width: 16 },
    { width: 16 },
    { width: 16 },
  ];
  ws.mergeCells('A1:G1');
  ws.getCell('A1').value = 'Employee Mileage Reimbursement Form';
  ws.getCell('A1').font = { bold: true, size: 15, color: { argb: 'FF163A2B' } };

  ws.getRow(3).values = ['Company', safeText(options.company), '', 'Employee', safeText(options.employee)];
  ws.getRow(4).values = ['Department', safeText(options.department), '', 'Period', safeText(options.period)];
  ws.getRow(5).values = ['Signature Date', safeText(options.signDate), '', 'Attachments', safeText(options.attachments)];
  ws.getRow(3).getCell(1).font = { bold: true };
  ws.getRow(3).getCell(4).font = { bold: true };
  ws.getRow(4).getCell(1).font = { bold: true };
  ws.getRow(4).getCell(4).font = { bold: true };
  ws.getRow(5).getCell(1).font = { bold: true };
  ws.getRow(5).getCell(4).font = { bold: true };

  ws.getRow(7).values = ['Date', 'Vehicle', 'Route / Business Purpose', 'Miles', 'Rate ($/mi)', 'Parking ($)', 'Claimed ($)'];
  ws.getRow(7).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  ws.getRow(7).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF163A2B' } };

  const count = Math.max(options.trips.length, options.blankRows ?? 0);
  const rate = options.companyRate ?? 0.5;
  for (let i = 0; i < count; i++) {
    const r = 8 + i;
    const t = options.trips[i];
    if (t) {
      const calc = calculateTrip({
        incurredDate: t.incurredDate,
        purpose: t.purpose,
        inputMode: t.inputMode,
        miles: t.inputMode === 'odometer' ? undefined : t.miles100 / 100,
        roundTrip: t.roundTrip,
        odometerStart: t.odometerStart100 !== null && t.odometerStart100 !== undefined ? t.odometerStart100 / 100 : undefined,
        odometerEnd: t.odometerEnd100 !== null && t.odometerEnd100 !== undefined ? t.odometerEnd100 / 100 : undefined,
        companyRateDollarsPerMile: rate,
        parkingTollsCents: t.parkingTollsCents,
      });
      ws.getRow(r).values = [
        safeText(t.incurredDate),
        safeText(t.vehicleId),
        safeText(t.route),
        calc.errors.length ? null : calc.effectiveMiles100 / 100,
        rate,
        calc.errors.length ? 0 : t.parkingTollsCents / 100,
        { formula: `IF(D${r}="","",ROUND(D${r}*E${r},2)+IF(F${r}="",0,F${r}))` },
      ];
    } else {
      ws.getRow(r).getCell(5).value = rate;
      ws.getRow(r).getCell(7).value = { formula: `IF(D${r}="","",ROUND(D${r}*E${r},2)+IF(F${r}="",0,F${r}))` };
    }
    ws.getRow(r).getCell(4).numFmt = '0.00';
    ws.getRow(r).getCell(5).numFmt = '$0.0000';
    ws.getRow(r).getCell(6).numFmt = '$#,##0.00';
    ws.getRow(r).getCell(7).numFmt = '$#,##0.00';
  }
  const last = Math.max(8, 7 + count);
  const tr = last + 1;
  ws.getRow(tr).values = ['', '', 'Claimed Amount (A)', { formula: `SUM(D8:D${last})` }, '', { formula: `SUM(F8:F${last})` }, { formula: `SUM(G8:G${last})` }];
  ws.getRow(tr).font = { bold: true };
  ws.getRow(tr).getCell(4).numFmt = '0.00';
  ws.getRow(tr).getCell(6).numFmt = '$#,##0.00';
  ws.getRow(tr).getCell(7).numFmt = '$#,##0.00';

  ws.getRow(tr + 2).values = ['Approved Amount (B)', options.approvedCents !== undefined && options.approvedCents !== null ? options.approvedCents / 100 : 'Pending review'];
  if (options.approvedCents !== undefined && options.approvedCents !== null) {
    ws.getRow(tr + 2).getCell(2).numFmt = '$#,##0.00';
  }
  ws.getRow(tr + 3).values = ['Net Paid (N)', (options.netPaidCents ?? 0) / 100];
  ws.getRow(tr + 3).getCell(2).numFmt = '$#,##0.00';
  ws.getRow(tr + 5).values = ['Employee Signature: _____________________', '', 'Date: ____________', '', 'Approver Signature: _____________________', '', 'Date: ____________'];

  addRatesSheet(wb);
  addNotesSheet(wb, 'Employee Mileage Reimbursement Form — Mileage & Expense Studio');
  return wb.xlsx.writeBuffer();
}

export async function buildPettyCashWorkbook(
  openingFundCents: number,
  entries: PettyCashEntry[],
  options: { custodian?: string; blankRows?: number } = {}
): Promise<ArrayBuffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Mileage & Expense Studio';
  const ws = wb.addWorksheet('Petty Cash Log');
  ws.columns = [
    { header: 'Date (YYYY-MM-DD)', width: 18 },
    { header: 'Voucher #', width: 14 },
    { header: 'Payee', width: 22 },
    { header: 'Category', width: 20 },
    { header: 'Description', width: 32 },
    { header: 'Receipt (Yes/No)', width: 16 },
    { header: 'Cash In ($)', width: 14 },
    { header: 'Cash Out ($)', width: 14 },
    { header: 'Running Balance ($)', width: 18 },
  ];
  ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF163A2B' } };
  ws.views = [{ state: 'frozen', ySplit: 1 }];

  // Row 2: Opening Imprest Fund
  ws.getRow(2).values = ['', 'OPENING', safeText(options.custodian || 'Custodian'), 'Imprest Fund', 'Opening fund balance', 'N/A', openingFundCents / 100, 0, openingFundCents / 100];
  ws.getRow(2).font = { bold: true };
  ws.getRow(2).getCell(7).numFmt = '$#,##0.00';
  ws.getRow(2).getCell(8).numFmt = '$#,##0.00';
  ws.getRow(2).getCell(9).numFmt = '$#,##0.00';

  const count = Math.max(entries.length, options.blankRows ?? 0);
  for (let i = 0; i < count; i++) {
    const r = 3 + i;
    const e = entries[i];
    if (e) {
      ws.getRow(r).values = [
        safeText(e.date),
        safeText(e.voucherNo),
        safeText(e.payee),
        safeText(e.category),
        safeText(e.description),
        e.receiptAttached ? 'Yes' : 'Missing',
        e.type === 'replenishment' ? e.amountCents / 100 : 0,
        e.type === 'disbursement' ? e.amountCents / 100 : 0,
        { formula: `IF(AND(G${r}="",H${r}=""),"",I${r - 1}+IF(G${r}="",0,G${r})-IF(H${r}="",0,H${r}))` },
      ];
    } else {
      ws.getRow(r).getCell(9).value = { formula: `IF(AND(G${r}="",H${r}=""),"",I${r - 1}+IF(G${r}="",0,G${r})-IF(H${r}="",0,H${r}))` };
    }
    ws.getRow(r).getCell(7).numFmt = '$#,##0.00';
    ws.getRow(r).getCell(8).numFmt = '$#,##0.00';
    ws.getRow(r).getCell(9).numFmt = '$#,##0.00';
  }
  const last = Math.max(3, 2 + count);
  const tr = last + 1;
  ws.getRow(tr).values = ['', '', '', '', 'TOTALS / ENDING BALANCE', '', { formula: `SUM(G2:G${last})` }, { formula: `SUM(H2:H${last})` }, { formula: `G${tr}-H${tr}` }];
  ws.getRow(tr).font = { bold: true };
  ws.getRow(tr).getCell(7).numFmt = '$#,##0.00';
  ws.getRow(tr).getCell(8).numFmt = '$#,##0.00';
  ws.getRow(tr).getCell(9).numFmt = '$#,##0.00';

  addNotesSheet(wb, 'Petty Cash Log Template — Mileage & Expense Studio');
  return wb.xlsx.writeBuffer();
}

export { triggerBinaryDownload } from './download';
