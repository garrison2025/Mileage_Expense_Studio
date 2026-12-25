import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ExcelJS from 'exceljs';
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const outDir = path.join(root, 'public', 'downloads');
const rates = JSON.parse(await fs.readFile(path.join(root, 'src', 'data', 'irs-rates.json'), 'utf8'));

await fs.mkdir(outDir, { recursive: true });

function addRatesAndNotes(wb, title) {
  const rs = wb.addWorksheet('IRS Rates');
  rs.columns = [
    { header: 'Period', width: 20 },
    { header: 'From', width: 14 },
    { header: 'To', width: 14 },
    { header: 'Business ($/mi)', width: 18 },
    { header: 'Medical/Moving ($/mi)', width: 22 },
    { header: 'Charity ($/mi)', width: 16 },
  ];
  rs.getRow(1).font = { bold: true };
  for (const p of rates.periods) {
    rs.addRow([p.label, p.from, p.to, p.ratesCentsPerMile.business / 100, p.ratesCentsPerMile.medical / 100, p.ratesCentsPerMile.charity / 100]);
  }
  const ns = wb.addWorksheet('Notes');
  ns.getColumn(1).width = 96;
  [
    title,
    `Rate table version: ${rates.version} (verified ${rates.verifiedDate})`,
    'Blank template for recordkeeping. Zero macros, zero external links.',
    'Edit inputs on the primary sheet; Summary formulas recalculate automatically in Excel and Google Sheets.',
    'Disclaimer: Recordkeeping helper only. Not tax advice, guaranteed refund, or audit protection.',
  ].forEach((t, i) => {
    const row = ns.addRow([t]);
    if (i === 0) row.font = { bold: true, size: 13 };
  });
}

// 1. irs-mileage-log-template.xlsx
{
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Mileage Log');
  ws.columns = [
    { header: 'Date (YYYY-MM-DD)', width: 18 },
    { header: 'Vehicle', width: 18 },
    { header: 'Route & Business Purpose', width: 38 },
    { header: 'Purpose (business/medical/charity/commute)', width: 24 },
    { header: 'Start Odo', width: 12 },
    { header: 'End Odo', width: 12 },
    { header: 'Miles', width: 12 },
    { header: 'Parking/Tolls ($)', width: 16 },
    { header: 'Rate ($/mi)', width: 14 },
    { header: 'IRS Estimate ($)', width: 16 },
  ];
  ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF163A2B' } };
  for (let r = 2; r <= 31; r++) {
    ws.getCell(`G${r}`).value = { formula: `IF(AND(E${r}<>"",F${r}<>""),F${r}-E${r},"")` };
    ws.getCell(`J${r}`).value = { formula: `IF(OR(G${r}="",I${r}=""),"",ROUND(G${r}*I${r},2))` };
    ws.getCell(`G${r}`).numFmt = '0.00';
    ws.getCell(`H${r}`).numFmt = '$#,##0.00';
    ws.getCell(`I${r}`).numFmt = '$0.0000';
    ws.getCell(`J${r}`).numFmt = '$#,##0.00';
  }
  ws.getRow(32).font = { bold: true };
  ws.getCell('C32').value = 'TOTAL';
  ws.getCell('G32').value = { formula: 'SUM(G2:G31)' };
  ws.getCell('H32').value = { formula: 'SUM(H2:H31)' };
  ws.getCell('J32').value = { formula: 'SUM(J2:J31)' };
  const sum = wb.addWorksheet('Summary');
  sum.addRow(['Category', 'Miles', 'IRS Estimate ($)']).font = { bold: true };
  ['business', 'medical', 'charity', 'commute'].forEach((c, i) => {
    const r = i + 2;
    sum.getRow(r).values = [
      c,
      { formula: `SUMIF('Mileage Log'!$D$2:$D$31,"${c}",'Mileage Log'!$G$2:$G$31)` },
      { formula: `SUMIF('Mileage Log'!$D$2:$D$31,"${c}",'Mileage Log'!$J$2:$J$31)` },
    ];
  });
  addRatesAndNotes(wb, 'Free IRS Mileage Log Template (Blank)');
  await wb.xlsx.writeFile(path.join(outDir, 'irs-mileage-log-template.xlsx'));
}

