import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';
import type { TripRecord } from '../ledger';
import { calculateTrip } from '../calculator';
import { formatCents, formatMiles } from '../money';
import type { IncomeExpenseCsvRow } from './csv';
import type { PettyCashSummary } from '../petty-cash';

export type PaperSize = 'LETTER' | 'A4';

const PAPER_DIMS: Record<PaperSize, [number, number]> = {
  LETTER: [612, 792],
  A4: [595.28, 841.89],
};

function sanitizePdfText(input: string): string {
  // Standard Helvetica supports WinAnsi; replace common arrow/non-ASCII symbols safely
  return input
    .replace(/→/g, '->')
    .replace(/×/g, 'x')
    .replace(/¢/g, 'c')
    .replace(/[–—]/g, '-')
    .replace(/[^\x20-\x7E]/g, '?');
}

export async function buildMileagePdf(options: {
  title: string;
  subtitle?: string;
  paper?: PaperSize;
  trips: TripRecord[];
  companyRate?: number;
  blankRows?: number;
  includeSignature?: boolean;
  metaFields?: Array<[string, string]>;
  summaryLines?: Array<[string, string]>;
}): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const [width, height] = PAPER_DIMS[options.paper ?? 'LETTER'];
  const margin = 36;
  const contentWidth = width - margin * 2;
  const forest = rgb(0.086, 0.227, 0.169);
  const ink = rgb(0.11, 0.16, 0.13);
  const muted = rgb(0.32, 0.36, 0.33);
  const line = rgb(0.84, 0.80, 0.72);
  const headBg = rgb(0.95, 0.93, 0.88);

  const cols = [
    { label: 'Date', w: 68 },
    { label: 'Vehicle', w: 80 },
    { label: 'Route / Business Purpose', w: contentWidth - 324 },
    { label: 'Purpose', w: 54 },
    { label: 'Miles', w: 46 },
    { label: 'Parking', w: 50 },
    { label: 'Amount', w: 56 },
  ];
  const rowH = 19;
  const totalRows = Math.max(options.trips.length, options.blankRows ?? 0);

  let page = pdf.addPage([width, height]);
  let y = height - margin;

  const drawHeader = (isFirst: boolean) => {
    page.drawText(sanitizePdfText(options.title), { x: margin, y: y - 14, size: isFirst ? 16 : 12, font: fontBold, color: forest });
    y -= isFirst ? 22 : 18;
    if (isFirst && options.subtitle) {
      page.drawText(sanitizePdfText(options.subtitle), { x: margin, y: y - 9, size: 8.5, font, color: muted });
      y -= 16;
    }
    if (isFirst && options.metaFields && options.metaFields.length > 0) {
      let colIdx = 0;
      const halfWidth = contentWidth / 2;
      for (const [k, v] of options.metaFields) {
        const text = sanitizePdfText(`${k}: ${v}`);
        const isLong = text.length > 36;
        if (isLong) {
          if (colIdx === 1) {
            y -= 13;
            colIdx = 0;
          }
          page.drawText(text.slice(0, 95), { x: margin, y: y - 8, size: 8.5, font, color: ink });
          y -= 13;
        } else {
          page.drawText(text, { x: margin + colIdx * halfWidth, y: y - 8, size: 8.5, font, color: ink });
          if (colIdx === 1) {
            y -= 13;
            colIdx = 0;
          } else {
            colIdx = 1;
          }
        }
      }
      if (colIdx === 1) y -= 13;
      y -= 8;
    }
    // Table header (repeats on every page)
    page.drawRectangle({ x: margin, y: y - rowH, width: contentWidth, height: rowH, color: headBg, borderColor: line, borderWidth: 0.75 });
    let cx = margin + 4;
    for (const c of cols) {
      page.drawText(c.label, { x: cx, y: y - 13, size: 7.5, font: fontBold, color: forest });
      cx += c.w;
    }
    y -= rowH;
  };

  drawHeader(true);

  let empTotalCents = 0;
  let irsTotalCents = 0;
  let milesTotal100 = 0;

  for (let i = 0; i < totalRows; i++) {
    if (y - rowH < margin + 48) {
      page = pdf.addPage([width, height]);
      y = height - margin;
      drawHeader(false);
    }

    page.drawLine({ start: { x: margin, y: y - rowH }, end: { x: width - margin, y: y - rowH }, thickness: 0.5, color: line });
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
        companyRateDollarsPerMile: options.companyRate ?? 0.5,
        parkingTollsCents: t.parkingTollsCents,
      });
      if (!calc.errors.length) {
        milesTotal100 += calc.effectiveMiles100;
        empTotalCents += calc.employer.totalCents ?? 0;
        irsTotalCents += calc.irs.cents ?? 0;
      }
      const vals = [
        t.incurredDate,
        t.vehicleId.slice(0, 14),
        t.route.slice(0, 42),
        t.purpose,
        calc.errors.length ? 'ERR' : formatMiles(calc.effectiveMiles100),
        formatCents(t.parkingTollsCents),
        calc.errors.length ? 'ERR' : formatCents(calc.employer.totalCents),
      ];
      let cx = margin + 4;
      vals.forEach((v, ci) => {
        page.drawText(sanitizePdfText(v), { x: cx, y: y - 13, size: 7.5, font, color: ink });
        cx += cols[ci].w;
      });
    }
    y -= rowH;
  }

  // Totals / summary + atomic signature block (never split across pages)
  const summaryLines = options.summaryLines ?? [
    ['Total Miles', formatMiles(milesTotal100)],
    ['Employer Claim Total (A)', formatCents(empTotalCents)],
    ['IRS Mileage Estimate (separate)', formatCents(irsTotalCents)],
  ];
  const neededHeight = 44 + summaryLines.length * 14 + (options.includeSignature ? 48 : 0);
  if (y - neededHeight < margin) {
    page = pdf.addPage([width, height]);
    y = height - margin;
  }

  y -= 12;
  for (const [k, v] of summaryLines) {
    page.drawText(sanitizePdfText(`${k}: ${v}`), { x: margin, y: y - 10, size: 9, font: fontBold, color: forest });
    y -= 14;
  }

  if (options.includeSignature) {
    y -= 18;
    page.drawText('Employee Signature: _______________________________     Date: _______________', {
      x: margin,
      y: y - 10,
      size: 9,
      font,
      color: ink,
    });
    y -= 26;
    page.drawText('Approver Signature: _______________________________     Date: _______________', {
      x: margin,
      y: y - 10,
      size: 9,
      font,
      color: ink,
    });
  }

  y -= 20;
  page.drawText(
    'Recordkeeping helper only. Not tax advice, audit guarantee, or online employer approval. Per-trip half-up rounding to $0.01.',
    { x: margin, y: Math.max(margin, y - 6), size: 7, font, color: muted }
  );

  return pdf.save();
}

