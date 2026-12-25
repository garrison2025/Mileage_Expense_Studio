import React, { useMemo, useState } from 'react';
import { exportExpenseTrackerCsv, triggerTextDownload, type IncomeExpenseCsvRow } from '../core/exporters/csv';
import { buildExpensePdf } from '../core/exporters/pdf';
import { buildExpenseWorkbook, triggerBinaryDownload } from '../core/exporters/xlsx';
import { calculateBookCashflow } from '../core/ledger';
import { formatCents } from '../core/money';

const SCHEDULE_C_LABELS = ['Vehicle', 'Meals', 'Office', 'Travel', 'Supplies', 'Software', 'Contract Labor', 'Other'];

const INITIAL_ROWS: IncomeExpenseCsvRow[] = [
  { date: '2026-07-01', type: 'income', category: 'Other', description: 'Consulting retainer payment', amountCents: 90000 },
  { date: '2026-07-02', type: 'expense', category: 'Software', description: 'Cloud accounting seat', amountCents: 4500 },
  { date: '2026-07-03', type: 'expense', category: 'Travel', description: 'Regional hotel stay', amountCents: 16500 },
  { date: '2026-07-04', type: 'expense', category: 'Meals', description: 'Client lunch meeting', amountCents: 4000 },
];

export default function ExpenseTrackerWorkbench() {
  const [mode, setMode] = useState<'income_expense' | 'trip_expense'>('income_expense');
  const [rows, setRows] = useState<IncomeExpenseCsvRow[]>(INITIAL_ROWS);
  const [mileageEstimateDollars, setMileageEstimateDollars] = useState('76.00');
  const [entryDate, setEntryDate] = useState('2026-07-10');
  const [entryType, setEntryType] = useState<'income' | 'expense'>('expense');
  const [entryCat, setEntryCat] = useState('Supplies');
  const [entryDesc, setEntryDesc] = useState('');
  const [entryAmt, setEntryAmt] = useState('25.00');
  const [msg, setMsg] = useState<string | null>(null);

  const totals = useMemo(() => {
    const incomeCents = rows.filter((r) => r.type === 'income').reduce((s, r) => s + r.amountCents, 0);
    const actualExpensesCents = rows.filter((r) => r.type === 'expense').reduce((s, r) => s + r.amountCents, 0);
    const estCents = Math.max(0, Math.round((Number(mileageEstimateDollars) || 0) * 100));
    return calculateBookCashflow({ incomeCents, actualExpensesCents, mileageEstimateCents: estCents });
  }, [rows, mileageEstimateDollars]);

  const byLabel = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of rows) {
      if (r.type !== 'expense') continue;
      m.set(r.category, (m.get(r.category) ?? 0) + r.amountCents);
    }
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [rows]);

  const visibleRows = mode === 'trip_expense'
    ? rows.filter((r) => ['Travel', 'Meals', 'Vehicle'].includes(r.category))
    : rows;

  const handleAdd = () => {
    const cents = Math.round((Number(entryAmt) || 0) * 100);
    if (cents <= 0 || !entryDesc.trim()) {
      setMsg('Enter a description and positive dollar amount.');
      return;
    }
    setRows([{ date: entryDate, type: entryType, category: entryCat, description: entryDesc.trim(), amountCents: cents }, ...rows]);
    setEntryDesc('');
    setMsg(`Added ${entryType} entry for ${formatCents(cents)}.`);
  };

  const handleExportXlsx = async () => {
    const buf = await buildExpenseWorkbook(visibleRows, { mode });
    triggerBinaryDownload(
      mode === 'trip_expense' ? 'trip-expense-report-filled.xlsx' : 'business-income-expense-filled.xlsx',
      buf,
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    setMsg('Downloaded filled XLSX workbook with Schedule C SUMIFS formulas.');
  };

  const handleExportPdf = async () => {
    const bytes = await buildExpensePdf({
      title: mode === 'trip_expense' ? 'Trip Expense Report (Filled)' : 'Small Business Income & Expense Sheet',
      rows: visibleRows,
    });
    triggerBinaryDownload('business-expense-sheet-filled.pdf', bytes, 'application/pdf');
    setMsg('Downloaded filled US Letter PDF sheet.');
  };

  const handleExportCsv = () => {
    triggerTextDownload('business-expense-sheet-filled.csv', exportExpenseTrackerCsv(visibleRows, totals.mileageEstimateSeparateCents));
    setMsg('Downloaded UTF-8 BOM formula-safe CSV.');
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      {msg && <div className="banner banner-ok" role="status">{msg}</div>}

      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '16px', flexWrap: 'wrap', alignItems: 'center' }}>
        <div className="seg-sliding" data-index={mode === 'trip_expense' ? '1' : '0'} style={{ width: '340px', maxWidth: '100%' }}>
          <div className="seg-thumb" />
          <button type="button" aria-pressed={mode === 'income_expense'} onClick={() => setMode('income_expense')}>Income &amp; Expense</button>
          <button type="button" aria-pressed={mode === 'trip_expense'} onClick={() => setMode('trip_expense')}>Trip Expense</button>
        </div>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <button type="button" className="btn-forest btn-sm" onClick={handleExportXlsx}>Export filled XLSX</button>
          <button type="button" className="btn-white btn-sm" onClick={handleExportPdf}>Export PDF</button>
          <button type="button" className="btn-white btn-sm" onClick={handleExportCsv}>Export CSV</button>
        </div>
      </div>

      {/* Book Cashflow Summary (M11 strictly separates mileage estimate) */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '14px' }}>
        <div className="panel"><div className="panel-body"><div style={{ fontSize: 'var(--t-sm)', color: 'var(--muted)' }}>Income recorded</div><strong className="tnum" style={{ fontSize: '1.5rem', color: 'var(--forest)' }}>{formatCents(totals.incomeCents)}</strong></div></div>
        <div className="panel"><div className="panel-body"><div style={{ fontSize: 'var(--t-sm)', color: 'var(--muted)' }}>Actual expenses</div><strong className="tnum" style={{ fontSize: '1.5rem', color: 'var(--forest)' }}>{formatCents(totals.actualExpensesCents)}</strong></div></div>
        <div className="panel"><div className="panel-body"><div style={{ fontSize: 'var(--t-sm)', color: 'var(--muted)' }}>Book cashflow difference</div><strong className="tnum" style={{ fontSize: '1.5rem', color: 'var(--forest)' }}>{formatCents(totals.bookNetCents)}</strong><div style={{ fontSize: 'var(--t-sm)', color: 'var(--muted)' }}>Not taxable profit</div></div></div>
        <div className="panel" style={{ background: 'var(--sand-soft)' }}><div className="panel-body"><div style={{ fontSize: 'var(--t-sm)', color: 'var(--copper)', fontWeight: 600 }}>Mileage estimate (separate)</div><strong className="tnum" style={{ fontSize: '1.5rem', color: 'var(--forest)' }}>{formatCents(totals.mileageEstimateSeparateCents)}</strong><div style={{ fontSize: 'var(--t-sm)', color: 'var(--muted)' }}>Not added to actual fuel</div></div></div>
      </div>

      {/* Quick Entry */}
      <div className="panel">
        <div className="panel-top"><strong>Add income or expense entry</strong></div>
        <div className="panel-body" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(145px, 1fr))', gap: '10px', alignItems: 'end' }}>
          <label className="cf">Date<div className="input-unit"><input type="date" value={entryDate} onChange={(e) => setEntryDate(e.target.value)} /></div></label>
          <label className="cf">Type<div className="input-unit"><select value={entryType} onChange={(e) => setEntryType(e.target.value as 'income' | 'expense')}><option value="expense">Expense</option><option value="income">Income</option></select></div></label>
          <label className="cf">Schedule C label<div className="input-unit"><select value={entryCat} onChange={(e) => setEntryCat(e.target.value)}>{SCHEDULE_C_LABELS.map((c) => <option key={c} value={c}>{c}</option>)}</select></div></label>
          <label className="cf">Description<div className="input-unit"><input placeholder="Vendor or client" value={entryDesc} onChange={(e) => setEntryDesc(e.target.value)} /></div></label>
          <label className="cf">Amount ($)<div className="input-unit"><input type="number" step="0.01" min="0" value={entryAmt} onChange={(e) => setEntryAmt(e.target.value)} className="tnum" /></div></label>
          <button type="button" className="btn-forest" onClick={handleAdd}>Add entry</button>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.6fr) minmax(260px, 0.7fr)', gap: '20px', alignItems: 'start' }}>
        <div className="panel">
          <div className="panel-top"><strong>{mode === 'trip_expense' ? 'Trip expense entries' : 'Income and expense entries'}</strong></div>
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Date</th><th>Type</th><th>Label</th><th>Description</th><th className="num">Amount</th></tr></thead>
              <tbody>
                {visibleRows.map((r, i) => (
                  <tr key={`${r.date}-${i}`}>
                    <td className="tnum">{r.date}</td>
                    <td style={{ textTransform: 'capitalize' }}>{r.type}</td>
                    <td>{r.category}</td>
                    <td><strong>{r.description}</strong></td>
                    <td className="num" style={{ fontWeight: 700, color: r.type === 'income' ? 'var(--ok)' : 'var(--ink)' }}>
                      {r.type === 'expense' ? '-' : '+'}{formatCents(r.amountCents)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="panel">
          <div className="panel-top"><strong>By Schedule C label</strong></div>
          <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {byLabel.map(([label, cents]) => (
              <div key={label} style={{ display: 'flex', justifyContent: 'space-between', paddingBottom: '6px', borderBottom: '1px dashed var(--border)' }}>
                <span>{label}</span>
                <strong className="tnum">{formatCents(cents)}</strong>
              </div>
            ))}
            <label className="cf" style={{ marginTop: '10px' }}>
              Separate mileage estimate ($)
              <div className="input-unit"><input type="number" step="0.01" value={mileageEstimateDollars} onChange={(e) => setMileageEstimateDollars(e.target.value)} className="tnum" /></div>
            </label>
            <p style={{ margin: '6px 0 0', fontSize: 'var(--t-sm)', color: 'var(--muted)' }}>
              Do not combine standard mileage rate and actual gas receipts for the same vehicle and period.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