// 2. small-business-income-expense-tracker.xlsx
{
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Entries');
  ws.columns = [
    { header: 'Date (YYYY-MM-DD)', width: 18 },
    { header: 'Type (income/expense)', width: 20 },
    { header: 'Schedule C Label', width: 20 },
    { header: 'Description', width: 34 },
    { header: 'Vehicle', width: 18 },
    { header: 'Amount ($)', width: 15 },
    { header: 'Notes', width: 24 },
  ];
  ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF163A2B' } };
  for (let r = 2; r <= 41; r++) ws.getCell(`F${r}`).numFmt = '$#,##0.00';
  const sum = wb.addWorksheet('Summary');
  sum.columns = [{ width: 38 }, { width: 18 }];
  sum.getRow(1).values = ['Line Item', 'Amount ($)'];
  sum.getRow(1).font = { bold: true };
  sum.getRow(2).values = ['Total Income', { formula: 'SUMIF(Entries!$B$2:$B$41,"income",Entries!$F$2:$F$41)' }];
  sum.getRow(3).values = ['Total Actual Expenses', { formula: 'SUMIF(Entries!$B$2:$B$41,"expense",Entries!$F$2:$F$41)' }];
  sum.getRow(4).values = ['Book Cashflow Difference (not taxable profit)', { formula: 'B2-B3' }];
  sum.getRow(4).font = { bold: true };
  ['Vehicle', 'Travel', 'Meals', 'Parking', 'Tolls', 'Office', 'Supplies', 'Software', 'Contract Labor', 'Other'].forEach((cat, i) => {
    sum.getRow(6 + i).values = [cat, { formula: `SUMIFS(Entries!$F$2:$F$41,Entries!$B$2:$B$41,"expense",Entries!$C$2:$C$41,"${cat}")` }];
  });
  addRatesAndNotes(wb, 'Small Business Income & Expense Tracker (Blank)');
  await wb.xlsx.writeFile(path.join(outDir, 'small-business-income-expense-tracker.xlsx'));
}

// 3. trip-expense-report-template.xlsx
{
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Trip Expenses');
  ws.columns = [
    { header: 'Date', width: 15 },
    { header: 'Trip / Client', width: 26 },
    { header: 'Category', width: 18 },
    { header: 'Vendor / Description', width: 32 },
    { header: 'Payment Method', width: 18 },
    { header: 'Amount ($)', width: 15 },
    { header: 'Reimbursable (Yes/No)', width: 20 },
  ];
  ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF163A2B' } };
  ws.getCell('D32').value = 'TOTAL TRIP EXPENSES';
  ws.getCell('F32').value = { formula: 'SUM(F2:F31)' };
  ws.getCell('F32').numFmt = '$#,##0.00';
  ws.getRow(32).font = { bold: true };
  addRatesAndNotes(wb, 'Trip Expense Report Template (Blank)');
  await wb.xlsx.writeFile(path.join(outDir, 'trip-expense-report-template.xlsx'));
}

// 4. employee-mileage-reimbursement-form.xlsx
{
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Reimbursement Form');
  ws.columns = [{ width: 15 }, { width: 18 }, { width: 34 }, { width: 12 }, { width: 14 }, { width: 14 }, { width: 15 }];
  ws.mergeCells('A1:G1');
  ws.getCell('A1').value = 'Employee Mileage Reimbursement Form (Blank)';
  ws.getCell('A1').font = { bold: true, size: 15, color: { argb: 'FF163A2B' } };
  ws.getRow(3).values = ['Company:', '', '', 'Employee:', ''];
  ws.getRow(4).values = ['Department:', '', '', 'Period:', ''];
  ws.getRow(5).values = ['Signature Date:', '', '', 'Attachments:', ''];
  ws.getRow(7).values = ['Date', 'Vehicle', 'Route & Purpose', 'Miles', 'Rate ($/mi)', 'Parking ($)', 'Claimed ($)'];
  ws.getRow(7).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  ws.getRow(7).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF163A2B' } };
  for (let r = 8; r <= 27; r++) {
    ws.getCell(`G${r}`).value = { formula: `IF(D${r}="","",ROUND(D${r}*E${r},2)+IF(F${r}="",0,F${r}))` };
    ws.getCell(`G${r}`).numFmt = '$#,##0.00';
  }
  ws.getRow(28).values = ['', '', 'Claimed Amount (A)', { formula: 'SUM(D8:D27)' }, '', { formula: 'SUM(F8:F27)' }, { formula: 'SUM(G8:G27)' }];
  ws.getRow(28).font = { bold: true };
  ws.getRow(30).values = ['Employee Signature: ____________________', '', 'Date: __________', '', 'Approver Signature: ____________________', '', 'Date: __________'];
  addRatesAndNotes(wb, 'Employee Mileage Reimbursement Form (Blank)');
  await wb.xlsx.writeFile(path.join(outDir, 'employee-mileage-reimbursement-form.xlsx'));
}

