import React, { useMemo, useState } from 'react';
import { estimateBookkeepingPrice, type BookkeepingServiceTier } from '../core/bookkeeping-estimator';
import { formatCents } from '../core/money';
import { useAnimatedCents } from './useAnimatedCents';

export default function BookkeepingCalculator() {
  const [monthlyTransactions, setMonthlyTransactions] = useState('120');
  const [bankAndCardAccounts, setBankAndCardAccounts] = useState('3');
  const [serviceTier, setServiceTier] = useState<BookkeepingServiceTier>('assisted_bookkeeper');
  const [includePayroll, setIncludePayroll] = useState(false);
  const [payrollEmployees, setPayrollEmployees] = useState('3');
  const [accrualAccounting, setAccrualAccounting] = useState(false);
  const [catchUpMonths, setCatchUpMonths] = useState('0');

  const estimate = useMemo(
    () =>
      estimateBookkeepingPrice({
        monthlyTransactions: Number(monthlyTransactions) || 0,
        bankAndCardAccounts: Number(bankAndCardAccounts) || 1,
        serviceTier,
        includePayroll,
        payrollEmployees: Number(payrollEmployees) || 1,
        accrualAccounting,
        catchUpMonths: Number(catchUpMonths) || 0,
      }),
    [monthlyTransactions, bankAndCardAccounts, serviceTier, includePayroll, payrollEmployees, accrualAccounting, catchUpMonths]
  );

  const animLow = useAnimatedCents(estimate.monthlyLowCents);
  const animHigh = useAnimatedCents(estimate.monthlyHighCents);
  const animMid = useAnimatedCents(estimate.monthlyMidCents);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      <div className="exp-grid">
        <div className="panel">
          <div className="panel-top"><strong>Business bookkeeping workload</strong></div>
          <div className="panel-body" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '14px' }}>
            <label className="cf">
              Service model
              <div className="input-unit">
                <select value={serviceTier} onChange={(e) => setServiceTier(e.target.value as BookkeepingServiceTier)}>
                  <option value="diy_software">DIY Accounting Software</option>
                  <option value="assisted_bookkeeper">Assisted / Virtual Bookkeeper</option>
                  <option value="full_service_firm">Full-Service Accounting Firm</option>
                </select>
              </div>
            </label>
            <label className="cf">
              Monthly transactions
              <div className="input-unit">
                <input type="number" min="10" max="5000" step="10" value={monthlyTransactions} onChange={(e) => setMonthlyTransactions(e.target.value)} className="tnum" />
                <span className="unit-suffix">/mo</span>
              </div>
            </label>
            <label className="cf">
              Bank &amp; credit accounts
              <div className="input-unit">
                <input type="number" min="1" max="30" value={bankAndCardAccounts} onChange={(e) => setBankAndCardAccounts(e.target.value)} className="tnum" />
                <span className="unit-suffix">accts</span>
              </div>
            </label>
            <label className="cf">
              Catch-up / cleanup backlog
              <div className="input-unit">
                <input type="number" min="0" max="36" value={catchUpMonths} onChange={(e) => setCatchUpMonths(e.target.value)} className="tnum" />
                <span className="unit-suffix">months</span>
              </div>
            </label>
            <div style={{ gridColumn: '1 / -1', display: 'flex', gap: '18px', flexWrap: 'wrap', paddingTop: '6px' }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '7px', fontWeight: 600, fontSize: 'var(--t-sm)' }}>
                <input type="checkbox" checked={accrualAccounting} onChange={(e) => setAccrualAccounting(e.target.checked)} />
                Accrual accounting (AR/AP)
              </label>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '7px', fontWeight: 600, fontSize: 'var(--t-sm)' }}>
                <input type="checkbox" checked={includePayroll} onChange={(e) => setIncludePayroll(e.target.checked)} />
                Include payroll coordination
              </label>
              {includePayroll && (
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: 'var(--t-sm)' }}>
                  Employees:
                  <input type="number" min="1" max="100" value={payrollEmployees} onChange={(e) => setPayrollEmployees(e.target.value)} style={{ width: '68px', height: '32px', borderRadius: '6px', border: '1px solid var(--border-input)', padding: '0 8px' }} className="tnum" />
                </label>
              )}
            </div>
          </div>
        </div>

        <aside className="panel" style={{ background: 'var(--sand-soft)' }}>
          <div className="panel-top"><strong>Estimated monthly range</strong></div>
          <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div>
              <div style={{ fontSize: 'var(--t-sm)', color: 'var(--copper)', fontWeight: 600 }}>Typical US monthly cost</div>
              <strong className="tnum" style={{ fontSize: '1.85rem', color: 'var(--forest)', display: 'block', lineHeight: 1.15 }}>
                {formatCents(animLow)} – {formatCents(animHigh)}
              </strong>
              <div style={{ fontSize: 'var(--t-sm)', color: 'var(--muted)', marginTop: '4px' }}>
                Midpoint: <strong>{formatCents(animMid)}/mo</strong> ({formatCents(estimate.annualMidCents)}/yr)
              </div>
            </div>

            {estimate.catchUpOneTimeMidCents > 0 && (
              <div className="banner banner-warn">
                <span>Estimated one-time catch-up ({catchUpMonths} mo): <strong>{formatCents(estimate.catchUpOneTimeMidCents)}</strong></span>
              </div>
            )}

            <div style={{ borderTop: '1px solid var(--border)', paddingTop: '10px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {estimate.breakdown.map((b) => (
                <div key={b.label} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--t-sm)' }}>
                  <span>{b.label}</span>
                  <strong className="tnum">{formatCents(b.monthlyMidCents)}</strong>
                </div>
              ))}
            </div>

            <p style={{ margin: '4px 0 0', fontSize: 'var(--t-sm)', color: 'var(--muted)' }}>
              Market planning range only — not a binding accounting quote. Keeping clean monthly logs in our free <a href="/business-expense-tracker/" style={{ color: 'var(--copper)', fontWeight: 600 }}>expense tracker</a> helps lower cleanup costs.
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}
