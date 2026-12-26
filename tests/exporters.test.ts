import ExcelJS from 'exceljs';
import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { exportAnnualVehicleReportCsv, exportExpenseTrackerCsv, exportMileageLogCsv, UTF8_BOM } from '../src/core/exporters/csv';
import { buildExpensePdf, buildMileagePdf } from '../src/core/exporters/pdf';
import { buildClaimFormWorkbook, buildExpenseWorkbook, buildMileageLogWorkbook } from '../src/core/exporters/xlsx';
import type { TripRecord } from '../src/core/ledger';

const SAMPLE_TRIPS: TripRecord[] = [
  {
    tripId: 't1',
    vehicleId: 'Camry Hybrid',
    incurredDate: '2026-06-30',
    route: 'Downtown Office to Client A',
    purpose: 'business',
    inputMode: 'total',
    miles100: 10000,
    parkingTollsCents: 600,
    revision: 1,
  },
  {
    tripId: 't2',
    vehicleId: 'Camry Hybrid',
    incurredDate: '2026-07-01',
    route: '=SUM(A1:A2) evil formula',
    purpose: 'business',
    inputMode: 'total',
    miles100: 10000,
    parkingTollsCents: 0,
    revision: 1,
  },
];

describe('Exporters — CSV, XLSX (formulas), and PDF (US Letter / A4)', () => {
  it('CSV includes UTF-8 BOM, neutralizes formula injection, and preserves negative numbers', () => {
    const csv = exportMileageLogCsv(SAMPLE_TRIPS, { companyRate: 0.5, mpg: 25, gasPrice: 3.5 });
    expect(csv.startsWith(UTF8_BOM)).toBe(true);
    expect(csv).toContain("'=SUM(A1:A2) evil formula");
    expect(csv).toContain('72.50');
    expect(csv).toContain('76.00');

    const expCsv = exportExpenseTrackerCsv([
      { date: '2026-07-01', type: 'income', category: 'Other', description: 'Client payment', amountCents: 90000 },
      { date: '2026-07-02', type: 'expense', category: 'Supplies', description: '  +1+1 attack', amountCents: 25000 },
    ], 7600);
    expect(expCsv.startsWith(UTF8_BOM)).toBe(true);
    expect(expCsv).toContain("'\u0020\u0020+1+1 attack");
    expect(expCsv).toContain('-250.00'); // numeric negative preserved
    expect(expCsv).toContain('$650.00');
  });

  it('XLSX builds live formulas, neutralizes text formulas, and reads back cleanly', async () => {
    const buf = await buildMileageLogWorkbook(SAMPLE_TRIPS, { companyRate: 0.5 });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf);
    expect(wb.worksheets.map((s) => s.name)).toEqual(['Mileage Log', 'Summary', 'IRS Rates', 'Notes']);

    const ws = wb.getWorksheet('Mileage Log')!;
    expect(ws.getCell('C3').value).toBe("'=SUM(A1:A2) evil formula");
    expect((ws.getCell('H2').value as { formula?: string }).formula).toContain('ROUND');
    expect((ws.getCell('E4').value as { formula?: string }).formula).toBe('SUM(E2:E3)');
    expect(ws.getCell('I2').value).toBe(0.725);
    expect(ws.getCell('I3').value).toBe(0.76);

    const expBuf = await buildExpenseWorkbook([
      { date: '2026-07-01', type: 'income', category: 'Other', description: 'Consulting', amountCents: 90000 },
      { date: '2026-07-02', type: 'expense', category: 'Travel', description: 'Hotel', amountCents: 25000 },
    ]);
    const expWb = new ExcelJS.Workbook();
    await expWb.xlsx.load(expBuf);
    const sumWs = expWb.getWorksheet('Summary')!;
    expect((sumWs.getCell('B4').value as { formula?: string }).formula).toBe('B2-B3');

    const claimBuf = await buildClaimFormWorkbook({
      company: 'Acme Corp',
      employee: 'Jordan Lee',
      trips: SAMPLE_TRIPS,
      companyRate: 0.5,
      approvedCents: 10600,
      netPaidCents: 5000,
    });
    const claimWb = new ExcelJS.Workbook();
    await claimWb.xlsx.load(claimBuf);
    expect(claimWb.getWorksheet('Reimbursement Claim')).toBeDefined();
  });

  it('PDF generates multi-page US Letter and A4 documents with repeating headers', async () => {
    const manyTrips: TripRecord[] = Array.from({ length: 55 }, (_, i) => ({
      tripId: `p-${i}`,
      vehicleId: 'Camry',
      incurredDate: '2026-07-01',
      route: `Client Stop #${i + 1}`,
      purpose: 'business',
      inputMode: 'total',
      miles100: 1000,
      parkingTollsCents: 100,
      revision: 1,
    }));

    const letterBytes = await buildMileagePdf({
      title: 'Mileage Log',
      paper: 'LETTER',
      trips: manyTrips,
      includeSignature: true,
    });
    const letterPdf = await PDFDocument.load(letterBytes);
    expect(letterPdf.getPageCount()).toBeGreaterThanOrEqual(2);
    expect(Math.round(letterPdf.getPage(0).getWidth())).toBe(612);
    expect(Math.round(letterPdf.getPage(0).getHeight())).toBe(792);

    const a4Bytes = await buildExpensePdf({
      title: 'Income and Expense Sheet',
      paper: 'A4',
      rows: [{ date: '2026-07-01', type: 'income', category: 'Other', description: 'Client', amountCents: 50000 }],
    });
    const a4Pdf = await PDFDocument.load(a4Bytes);
    expect(Math.round(a4Pdf.getPage(0).getWidth())).toBe(595);
    expect(Math.round(a4Pdf.getPage(0).getHeight())).toBe(842);
  });

  it('XLSX doubles round-trip one-way miles, skips odometer rollback rows, and PDF handles 6 metaFields cleanly', async () => {
    const edgeTrips: TripRecord[] = [
      {
        tripId: 'rt-1',
        vehicleId: 'Outback Work',
        incurredDate: '2026-07-10',
        route: 'Client site round trip',
        purpose: 'business',
        inputMode: 'oneway',
        miles100: 1250,
        roundTrip: true,
        parkingTollsCents: 600,
        revision: 1,
      },
      {
        tripId: 'bad-odo',
        vehicleId: 'Camry Hybrid',
        incurredDate: '2026-07-11',
        route: 'Invalid rollback',
        purpose: 'business',
        inputMode: 'odometer',
        miles100: 0,
        odometerStart100: 12000,
        odometerEnd100: 11000,
        parkingTollsCents: 0,
        revision: 1,
      },
    ];

    const logBuf = await buildMileageLogWorkbook(edgeTrips, { companyRate: 0.5 });
    const logWb = new ExcelJS.Workbook();
    await logWb.xlsx.load(logBuf);
    const logWs = logWb.getWorksheet('Mileage Log')!;
    expect(logWs.getCell('E2').value).toBe(25);
    expect(logWs.getCell('E3').value).toBeNull();

    const claimBuf = await buildClaimFormWorkbook({
      company: 'Acme Corp',
      employee: 'Jordan Lee',
      signDate: '2026-07-06',
      attachments: 'Parking receipt ($6.00), Mileage log export',
      trips: [edgeTrips[0]],
      companyRate: 0.5,
    });
    const claimWb = new ExcelJS.Workbook();
    await claimWb.xlsx.load(claimBuf);
    const claimWs = claimWb.getWorksheet('Reimbursement Claim')!;
    expect(claimWs.getCell('B5').value).toBe('2026-07-06');
    expect(claimWs.getCell('E5').value).toBe('Parking receipt ($6.00), Mileage log export');
    expect(claimWs.getCell('D8').value).toBe(25);

    const pdfBytes = await buildMileagePdf({
      title: 'Employee Mileage Reimbursement Form',
      trips: [edgeTrips[0]],
      companyRate: 0.5,
      includeSignature: true,
      metaFields: [
        ['Company', 'Acme Field Services'],
        ['Employee', 'Jordan Lee'],
        ['Department', 'Operations'],
        ['Period', '2026-06-01 to 2026-07-31'],
        ['Signature date', '2026-07-06'],
        ['Attachments', 'Parking receipts ($6.00), Toll statements, Mileage log export CSV/XLSX'],
      ],
    });
    const parsedPdf = await PDFDocument.load(pdfBytes);
    expect(parsedPdf.getPageCount()).toBe(1);
  });

  it('CSV and XLSX export formula-sanitized Client and Project columns, format Approved Amount (B), and paginate 6-line PDF summary + signature cleanly', async () => {
    const metaTrips: TripRecord[] = [
      {
        tripId: 'cp-1',
        vehicleId: 'Camry Hybrid',
        incurredDate: '2026-07-02',
        route: 'Client HQ',
        client: '=HYPERLINK("https://evil.example")',
        project: 'Q3 Audit',
        purpose: 'business',
        inputMode: 'total',
        miles100: 4000,
        parkingTollsCents: 0,
        revision: 1,
      },
    ];

    const csv = exportMileageLogCsv(metaTrips, { companyRate: 0.5 });
    const headerLine = csv.replace(UTF8_BOM, '').split('\r\n')[0];
    expect(headerLine.endsWith(',Client,Project')).toBe(true);
    expect(csv).toContain("'=HYPERLINK(");
    expect(csv).toContain('Q3 Audit');

    const logBuf = await buildMileageLogWorkbook(metaTrips, { companyRate: 0.5 });
    const logWb = new ExcelJS.Workbook();
    await logWb.xlsx.load(logBuf);
    const logWs = logWb.getWorksheet('Mileage Log')!;
    expect(logWs.getCell('K1').value).toBe('Client');
    expect(logWs.getCell('L1').value).toBe('Project');
    expect(logWs.getCell('K2').value).toBe("'=HYPERLINK(\"https://evil.example\")");
    expect(logWs.getCell('L2').value).toBe('Q3 Audit');
    expect((logWs.getCell('H2').value as { formula?: string }).formula).toContain('ROUND');
    expect((logWs.getCell('J2').value as { formula?: string }).formula).toContain('ROUND');

    const claimBuf = await buildClaimFormWorkbook({
      company: 'Acme Corp',
      employee: 'Jordan Lee',
      trips: metaTrips,
      companyRate: 0.5,
      approvedCents: 1850,
      netPaidCents: 1000,
    });
    const claimWb = new ExcelJS.Workbook();
    await claimWb.xlsx.load(claimBuf);
    const claimWs = claimWb.getWorksheet('Reimbursement Claim')!;
    // 1 trip at row 8 -> last = 8, tr = 9, Approved Amount (B) at row 11
    expect(claimWs.getCell('A11').value).toBe('Approved Amount (B)');
    expect(claimWs.getCell('B11').value).toBe(18.5);
    expect(claimWs.getCell('B11').numFmt).toBe('$#,##0.00');

    const pendingBuf = await buildClaimFormWorkbook({
      company: 'Acme Corp',
      employee: 'Jordan Lee',
      trips: metaTrips,
      companyRate: 0.5,
      approvedCents: null,
      netPaidCents: 0,
    });
    const pendingWb = new ExcelJS.Workbook();
    await pendingWb.xlsx.load(pendingBuf);
    const pendingWs = pendingWb.getWorksheet('Reimbursement Claim')!;
    expect(pendingWs.getCell('B11').value).toBe('Pending review');

    // Tightly filled page with 6 summary lines + signature block must cleanly overflow to a second page
    const tightTrips: TripRecord[] = Array.from({ length: 28 }, (_, i) => ({
      tripId: `tight-${i}`,
      vehicleId: 'Camry',
      incurredDate: '2026-07-01',
      route: `Tight Row #${i + 1}`,
      purpose: 'business',
      inputMode: 'total',
      miles100: 1000,
      parkingTollsCents: 0,
      revision: 1,
    }));
    const tightPdfBytes = await buildMileagePdf({
      title: 'Tight Signature Pagination Check',
      paper: 'LETTER',
      trips: tightTrips,
      includeSignature: true,
      summaryLines: [
        ['Line 1', '100.00 mi'],
        ['Line 2', '$50.00'],
        ['Line 3', '$76.00'],
        ['Line 4', '$14.00'],
        ['Line 5', '$0.00'],
        ['Line 6', '$50.00'],
      ],
    });
    const tightPdf = await PDFDocument.load(tightPdfBytes);
    expect(tightPdf.getPageCount()).toBeGreaterThanOrEqual(2);
  });

  it('exportAnnualVehicleReportCsv includes UTF-8 BOM and neutralizes formula injection in vehicle names', () => {
    const csv = exportAnnualVehicleReportCsv([
      {
        vehicleId: "=cmd|' /C calc'!A0",
        tripCount: 2,
        businessMiles100: 10000,
        medicalMiles100: 0,
        charityMiles100: 0,
        commuteMiles100: 0,
        personalMiles100: 0,
        recordedSubtotal100: 10000,
        businessSharePct: 100,
        odometerSpan100: 10000,
        unclassifiedGapMiles100: 0,
        irsEstimateCents: 7600,
      },
    ]);
    expect(csv.startsWith(UTF8_BOM)).toBe(true);
    expect(csv).toContain("'=cmd|' /C calc'!A0");
    expect(csv).toContain('76.00');
  });
});
