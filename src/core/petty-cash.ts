import { sanitizeSpreadsheetText } from './ledger';
import { formatCents, type Cents } from './money';
import { UTF8_BOM } from './exporters/csv';

export interface PettyCashEntry {
  entryId: string;
  date: string;
  voucherNo: string;
  type: 'disbursement' | 'replenishment';
  payee: string;
  category: string;
  description: string;
  amountCents: Cents;
  receiptAttached: boolean;
}

export interface PettyCashRowWithBalance extends PettyCashEntry {
  runningBalanceCents: Cents;
}

export interface PettyCashSummary {
  openingFundCents: Cents;
  totalDisbursedCents: Cents;
  totalReplenishedCents: Cents;
  endingBalanceCents: Cents;
  replenishmentNeededCents: Cents;
  isNegative: boolean;
  missingReceiptCount: number;
  rows: PettyCashRowWithBalance[];
}

export const INITIAL_PETTY_CASH_FUND_CENTS = 25000; // $250.00 imprest fund

export const SAMPLE_PETTY_CASH_ENTRIES: PettyCashEntry[] = [
  {
    entryId: 'pc-1',
    date: '2026-07-02',
    voucherNo: 'PC-101',
    type: 'disbursement',
    payee: 'Postal Annex',
    category: 'Postage & Shipping',
    description: 'Certified mail for client contract',
    amountCents: 1450,
    receiptAttached: true,
  },
  {
    entryId: 'pc-2',
    date: '2026-07-05',
    voucherNo: 'PC-102',
    type: 'disbursement',
    payee: 'Office Depot',
    category: 'Office Supplies',
    description: 'Printer paper and folders',
    amountCents: 3280,
    receiptAttached: true,
  },
  {
    entryId: 'pc-3',
    date: '2026-07-08',
    voucherNo: 'PC-103',
    type: 'disbursement',
    payee: 'Downtown Garage',
    category: 'Parking & Courier',
    description: 'Courier parking validation',
    amountCents: 1200,
    receiptAttached: false,
  },
];

/**
 * Compute the next strictly increasing PC-NNN voucher number based on existing entries.
 */
export function getNextPettyCashVoucherNo(entries: PettyCashEntry[]): string {
  let maxNum = 100;
  for (const e of entries) {
    const m = /^PC-(\d+)$/i.exec(e.voucherNo.trim());
    if (m) {
      const n = Number(m[1]);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }
  return `PC-${maxNum + 1}`;
}

/**
 * Compute exact integer-cent imprest petty cash ledger running balances.
 */
export function calculatePettyCashLedger(
  openingFundCents: Cents,
  entries: PettyCashEntry[]
): PettyCashSummary {
  const ordered = [...entries].sort((a, b) => a.date.localeCompare(b.date) || a.voucherNo.localeCompare(b.voucherNo));
  let running = Math.max(0, Math.trunc(openingFundCents));
  let totalDisbursedCents = 0;
  let totalReplenishedCents = 0;
  let missingReceiptCount = 0;

  const rows: PettyCashRowWithBalance[] = ordered.map((e) => {
    const amt = Math.max(0, Math.trunc(e.amountCents));
    if (e.type === 'disbursement') {
      totalDisbursedCents += amt;
      running -= amt;
      if (!e.receiptAttached) missingReceiptCount++;
    } else {
      totalReplenishedCents += amt;
      running += amt;
    }
    return { ...e, amountCents: amt, runningBalanceCents: running };
  });

  const replenishmentNeededCents = Math.max(0, openingFundCents - running);
  return {
    openingFundCents,
    totalDisbursedCents,
    totalReplenishedCents,
    endingBalanceCents: running,
    replenishmentNeededCents,
    isNegative: running < 0,
    missingReceiptCount,
    rows,
  };
}

function csvCell(val: string): string {
  const safe = sanitizeSpreadsheetText(val);
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function exportPettyCashCsv(summary: PettyCashSummary): string {
  const header = ['Date', 'Voucher #', 'Type', 'Payee', 'Category', 'Description', 'Receipt', 'Cash In ($)', 'Cash Out ($)', 'Running Balance ($)'].join(',');
  const openingRow = ['', 'OPENING', 'opening', 'Custodian Fund', '', 'Opening imprest balance', 'N/A', (summary.openingFundCents / 100).toFixed(2), '0.00', (summary.openingFundCents / 100).toFixed(2)].join(',');
  const lines = summary.rows.map((r) =>
    [
      r.date,
      csvCell(r.voucherNo),
      r.type,
      csvCell(r.payee),
      csvCell(r.category),
      csvCell(r.description),
      r.receiptAttached ? 'Yes' : 'Missing',
      r.type === 'replenishment' ? (r.amountCents / 100).toFixed(2) : '0.00',
      r.type === 'disbursement' ? (r.amountCents / 100).toFixed(2) : '0.00',
      (r.runningBalanceCents / 100).toFixed(2),
    ].join(',')
  );
  const footer = `# Ending Balance: ${formatCents(summary.endingBalanceCents)} | Replenishment to restore fund: ${formatCents(summary.replenishmentNeededCents)}`;
  return `${UTF8_BOM}${header}\r\n${openingRow}\r\n${lines.join('\r\n')}\r\n${footer}\r\n`;
}