export async function buildExpensePdf(options: {
  title: string;
  paper?: PaperSize;
  rows: IncomeExpenseCsvRow[];
  blankRows?: number;
}): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const [width, height] = PAPER_DIMS[options.paper ?? 'LETTER'];
  const margin = 36;
  const contentWidth = width - margin * 2;
  const forest = rgb(0.086, 0.227, 0.169);
  const ink = rgb(0.11, 0.16, 0.13);
  const line = rgb(0.84, 0.80, 0.72);
  const headBg = rgb(0.95, 0.93, 0.88);
  const rowH = 19;

  let page = pdf.addPage([width, height]);
  let y = height - margin;

  const drawHead = () => {
    page.drawText(sanitizePdfText(options.title), { x: margin, y: y - 14, size: 15, font: fontBold, color: forest });
    y -= 26;
    page.drawRectangle({ x: margin, y: y - rowH, width: contentWidth, height: rowH, color: headBg, borderColor: line, borderWidth: 0.75 });
    const cols = [
      ['Date', 68],
      ['Type', 52],
      ['Label', 84],
      ['Description', contentWidth - 280],
      ['Amount', 76],
    ] as const;
    let cx = margin + 4;
    for (const [label, w] of cols) {
      page.drawText(label, { x: cx, y: y - 13, size: 8, font: fontBold, color: forest });
      cx += w;
    }
    y -= rowH;
    return cols;
  };

  let cols = drawHead();
  const total = Math.max(options.rows.length, options.blankRows ?? 0);
  let inc = 0;
  let exp = 0;
  for (let i = 0; i < total; i++) {
    if (y - rowH < margin + 44) {
      page = pdf.addPage([width, height]);
      y = height - margin;
      cols = drawHead();
    }
    page.drawLine({ start: { x: margin, y: y - rowH }, end: { x: width - margin, y: y - rowH }, thickness: 0.5, color: line });
    const item = options.rows[i];
    if (item) {
      if (item.type === 'income') inc += item.amountCents;
      else exp += item.amountCents;
      const vals = [item.date, item.type, item.category, item.description.slice(0, 42), formatCents(item.amountCents)];
      let cx = margin + 4;
      vals.forEach((v, ci) => {
        page.drawText(sanitizePdfText(v), { x: cx, y: y - 13, size: 7.5, font, color: ink });
        cx += cols[ci][1];
      });
    }
    y -= rowH;
  }

  y -= 16;
  page.drawText(
    `Income: ${formatCents(inc)}   Actual Expenses: ${formatCents(exp)}   Book Cashflow Difference (not taxable profit): ${formatCents(inc - exp)}`,
    { x: margin, y: Math.max(margin, y), size: 8.5, font: fontBold, color: forest }
  );
  return pdf.save();
}

