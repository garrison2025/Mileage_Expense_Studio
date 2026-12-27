/**
 * Exact fixed-point integer arithmetic and local-calendar date utilities.
 * Zero floating-point drift for USD cents, miles (0.01 precision), and rates (0.0001 $/mi).
 * Dates are strictly YYYY-MM-DD local calendar strings to avoid UTC timezone shifts.
 */

export type Cents = number; // integer USD cents (100 = $1.00)
export type Miles100 = number; // integer hundredths of a mile (100 = 1.00 mi)
export type RateCents100 = number; // integer hundredths of a cent per mile (7250 = 72.5 cents/mi)
export type RateDollars10000 = number; // integer ten-thousandths of a dollar per mile (7250 = $0.7250/mi)

export const HALF_UP_SCALE = 10_000;

export function roundHalfUpDiv(numerator: bigint | number, denominator: bigint | number): number {
  const num = typeof numerator === 'bigint' ? numerator : BigInt(Math.trunc(numerator));
  const den = typeof denominator === 'bigint' ? denominator : BigInt(Math.trunc(denominator));
  if (den <= 0n) {
    throw new Error('Denominator must be positive');
  }
  const neg = num < 0n;
  const abs = neg ? -num : num;
  const q = (abs + den / 2n) / den;
  return Number(neg ? -q : q);
}

/**
 * Parse a decimal string/number into an exact scaled integer without binary float artifacts.
 */
export function parseScaledDecimal(input: string | number, decimals: number): number {
  const raw = typeof input === 'number' ? String(input) : input.trim();
  if (!raw) throw new Error('Value is required');
  if (!/^-?\d+(\.\d+)?$/.test(raw)) {
    throw new Error(`Invalid decimal value: ${raw}`);
  }
  const neg = raw.startsWith('-');
  const unsigned = neg ? raw.slice(1) : raw;
  const [intPart, fracPart = ''] = unsigned.split('.');
  const padded = (fracPart + '0'.repeat(decimals + 1)).slice(0, decimals + 1);
  const kept = padded.slice(0, decimals);
  const nextDigit = Number(padded[decimals] ?? '0');
  let scaled = BigInt(intPart + kept);
  if (nextDigit >= 5) scaled += 1n;
  return Number(neg ? -scaled : scaled);
}

export function dollarsToCents(input: string | number): Cents {
  return parseScaledDecimal(input, 2);
}

export function milesToHundredths(input: string | number): Miles100 {
  return parseScaledDecimal(input, 2);
}

export function rateCentsToHundredths(input: string | number): RateCents100 {
  return parseScaledDecimal(input, 2);
}

export function rateDollarsToTenThousandths(input: string | number): RateDollars10000 {
  return parseScaledDecimal(input, 4);
}

export function formatCents(cents: Cents | null | undefined): string {
  if (cents === null || cents === undefined || !Number.isFinite(cents)) return 'Unavailable';
  const neg = cents < 0;
  const abs = Math.abs(Math.trunc(cents));
  const dollars = Math.floor(abs / 100);
  const rem = String(abs % 100).padStart(2, '0');
  return `${neg ? '-$' : '$'}${dollars.toLocaleString('en-US')}.${rem}`;
}

export function formatMiles(mi100: Miles100): string {
  const neg = mi100 < 0;
  const abs = Math.abs(Math.trunc(mi100));
  const whole = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, '0');
  return `${neg ? '-' : ''}${whole}.${frac}`;
}

export function formatRateCents(rateCents100: RateCents100): string {
  const cents = rateCents100 / 100;
  if (rateCents100 % 100 === 0) return `${cents.toFixed(0)}¢`;
  if (rateCents100 % 10 === 0) return `${cents.toFixed(1)}¢`;
  return `${cents.toFixed(2)}¢`;
}

export function isValidLocalDate(dateStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const [y, m, d] = dateStr.split('-').map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function compareLocalDates(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

export function hasExcessPrecision(input: string | number, maxDecimals: number): boolean {
  const raw = typeof input === 'number' ? String(input) : input.trim();
  const parts = raw.split('.');
  return parts.length === 2 && parts[1].length > maxDecimals;
}

/**
 * Largest Remainder (Hamilton) apportionment so positive share percentages always sum to 100.
 */
export function allocatePercentages(values: number[]): number[] {
  const safe = values.map((v) => (Number.isFinite(v) && v > 0 ? v : 0));
  const total = safe.reduce((s, v) => s + v, 0);
  if (total <= 0) return safe.map(() => 0);

  const raw = safe.map((v) => (v / total) * 100);
  const floors = raw.map((r) => Math.floor(r));
  let remainder = 100 - floors.reduce((s, f) => s + f, 0);

  const order = raw
    .map((r, i) => ({ i, frac: r - floors[i], val: safe[i] }))
    .sort((a, b) => (b.frac !== a.frac ? b.frac - a.frac : b.val - a.val));

  for (let k = 0; k < order.length && remainder > 0; k++) {
    if (order[k].val > 0) {
      floors[order[k].i] += 1;
      remainder -= 1;
    }
  }
  return floors;
}

export function localToday(date = new Date()): string {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
}