// Helper for crisp blank printable PDFs (US Letter)
async function writeBlankPdf(filename, title, subtitle, columns, rows, withSignature) {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const page = pdf.addPage([612, 792]);
  const margin = 36;
  const w = 612 - margin * 2;
  const forest = rgb(0.086, 0.227, 0.169);
  const line = rgb(0.8, 0.76, 0.68);
  let y = 756;
  page.drawText(title, { x: margin, y: y - 14, size: 15, font: bold, color: forest });
  y -= 24;
  page.drawText(subtitle, { x: margin, y: y - 8, size: 8.5, font, color: rgb(0.32, 0.36, 0.33) });
  y -= 22;
  page.drawRectangle({ x: margin, y: y - 20, width: w, height: 20, color: rgb(0.95, 0.93, 0.88), borderColor: line, borderWidth: 0.75 });
  let cx = margin + 4;
  for (const [label, cw] of columns) {
    page.drawText(label, { x: cx, y: y - 13, size: 8, font: bold, color: forest });
    cx += cw;
  }
  y -= 20;
  for (let i = 0; i < rows; i++) {
    page.drawLine({ start: { x: margin, y: y - 20 }, end: { x: 612 - margin, y: y - 20 }, thickness: 0.5, color: line });
    y -= 20;
  }
  if (withSignature) {
    y -= 26;
    page.drawText('Employee Signature: ___________________________    Date: _____________', { x: margin, y, size: 9, font });
    y -= 24;
    page.drawText('Approver Signature: ___________________________    Date: _____________', { x: margin, y, size: 9, font });
  }
  page.drawText('Blank template for recordkeeping. Not tax advice or audit guarantee. Mileage & Expense Studio.', {
    x: margin,
    y: 28,
    size: 7.5,
    font,
    color: rgb(0.35, 0.39, 0.36),
  });
  await fs.writeFile(path.join(outDir, filename), await pdf.save());
}

// 5. irs-mileage-log-printable-blank.pdf
await writeBlankPdf(
  'irs-mileage-log-printable-blank.pdf',
  'Free IRS Mileage Log Template (Printable Blank)',
  'US Letter | Vehicle: ___________________   Tax Period: ____________   Start/End Odo: _______ / _______',
  [['Date', 68], ['Route / Destination', 174], ['Business Purpose', 132], ['Start', 42], ['End', 42], ['Miles', 42], ['Park', 40]],
  28,
  false
);

// 6. employee-mileage-reimbursement-form.pdf
await writeBlankPdf(
  'employee-mileage-reimbursement-form.pdf',
  'Employee Mileage Reimbursement Form (Printable Blank)',
  'Company: _____________________   Employee: _____________________   Dept: _____________   Period: ___________',
  [['Date', 68], ['Vehicle', 78], ['Route & Business Purpose', 180], ['Miles', 50], ['Rate', 50], ['Parking', 54], ['Claimed', 60]],
  22,
  true
);

// 7. small-business-income-expense-printable.pdf
await writeBlankPdf(
  'small-business-income-expense-printable.pdf',
  'Small Business Income & Expense Sheet (Printable Blank)',
  'Book cashflow tracking sheet (not a tax return). Organize by Schedule C labels.',
  [['Date', 68], ['Type', 56], ['Schedule C Label', 100], ['Description / Vendor', 176], ['Vehicle', 68], ['Amount ($)', 72]],
  26,
  false
);

// 8. petty-cash-log-template.xlsx
{
  const wb = new ExcelJS.Workbook();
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
  ws.getRow(2).values = ['', 'OPENING', 'Custodian', 'Imprest Fund', 'Opening cash balance', 'N/A', 250, 0, 250];
  ws.getRow(2).font = { bold: true };
  ws.getRow(2).getCell(7).numFmt = '$#,##0.00';
  ws.getRow(2).getCell(8).numFmt = '$#,##0.00';
  ws.getRow(2).getCell(9).numFmt = '$#,##0.00';
  for (let r = 3; r <= 32; r++) {
    ws.getCell(`I${r}`).value = { formula: `IF(AND(G${r}="",H${r}=""),"",I${r - 1}+IF(G${r}="",0,G${r})-IF(H${r}="",0,H${r}))` };
    ws.getCell(`G${r}`).numFmt = '$#,##0.00';
    ws.getCell(`H${r}`).numFmt = '$#,##0.00';
    ws.getCell(`I${r}`).numFmt = '$#,##0.00';
  }
  ws.getRow(33).values = ['', '', '', '', 'TOTALS / ENDING BALANCE', '', { formula: 'SUM(G2:G32)' }, { formula: 'SUM(H2:H32)' }, { formula: 'G33-H33' }];
  ws.getRow(33).font = { bold: true };
  ws.getRow(33).getCell(7).numFmt = '$#,##0.00';
  ws.getRow(33).getCell(8).numFmt = '$#,##0.00';
  ws.getRow(33).getCell(9).numFmt = '$#,##0.00';
  addRatesAndNotes(wb, 'Petty Cash Log Template (Blank)');
  await wb.xlsx.writeFile(path.join(outDir, 'petty-cash-log-template.xlsx'));
}

// 9. petty-cash-log-template.pdf
await writeBlankPdf(
  'petty-cash-log-template.pdf',
  'Petty Cash Log Template (Printable Blank)',
  'Custodian: ___________________   Opening Fund: $_________   Period: ____________   Box #: ______',
  [['Date', 62], ['Voucher', 50], ['Payee & Description', 208], ['Rcpt', 34], ['In ($)', 60], ['Out ($)', 60], ['Balance', 66]],
  24,
  true
);

console.log('Generated all 9 static blank templates in public/downloads/');
