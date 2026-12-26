import React, { useMemo, useState } from 'react';
import { estimateBookkeepingPrice, type BookkeepingServiceTier } from '../core/bookkeeping-estimator';
import { allocatePercentages, formatCents } from '../core/money';
import { useAnimatedCents } from './useAnimatedCents';

export default function BookkeepingCalculator() {
  const [monthlyTransactions, setMonthlyTransactions] = useState('120');
  const [bankAndCardAccounts, setBankAndCardAccounts] = useState('3');
  const [serviceTier, setServiceTier] = useState<BookkeepingServiceTier>('assisted_bookkeeper');
  const [includePayroll, setIncludePayroll] = useState(false);
  const [payrollEmployees, setPayrollEmployees] = useState('3');
  const [accrualAccounting, setAccrualAccounting] = useState(false);
  const [catchUpMonths, setCatchUpMonths] = useState('0');
  const [sliderDragging, setSliderDragging] = useState(false);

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
  const sharePcts = useMemo(
    () => allocatePercentages(estimate.breakdown.map((b) => b.monthlyMidCents)),
    [estimate.breakdown]
  );
  const clampInt = (raw: string, min: number, max: number, fallback: number): string => {
    const n = Math.trunc(Number(raw));
    if (!Number.isFinite(n)) return String(fallback);
    return String(Math.min(max, Math.max(min, n)));
  };

  const effectiveTx = Math.max(0, Math.min(5000, Math.trunc(Number(monthlyTransactions) || 0)));
  const effectiveCatchUp = Math.max(0, Math.min(36, Math.trunc(Number(catchUpMonths) || 0)));
  const txSliderVal = Math.min(600, Math.max(10, effectiveTx));
  const txSliderPct = `${Math.min(100, Math.max(0, ((txSliderVal - 10) / 590) * 100))}%`;
  const tierIdx = serviceTier === 'diy_software' ? 0 : serviceTier === 'assisted_bookkeeper' ? 1 : 2;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      <div className="exp-grid">
        <div className="panel">
          <div className="panel-top"><strong>Business bookkeeping workload</strong></div>
          <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div>
              <div style={{ fontSize: 'var(--t-sm)', fontWeight: 600, color: 'var(--ink)', marginBottom: '6px' }}>Service model</div>
              <div
                className="seg-sliding seg-sliding-3"
                style={{ '--seg-idx': tierIdx, maxWidth: '100%' } as React.CSSProperties}
                role="group"
                aria-label="Bookkeeping service model"
              >
                <div className="seg-thumb" aria-hidden="true" />
                <button type="button" aria-pressed={serviceTier === 'diy_software'} onClick={() => setServiceTier('diy_software')}>
                  <span className="lbl-full">DIY Software</span>
                  <span className="lbl-short">DIY</span>
                </button>
                <button type="button" aria-pressed={serviceTier === 'assisted_bookkeeper'} onClick={() => setServiceTier('assisted_bookkeeper')}>
                  <span className="lbl-full">Assisted Bookkeeper</span>
                  <span className="lbl-short">Assisted</span>
                </button>
                <button type="button" aria-pressed={serviceTier === 'full_service_firm'} onClick={() => setServiceTier('full_service_firm')}>
                  <span className="lbl-full">Full-Service Firm</span>
                  <span className="lbl-short">Full-Service</span>
                </button>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(180px, 100%), 1fr))', gap: '14px' }}>
              <label className="cf">
                Monthly transactions
                <div className="input-unit">
                  <input type="number" min="10" max="5000" step="10" value={monthlyTransactions} onChange={(e) => setMonthlyTransactions(e.target.value)} onBlur={() => setMonthlyTransactions((v) => clampInt(v, 10, 5000, 120))} className="tnum" />
                  <span className="unit-suffix">/mo</span>
                </div>
              </label>
              <label className="cf">
                Bank &amp; credit accounts
                <div className="input-unit">
                  <input type="number" min="1" max="30" value={bankAndCardAccounts} onChange={(e) => setBankAndCardAccounts(e.target.value)} onBlur={() => setBankAndCardAccounts((v) => clampInt(v, 1, 30, 1))} className="tnum" />
                  <span className="unit-suffix">accts</span>
                </div>
              </label>
              <label className="cf">
                Catch-up / cleanup backlog
                <div className="input-unit">
                  <input type="number" min="0" max="36" value={catchUpMonths} onChange={(e) => setCatchUpMonths(e.target.value)} onBlur={() => setCatchUpMonths((v) => clampInt(v, 0, 36, 0))} className="tnum" />
                  <span className="unit-suffix">months</span>
                </div>
              </label>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'auto 1fr auto', gap: '10px', alignItems: 'center', fontSize: 'var(--t-sm)', color: 'var(--muted)' }}>
              <span>Volume</span>
              <div
                className={`range-wrap ${sliderDragging ? 'is-dragging' : ''}`}
                style={{ '--slider-pct': txSliderPct } as React.CSSProperties}
              >
                <span className="range-bubble" aria-hidden="true">{effectiveTx} /mo</span>
                <input
                  type="range"
                  className="range-craft"
                  style={{ '--slider-pct': txSliderPct } as React.CSSProperties}
                  min={10}
                  max={600}
                  step={10}
                  value={txSliderVal}
                  onPointerDown={() => setSliderDragging(true)}
                  onPointerUp={() => setSliderDragging(false)}
                  onPointerCancel={() => setSliderDragging(false)}
                  onBlur={() => setSliderDragging(false)}
                  onChange={(e) => setMonthlyTransactions(e.target.value)}
                  aria-label="Monthly transaction volume slider"
                />
              </div>
              <span className="tnum" style={{ fontWeight: 700, color: 'var(--forest)' }}>{effectiveTx} /mo</span>
            </div>

            <div style={{ display: 'flex', gap: '18px', flexWrap: 'wrap', paddingTop: '10px', borderTop: '1px solid var(--border)' }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '7px', fontWeight: 600, fontSize: 'var(--t-sm)', cursor: 'pointer' }}>
                <input type="checkbox" checked={accrualAccounting} onChange={(e) => setAccrualAccounting(e.target.checked)} style={{ width: '16px', height: '16px', accentColor: 'var(--forest)' }} />
                Accrual accounting (AR/AP)
              </label>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '7px', fontWeight: 600, fontSize: 'var(--t-sm)', cursor: 'pointer' }}>
                <input type="checkbox" checked={includePayroll} onChange={(e) => setIncludePayroll(e.target.checked)} style={{ width: '16px', height: '16px', accentColor: 'var(--forest)' }} />
                Include payroll coordination
              </label>
              {includePayroll && (
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: 'var(--t-sm)' }}>
                  Employees:
                  <input type="number" min="1" max="100" value={payrollEmployees} onChange={(e) => setPayrollEmployees(e.target.value)} onBlur={() => setPayrollEmployees((v) => clampInt(v, 1, 100, 1))} style={{ width: '68px', height: '34px', borderRadius: '7px', border: '1px solid var(--border-input)', padding: '0 8px', background: '#FFF' }} className="tnum" />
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
              <strong className="tnum" style={{ fontFamily: 'var(--font-serif)', fontSize: '1.9rem', fontWeight: 600, letterSpacing: '-0.025em', color: 'var(--forest)', display: 'block', lineHeight: 1.12, marginTop: '4px' }}>
                {formatCents(animLow)} to {formatCents(animHigh)}
              </strong>
              <div style={{ fontSize: 'var(--t-sm)', color: 'var(--muted)', marginTop: '5px' }}>
                Midpoint: <strong>{formatCents(animMid)}/mo</strong> ({formatCents(estimate.annualMidCents)}/yr)
              </div>
            </div>

            {estimate.catchUpOneTimeMidCents > 0 && (
              <div className="banner banner-warn">
                <span>Estimated one-time catch-up ({effectiveCatchUp} mo): <strong>{formatCents(estimate.catchUpOneTimeMidCents)}</strong></span>
              </div>
            )}

            <div style={{ borderTop: '1px solid var(--border)', paddingTop: '10px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {estimate.breakdown.map((b, idx) => {
                const pct = sharePcts[idx] ?? 0;
                return (
                  <div key={b.label} className="cat-row">
                    <div className="cat-row-head">
                      <span>
                        <strong>{b.label}</strong>
                        <span className="cat-row-pct">{pct}%</span>
                      </span>
                      <strong className="tnum" style={{ color: 'var(--forest)' }}>{formatCents(b.monthlyMidCents)}</strong>
                    </div>
                    <div className="bar-track" aria-hidden="true">
                      <div className={`bar-fill ${idx === 0 ? 'is-copper' : ''}`} style={{ width: `${Math.max(pct, 3)}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>

            <p style={{ margin: '4px 0 0', fontSize: 'var(--t-sm)', color: 'var(--muted)' }}>
              Market planning range only, not a binding accounting quote. Keeping clean monthly logs in our free <a href="/business-expense-tracker/" style={{ color: 'var(--copper)', fontWeight: 600 }}>expense tracker</a> helps lower cleanup costs.
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}
