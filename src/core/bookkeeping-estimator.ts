import type { Cents } from './money';

export type BookkeepingServiceTier = 'diy_software' | 'assisted_bookkeeper' | 'full_service_firm';

export interface BookkeepingEstimateInput {
  monthlyTransactions: number;
  bankAndCardAccounts: number;
  serviceTier: BookkeepingServiceTier;
  includePayroll: boolean;
  payrollEmployees: number;
  accrualAccounting: boolean;
  catchUpMonths: number;
}

export interface BookkeepingEstimateResult {
  monthlyLowCents: Cents;
  monthlyMidCents: Cents;
  monthlyHighCents: Cents;
  annualMidCents: Cents;
  catchUpOneTimeMidCents: Cents;
  breakdown: Array<{ label: string; monthlyMidCents: Cents }>;
}

/**
 * Transparent US small-business bookkeeping market benchmark estimator (zero paid APIs).
 * Results are planning ranges only — not a vendor quote or accounting advice.
 */
export function estimateBookkeepingPrice(input: BookkeepingEstimateInput): BookkeepingEstimateResult {
  const tx = Math.max(0, Math.min(5000, Math.trunc(input.monthlyTransactions || 0)));
  const accts = Math.max(1, Math.min(30, Math.trunc(input.bankAndCardAccounts || 1)));
  const employees = input.includePayroll ? Math.max(1, Math.min(100, Math.trunc(input.payrollEmployees || 1))) : 0;
  const catchUpMonths = Math.max(0, Math.min(36, Math.trunc(input.catchUpMonths || 0)));

  const breakdown: Array<{ label: string; monthlyMidCents: Cents }> = [];

  if (input.serviceTier === 'diy_software') {
    const base = 3500; // ~$35/mo accounting software
    const extraTx = tx > 200 ? 3000 : 0;
    const payroll = input.includePayroll ? 4500 + employees * 600 : 0;
    breakdown.push({ label: 'Accounting software subscription', monthlyMidCents: base + extraTx });
    if (payroll > 0) breakdown.push({ label: `Self-service payroll (${employees} staff)`, monthlyMidCents: payroll });

    const mid = base + extraTx + payroll;
    const low = Math.round(mid * 0.75);
    const high = Math.round(mid * 1.35);
    const catchUpOneTimeMidCents = catchUpMonths * Math.round(mid * 0.5);
    return {
      monthlyLowCents: low,
      monthlyMidCents: mid,
      monthlyHighCents: high,
      annualMidCents: mid * 12,
      catchUpOneTimeMidCents,
      breakdown,
    };
  }

  const isFirm = input.serviceTier === 'full_service_firm';
  const baseRetainer = isFirm ? 35000 : 18500; // $350 vs $185 base
  const txBlocks = Math.max(0, Math.ceil((tx - 50) / 50));
  const txFee = txBlocks * (isFirm ? 6500 : 3500);
  const extraAccts = Math.max(0, accts - 2);
  const acctFee = extraAccts * (isFirm ? 4000 : 2500);
  const accrualFee = input.accrualAccounting ? (isFirm ? 15000 : 8500) : 0;
  const payrollFee = input.includePayroll ? (isFirm ? 10000 : 6500) + employees * 1000 : 0;

  breakdown.push({ label: isFirm ? 'Full-service monthly retainer' : 'Assisted bookkeeper base', monthlyMidCents: baseRetainer });
  if (txFee > 0) breakdown.push({ label: `Transaction volume (${tx}/mo)`, monthlyMidCents: txFee });
  if (acctFee > 0) breakdown.push({ label: `Additional bank/card reconciliations (+${extraAccts})`, monthlyMidCents: acctFee });
  if (accrualFee > 0) breakdown.push({ label: 'Accrual basis & AR/AP tracking', monthlyMidCents: accrualFee });
  if (payrollFee > 0) breakdown.push({ label: `Payroll coordination (${employees} staff)`, monthlyMidCents: payrollFee });

  const mid = baseRetainer + txFee + acctFee + accrualFee + payrollFee;
  const low = Math.round(mid * 0.8);
  const high = Math.round(mid * 1.25);
  // Cleanup/catch-up historically runs ~75% of monthly rate per backlog month
  const catchUpOneTimeMidCents = catchUpMonths * Math.round(mid * 0.75);

  return {
    monthlyLowCents: low,
    monthlyMidCents: mid,
    monthlyHighCents: high,
    annualMidCents: mid * 12,
    catchUpOneTimeMidCents,
    breakdown,
  };
}