export async function buildPettyCashPdf(options: {
  title: string;
  custodian?: string;
  paper?: PaperSize;
  summary: PettyCashSummary;
}): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const [width, height] = PAPER_DIMS[options.paper ?? 'LETTER'];
  const margin = 36;
  const contentWidth = width - margin * 2;
  const forest = rgb(0.086, 0.227, 0.169);
  const ink = rgb(0.11, 0.16, 0.13);
  const line = rgb(0.84, 0.80, 0.72);
  const headBg = rgb(0.95, 0.93, 0.88);
  const rowH = 19;

  let page = pdf.addPage([width, height]);
  let y = height - margin;
  const cols = [
    ['Date', 62],
    ['Voucher', 52],
    ['Payee', 92],
    ['Description', contentWidth - 366],
    ['In', 50],
    ['Out', 50],
    ['Balance', 60],
  ] as const;

  const drawHead = (first: boolean) => {
    page.drawText(sanitizePdfText(options.title), { x: margin, y: y - 14, size: first ? 15 : 12, font: fontBold, color: forest });
    y -= first ? 22 : 18;
    if (first) {
      page.drawText(
        sanitizePdfText(`Custodian: ${options.custodian || 'Office Custodian'}   Opening Fund: ${formatCents(options.summary.openingFundCents)}`),
        { x: margin, y: y - 8, size: 8.5, font, color: ink }
      );
      y -= 18;
    }
    page.drawRectangle({ x: margin, y: y - rowH, width: contentWidth, height: rowH, color: headBg, borderColor: line, borderWidth: 0.75 });
    let cx = margin + 4;
    for (const [label, w] of cols) {
      page.drawText(label, { x: cx, y: y - 13, size: 7.5, font: fontBold, color: forest });
      cx += w;
    }
    y -= rowH;
  };

  drawHead(true);
  for (const r of options.summary.rows) {
    if (y - rowH < margin + 68) {
      page = pdf.addPage([width, height]);
      y = height - margin;
      drawHead(false);
    }
    page.drawLine({ start: { x: margin, y: y - rowH }, end: { x: width - margin, y: y - rowH }, thickness: 0.5, color: line });
    const vals = [
      r.date,
      r.voucherNo.slice(0, 10),
      r.payee.slice(0, 18),
      r.description.slice(0, 34),
      r.type === 'replenishment' ? formatCents(r.amountCents) : '-',
      r.type === 'disbursement' ? formatCents(r.amountCents) : '-',
      formatCents(r.runningBalanceCents),
    ];
    let cx = margin + 4;
    vals.forEach((v, ci) => {
      page.drawText(sanitizePdfText(v), { x: cx, y: y - 13, size: 7.5, font, color: ink });
      cx += cols[ci][1];
    });
    y -= rowH;
  }

  y -= 16;
  page.drawText(
    sanitizePdfText(`Ending Balance: ${formatCents(options.summary.endingBalanceCents)}   Total Disbursed: ${formatCents(options.summary.totalDisbursedCents)}   Replenishment Needed: ${formatCents(options.summary.replenishmentNeededCents)}`),
    { x: margin, y: Math.max(margin + 36, y), size: 8.5, font: fontBold, color: forest }
  );
  y -= 24;
  page.drawText('Custodian Signature: ___________________________   Reviewer Signature: ___________________________', {
    x: margin,
    y: Math.max(margin + 12, y),
    size: 8.5,
    font,
    color: ink,
  });
  return pdf.save();
}
