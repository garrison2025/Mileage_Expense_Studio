import { localToday } from '../core/money';
import React, { useEffect, useMemo, useState } from 'react';
import {
  loadBrowserWorkspace,
  subscribeWorkspaceUpdates,
  updateBrowserWorkspace,
  type WorkspaceState,
} from '../core/browser-workspace';
import { exportExpenseTrackerCsv, triggerTextDownload, type IncomeExpenseCsvRow } from '../core/exporters/csv';
import { triggerBinaryDownload } from '../core/exporters/download';
import { calculateBookCashflow } from '../core/ledger';
import { allocatePercentages, formatCents } from '../core/money';
import PettyCashWorkbench from './PettyCashWorkbench';
import { useAnimatedCents } from './useAnimatedCents';

const SCHEDULE_C_LABELS = ['Vehicle', 'Travel', 'Meals', 'Parking', 'Tolls', 'Office', 'Supplies', 'Software', 'Contract Labor', 'Other'];
const TRIP_CATEGORIES = ['Travel', 'Meals', 'Vehicle', 'Parking', 'Tolls'];

const INITIAL_ROWS: IncomeExpenseCsvRow[] = [
  { date: '2026-07-01', type: 'income', category: 'Other', description: 'Consulting retainer payment', amountCents: 90000 },
  { date: '2026-07-02', type: 'expense', category: 'Software', description: 'Cloud accounting seat', amountCents: 4500 },
  { date: '2026-07-03', type: 'expense', category: 'Travel', description: 'Regional hotel stay', amountCents: 16500 },
  { date: '2026-07-03', type: 'expense', category: 'Parking', description: 'Downtown garage parking', amountCents: 600 },
  { date: '2026-07-04', type: 'expense', category: 'Meals', description: 'Client lunch meeting', amountCents: 4000 },
  { date: '2026-07-04', type: 'expense', category: 'Tolls', description: 'Expressway toll pass', amountCents: 850 },
];

function entrySignature(r: IncomeExpenseCsvRow): string {
  return `${r.date}|${r.type}|${r.category}|${r.amountCents}|${r.description.trim().toLowerCase()}`;
}

export default function ExpenseTrackerWorkbench() {
  const [ws, setWs] = useState<WorkspaceState | null>(null);
  const [wsLoaded, setWsLoaded] = useState(false);
  const [mode, setMode] = useState<'income_expense' | 'trip_expense' | 'petty_cash'>('income_expense');
  const [rows, setRows] = useState<IncomeExpenseCsvRow[]>(INITIAL_ROWS);
  const personalRows = React.useRef<IncomeExpenseCsvRow[]>([]);
  const [viewingSample, setViewingSample] = useState(true);
  const [filterMonth, setFilterMonth] = useState('');
  const [mileageEstimateDollars, setMileageEstimateDollars] = useState('76.00');
  const [entryDate, setEntryDate] = useState('2026-07-10');
  const [entryType, setEntryType] = useState<'income' | 'expense'>('expense');
  const [entryCat, setEntryCat] = useState('Supplies');
  const [entryDesc, setEntryDesc] = useState('');
  const [entryAmt, setEntryAmt] = useState('25.00');
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving' | 'error'>('saved');
  const [exporting, setExporting] = useState<string | null>(null);
  const [tabConflict, setTabConflict] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [warnMsg, setWarnMsg] = useState<string | null>(null);
  const [newestSig, setNewestSig] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [editingIdx, setEditingIdx] = useState<number | null>(null);
  const [editDraft, setEditDraft] = useState<{
    date: string;
    type: 'income' | 'expense';
    category: string;
    description: string;
    amountDollars: string;
  } | null>(null);

  const MAX_ENTRY_CENTS = 1_000_000_000; // $10,000,000.00 per-entry sanity limit

  const showToast = (text: string) => {
    setToast(text);
    window.setTimeout(() => setToast((cur) => (cur === text ? null : cur)), 2400);
  };

  useEffect(() => setEntryDate(localToday()), []);

  useEffect(() => {
    loadBrowserWorkspace()
      .then((loaded) => {
        setWs(loaded);
        if (Array.isArray(loaded.bookEntries) && loaded.bookEntries.length > 0) {
          setRows(loaded.bookEntries);
          setViewingSample(false);
        }
        setWsLoaded(true);
      })
      .catch(() => {
        setSaveStatus('error');
        setWsLoaded(true);
      });

    return subscribeWorkspaceUpdates((updatedAt) => {
      setTabConflict(updatedAt);
    });
  }, []);

  const handleReloadFromTab = async () => {
    const loaded = await loadBrowserWorkspace();
    setWs(loaded);
    {
      setRows(loaded.bookEntries ?? []);
      setViewingSample(false);
    }
    setTabConflict(null);
    setMsg('Reloaded latest entries from the other tab.');
  };

  const persistRows = (nextRows: IncomeExpenseCsvRow[]) => {
    setRows(nextRows);
    setViewingSample(false);
    if (!ws || !ws.autoSave) return;
    setSaveStatus('saving');
    updateBrowserWorkspace((latest) => ({ ...latest, bookEntries: nextRows }), ws)
      .then((saved) => {
        setWs(saved);
        setSaveStatus('saved');
      })
      .catch(() => setSaveStatus('error'));
  };

  const monthFilteredRows = useMemo(() => {
    return filterMonth ? rows.filter((r) => r.date.startsWith(filterMonth)) : rows;
  }, [rows, filterMonth]);

  const visibleRows = useMemo(() => {
    return mode === 'trip_expense'
      ? monthFilteredRows.filter((r) => TRIP_CATEGORIES.includes(r.category))
      : monthFilteredRows;
  }, [monthFilteredRows, mode]);

  const totals = useMemo(() => {
    const incomeCents = visibleRows.filter((r) => r.type === 'income').reduce((s, r) => s + r.amountCents, 0);
    const actualExpensesCents = visibleRows.filter((r) => r.type === 'expense').reduce((s, r) => s + r.amountCents, 0);
    const estCents = Math.max(0, Math.round((Number(mileageEstimateDollars) || 0) * 100));
    return calculateBookCashflow({ incomeCents, actualExpensesCents, mileageEstimateCents: estCents });
  }, [visibleRows, mileageEstimateDollars]);

  const animIncome = useAnimatedCents(totals.incomeCents);
  const animExpenses = useAnimatedCents(totals.actualExpensesCents);
  const animNet = useAnimatedCents(totals.bookNetCents);
  const animMileage = useAnimatedCents(totals.mileageEstimateSeparateCents);

  const hasVehicleDoubleCountRisk = useMemo(() => {
    const hasVehicleExpense = visibleRows.some((r) => r.type === 'expense' && r.category === 'Vehicle');
    return hasVehicleExpense && totals.mileageEstimateSeparateCents > 0;
  }, [visibleRows, totals.mileageEstimateSeparateCents]);

  const byLabel = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of visibleRows) {
      if (r.type !== 'expense') continue;
      m.set(r.category, (m.get(r.category) ?? 0) + r.amountCents);
    }
    const entries = [...m.entries()].sort((a, b) => b[1] - a[1]);
    const pcts = allocatePercentages(entries.map(([, cents]) => cents));
    return entries.map(([label, cents], idx) => ({ label, cents, pct: pcts[idx] ?? 0 }));
  }, [visibleRows]);

  const handleSwitchMode = (nextMode: 'income_expense' | 'trip_expense' | 'petty_cash') => {
    setMode(nextMode);
    if (nextMode === 'trip_expense' && !TRIP_CATEGORIES.includes(entryCat)) {
      setEntryCat('Travel');
    }
    setEditingIdx(null);
    setEditDraft(null);
    setMsg(null);
    setWarnMsg(null);
  };

  const handleAdd = () => {
    setWarnMsg(null);
    const cents = Math.round((Number(entryAmt) || 0) * 100);
    if (cents <= 0 || !entryDesc.trim()) {
      setMsg(null);
      setWarnMsg('Enter a description and positive dollar amount.');
      return;
    }
    if (cents > MAX_ENTRY_CENTS) {
      setMsg(null);
      setWarnMsg('Amount exceeds the $10,000,000.00 per-entry limit. Check for extra digits.');
      return;
    }
    const candidate: IncomeExpenseCsvRow = {
      date: entryDate,
      type: entryType,
      category: entryCat,
      description: entryDesc.trim(),
      amountCents: cents,
    };
    const base = viewingSample ? personalRows.current : rows;
    const sig = entrySignature(candidate);
    if (base.some((r) => entrySignature(r) === sig)) {
      setMsg(null);
      setWarnMsg(`Duplicate blocked: "${candidate.description}" (${formatCents(cents)} on ${candidate.date}) already exists in this ledger.`);
      return;
    }
    persistRows([candidate, ...base]);
    setNewestSig(sig);
    setEntryDesc('');
    setEditingIdx(null);
    setEditDraft(null);
    setWarnMsg(null);
    setMsg(null);
    const feedback = viewingSample
      ? `Added to your personal ledger: "${candidate.description}" (${formatCents(cents)}); sample rows cleared.`
      : `Added ${entryType} entry for ${formatCents(cents)}.`;
    showToast(feedback);
  };

  const startEdit = (rowToEdit: IncomeExpenseCsvRow) => {
    const idx = rows.indexOf(rowToEdit);
    if (idx === -1) return;
    setWarnMsg(null);
    setMsg(null);
    setEditingIdx(idx);
    setEditDraft({
      date: rowToEdit.date,
      type: rowToEdit.type,
      category: rowToEdit.category,
      description: rowToEdit.description,
      amountDollars: (rowToEdit.amountCents / 100).toFixed(2),
    });
  };

  const cancelEdit = () => {
    setEditingIdx(null);
    setEditDraft(null);
  };

  const saveEdit = () => {
    if (editingIdx === null || !editDraft) return;
    const cents = Math.round((Number(editDraft.amountDollars) || 0) * 100);
    if (cents <= 0 || !editDraft.description.trim()) {
      setMsg(null);
      setWarnMsg('Enter a description and positive dollar amount.');
      return;
    }
    if (cents > MAX_ENTRY_CENTS) {
      setMsg(null);
      setWarnMsg('Amount exceeds the $10,000,000.00 per-entry limit. Check for extra digits.');
      return;
    }
    const updated: IncomeExpenseCsvRow = {
      ...rows[editingIdx],
      date: editDraft.date,
      type: editDraft.type,
      category: editDraft.category,
      description: editDraft.description.trim(),
      amountCents: cents,
    };
    const sig = entrySignature(updated);
    if (rows.some((r, idx) => idx !== editingIdx && entrySignature(r) === sig)) {
      setMsg(null);
      setWarnMsg(`Duplicate blocked: "${updated.description}" (${formatCents(cents)} on ${updated.date}) already exists in this ledger.`);
      return;
    }
    const next = rows.map((r, idx) => (idx === editingIdx ? updated : r));
    setEditingIdx(null);
    setEditDraft(null);
    setWarnMsg(null);
    setMsg(null);
    if (viewingSample) {
      setRows(next);
      showToast(`Updated "${updated.description}" in sample preview.`);
      return;
    }
    persistRows(next);
    showToast(`Updated "${updated.description}" (${formatCents(cents)}).`);
  };

  const handleDelete = (rowToDelete: IncomeExpenseCsvRow) => {
    const targetIdx = rows.indexOf(rowToDelete);
    if (targetIdx === -1) return;
    const next = rows.filter((_, i) => i !== targetIdx);
    if (editingIdx === targetIdx) {
      setEditingIdx(null);
      setEditDraft(null);
    } else if (editingIdx !== null && targetIdx < editingIdx) {
      setEditingIdx(editingIdx - 1);
    }
    setWarnMsg(null);
    setMsg(null);
    if (viewingSample) {
      setRows(next);
      showToast(`Removed "${rowToDelete.description}" from sample preview.`);
      return;
    }
    persistRows(next);
    showToast(`Removed "${rowToDelete.description}".`);
  };

  const handleStartBlank = () => {
    setRows(personalRows.current);
    setViewingSample(false);
    setFilterMonth('');
    setEditingIdx(null);
    setEditDraft(null);
    setWarnMsg(null);
    setMsg('Returned to your personal ledger.');
  };

  const handleResetSample = () => {
    if (!viewingSample) personalRows.current = rows;
    setRows(INITIAL_ROWS);
    setViewingSample(true);
    setFilterMonth('');
    setEditingIdx(null);
    setEditDraft(null);
    setWarnMsg(null);
    setMsg('Loaded sample preview (saved personal ledger was not overwritten).');
  };

  const handleExportXlsx = async () => {
    setExporting('xlsx');
    try {
      const { buildExpenseWorkbook } = await import('../core/exporters/xlsx');
      const exportMode = mode === 'trip_expense' ? 'trip_expense' : 'income_expense';
      const buf = await buildExpenseWorkbook(visibleRows, { mode: exportMode });
      triggerBinaryDownload(
        mode === 'trip_expense' ? 'trip-expense-report-filled.xlsx' : 'business-income-expense-filled.xlsx',
        buf,
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      setMsg('Downloaded filled XLSX workbook with Schedule C SUMIFS formulas.');
    } finally {
      setExporting(null);
    }
  };

  const handleExportPdf = async () => {
    setExporting('pdf');
    try {
      const { buildExpensePdf } = await import('../core/exporters/pdf');
      const bytes = await buildExpensePdf({
        title: mode === 'trip_expense' ? 'Trip Expense Report (Filled)' : 'Small Business Income & Expense Sheet',
        rows: visibleRows,
      });
      triggerBinaryDownload('business-expense-sheet-filled.pdf', bytes, 'application/pdf');
      setMsg('Downloaded filled US Letter PDF sheet.');
    } finally {
      setExporting(null);
    }
  };

  const handleExportCsv = () => {
    triggerTextDownload('business-expense-sheet-filled.csv', exportExpenseTrackerCsv(visibleRows, totals.mileageEstimateSeparateCents));
    setMsg('Downloaded UTF-8 BOM formula-safe CSV.');
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      {tabConflict && (
        <div className="banner banner-warn" role="alert">
          <span><strong>Updated in another tab:</strong> Reload latest entries or keep editing here.</span>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button type="button" className="btn-forest btn-sm" onClick={handleReloadFromTab}>Reload latest</button>
            <button type="button" className="btn-white btn-sm" onClick={() => setTabConflict(null)}>Keep mine</button>
          </div>
        </div>
      )}
      {wsLoaded && viewingSample && mode !== 'petty_cash' && (
        <div className="banner banner-warn" role="status">
          <span><strong>Sample preview:</strong> Sample entries stay out of browser storage. New entries go to your personal ledger.</span>
          <button type="button" className="btn-white btn-sm" onClick={handleStartBlank}>{personalRows.current.length ? 'Return to my ledger' : 'Start blank'}</button>
        </div>
      )}
      {msg && <div className="banner banner-ok" role="status">{msg}</div>}
      {warnMsg && <div className="banner banner-warn" role="alert">{warnMsg}</div>}
      {hasVehicleDoubleCountRisk && (
        <div className="banner banner-warn" role="alert">
          <strong>Double-count reminder:</strong> You have an actual <em>Vehicle</em> expense recorded alongside a separate IRS mileage estimate ({formatCents(totals.mileageEstimateSeparateCents)}). Do not combine standard mileage rate and actual gas receipts for the same vehicle and period.
        </div>
      )}

      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '16px', flexWrap: 'wrap', alignItems: 'center' }}>
        <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', alignItems: 'center', flex: '1 1 260px', minWidth: 0, maxWidth: '100%' }}>
          <div
            className="seg-sliding seg-sliding-3"
            style={{ '--seg-idx': mode === 'income_expense' ? 0 : mode === 'trip_expense' ? 1 : 2 } as React.CSSProperties}
            role="group"
            aria-label="Tracker mode"
          >
            <div className="seg-thumb" aria-hidden="true" />
            <button type="button" aria-pressed={mode === 'income_expense'} onClick={() => handleSwitchMode('income_expense')}>
              <span className="lbl-full">Income &amp; Expense</span>
              <span className="lbl-short">Income &amp; Exp</span>
            </button>
            <button type="button" aria-pressed={mode === 'trip_expense'} onClick={() => handleSwitchMode('trip_expense')}>Trip Expense</button>
            <button type="button" aria-pressed={mode === 'petty_cash'} onClick={() => handleSwitchMode('petty_cash')}>Petty Cash</button>
          </div>
          {mode !== 'petty_cash' && (
            <>
              <label style={{ display: 'inline-flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px', fontSize: 'var(--t-sm)', fontWeight: 600, color: 'var(--forest)', maxWidth: '100%', minWidth: 0 }}>
                <span>Month</span>
                <input
                  type="month"
                  aria-label="Filter by month"
                  value={filterMonth}
                  onChange={(e) => setFilterMonth(e.target.value)}
                  style={{ height: '38px', width: '170px', borderRadius: '8px', border: '1px solid var(--border-input)', padding: '0 10px', background: '#FFF', fontWeight: 500, maxWidth: '100%', minWidth: 0 }}
                />
              </label>
              {filterMonth && (
                <button type="button" className="btn-white btn-sm" onClick={() => setFilterMonth('')}>All months</button>
              )}
            </>
          )}
        </div>
        {mode !== 'petty_cash' && (
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
            <span style={{ fontSize: 'var(--t-sm)', color: 'var(--muted)' }}>
              {viewingSample ? 'Sample preview' : !ws ? 'Storage unavailable' : !ws.autoSave ? 'Session only' : saveStatus === 'saving' ? 'Saving...' : saveStatus === 'error' ? 'Not saved. Reload latest data.' : 'Saved locally'}
            </span>
            <button type="button" className="btn-white btn-sm" onClick={handleResetSample}>View sample</button>
            <button type="button" className="btn-forest btn-sm" onClick={handleExportXlsx} disabled={exporting !== null}>
              {exporting === 'xlsx' ? 'Building XLSX...' : 'Export filled XLSX'}
            </button>
            <button type="button" className="btn-white btn-sm" onClick={handleExportPdf} disabled={exporting !== null}>
              {exporting === 'pdf' ? 'Building PDF...' : 'Export PDF'}
            </button>
            <button type="button" className="btn-white btn-sm" onClick={handleExportCsv}>Export CSV</button>
          </div>
        )}
      </div>

      {mode === 'petty_cash' ? (
        <div key="petty_cash" className="tab-stage">
          <PettyCashWorkbench />
        </div>
      ) : (
        <div key={mode} className="tab-stage" style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>

      {/* Book Cashflow Summary */}
      <div className="kpi-grid">
        <div className="kpi-card"><div className="kpi-label">Income recorded</div><strong className="kpi-value">{formatCents(animIncome)}</strong></div>
        <div className="kpi-card"><div className="kpi-label">Actual expenses</div><strong className="kpi-value">{formatCents(animExpenses)}</strong></div>
        <div className="kpi-card"><div className="kpi-label">Book cashflow difference</div><strong className="kpi-value">{formatCents(animNet)}</strong><div className="kpi-sub">Not taxable profit</div></div>
        <div className="kpi-card is-accent"><div className="kpi-label">Mileage estimate (separate)</div><strong className="kpi-value">{formatCents(animMileage)}</strong><div className="kpi-sub">Not added to actual fuel</div></div>
      </div>

      {/* Quick Entry */}
      <div className="panel">
        <div className="panel-top"><strong>Add income or expense entry (duplicate-checked)</strong></div>
        <div className="panel-body" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(145px, 100%), 1fr))', gap: '10px', alignItems: 'end' }}>
          <label className="cf">Date<div className="input-unit"><input type="date" value={entryDate} onChange={(e) => setEntryDate(e.target.value)} /></div></label>
          <label className="cf">Type<div className="input-unit"><select value={entryType} onChange={(e) => setEntryType(e.target.value as 'income' | 'expense')}><option value="expense">Expense</option><option value="income">Income</option></select></div></label>
          <label className="cf">Category label<div className="input-unit"><select value={entryCat} onChange={(e) => setEntryCat(e.target.value)}>{(mode === 'trip_expense' ? TRIP_CATEGORIES : SCHEDULE_C_LABELS).map((c) => <option key={c} value={c}>{c}</option>)}</select></div></label>
          <label className="cf">Description<div className="input-unit"><input placeholder="Vendor or client" value={entryDesc} onChange={(e) => setEntryDesc(e.target.value)} /></div></label>
          <label className="cf">Amount ($)<div className="input-unit"><input type="number" step="0.01" min="0" value={entryAmt} onChange={(e) => setEntryAmt(e.target.value)} className="tnum" /></div></label>
          <button type="button" className="btn-forest" onClick={handleAdd}>Add entry</button>
        </div>
      </div>

      <div className="exp-grid">
        <div className="panel">
          <div className="panel-top">
            <strong>{mode === 'trip_expense' ? 'Trip expense entries' : 'Income and expense entries'} ({visibleRows.length})</strong>
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Date</th><th>Type</th><th>Label</th><th>Description</th><th className="num">Amount</th><th /></tr></thead>
              <tbody>
                {visibleRows.length === 0 ? (
                  <tr><td colSpan={6} style={{ textAlign: 'center', padding: '24px', color: 'var(--muted)' }}>No entries match this mode or month filter.</td></tr>
                ) : (
                  visibleRows.map((r, i) => {
                    const rowIdx = rows.indexOf(r);
                    const isEditing = editingIdx !== null && rowIdx === editingIdx && editDraft !== null;
                    const rowSig = entrySignature(r);
                    if (isEditing && editDraft) {
                      return (
                        <tr key={`edit-${rowIdx}`}>
                          <td><input type="date" aria-label="Edit entry date" value={editDraft.date} onChange={(e) => setEditDraft({ ...editDraft, date: e.target.value })} style={{ height: '32px', border: '1px solid var(--border-input)', borderRadius: '6px', padding: '0 6px', width: '132px', background: '#FFF' }} /></td>
                          <td>
                            <select aria-label="Edit entry type" value={editDraft.type} onChange={(e) => setEditDraft({ ...editDraft, type: e.target.value as 'income' | 'expense' })} style={{ height: '32px', border: '1px solid var(--border-input)', borderRadius: '6px', padding: '0 6px', background: '#FFF' }}>
                              <option value="expense">Expense</option>
                              <option value="income">Income</option>
                            </select>
                          </td>
                          <td>
                            <select aria-label="Edit entry category" value={editDraft.category} onChange={(e) => setEditDraft({ ...editDraft, category: e.target.value })} style={{ height: '32px', border: '1px solid var(--border-input)', borderRadius: '6px', padding: '0 6px', background: '#FFF' }}>
                              {(mode === 'trip_expense' ? TRIP_CATEGORIES : SCHEDULE_C_LABELS).map((c) => <option key={c} value={c}>{c}</option>)}
                            </select>
                          </td>
                          <td><input aria-label="Edit entry description" value={editDraft.description} onChange={(e) => setEditDraft({ ...editDraft, description: e.target.value })} style={{ height: '32px', border: '1px solid var(--border-input)', borderRadius: '6px', padding: '0 8px', width: '100%', minWidth: '120px', background: '#FFF' }} /></td>
                          <td className="num"><input type="number" step="0.01" min="0" aria-label="Edit entry amount" value={editDraft.amountDollars} onChange={(e) => setEditDraft({ ...editDraft, amountDollars: e.target.value })} className="tnum" style={{ height: '32px', border: '1px solid var(--border-input)', borderRadius: '6px', padding: '0 6px', width: '92px', textAlign: 'right', background: '#FFF' }} /></td>
                          <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                            <div style={{ display: 'inline-flex', gap: '6px' }}>
                              <button type="button" className="btn-forest btn-sm" onClick={saveEdit}>Save</button>
                              <button type="button" className="btn-white btn-sm" onClick={cancelEdit}>Cancel</button>
                            </div>
                          </td>
                        </tr>
                      );
                    }
                    return (
                      <tr key={`${rowSig}-${i}`} className={newestSig === rowSig && i === 0 ? 'row-new' : undefined}>
                        <td className="tnum">{r.date}</td>
                        <td>
                          <span className={`status-cell ${r.type === 'income' ? 'is-ok' : 'is-neutral'}`} style={{ textTransform: 'capitalize' }}>
                            {r.type}
                          </span>
                        </td>
                        <td>{r.category}</td>
                        <td><strong>{r.description}</strong></td>
                        <td className="num" style={{ fontWeight: 700, color: r.type === 'income' ? 'var(--ok)' : 'var(--ink)' }}>
                          {r.type === 'expense' ? '-' : '+'}{formatCents(r.amountCents)}
                        </td>
                        <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                          <div style={{ display: 'inline-flex', gap: '6px' }}>
                            <button type="button" className="btn-white btn-sm" onClick={() => startEdit(r)}>Edit</button>
                            <button type="button" className="btn-white btn-sm" onClick={() => handleDelete(r)}>Remove</button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="panel">
          <div className="panel-top"><strong>By Schedule C label</strong></div>
          <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {byLabel.length === 0 ? (
              <span style={{ fontSize: 'var(--t-sm)', color: 'var(--muted)' }}>No expense entries in current view.</span>
            ) : (
              byLabel.map(({ label, cents, pct }, idx) => (
                <div key={label} className="cat-row">
                  <div className="cat-row-head">
                    <span>
                      <strong>{label}</strong>
                      <span className="cat-row-pct">{pct}%</span>
                    </span>
                    <strong className="tnum" style={{ color: 'var(--forest)' }}>{formatCents(cents)}</strong>
                  </div>
                  <div className="bar-track" aria-hidden="true">
                    <div className={`bar-fill ${idx === 0 ? 'is-copper' : ''}`} style={{ width: `${Math.max(pct, 3)}%` }} />
                  </div>
                </div>
              ))
            )}
            <label className="cf" style={{ marginTop: '12px', paddingTop: '12px', borderTop: '1px solid var(--border)' }}>
              Separate mileage estimate ($)
              <div className="input-unit"><input type="number" step="0.01" min="0" value={mileageEstimateDollars} onChange={(e) => setMileageEstimateDollars(e.target.value)} className="tnum" /></div>
            </label>
            <p style={{ margin: '6px 0 0', fontSize: 'var(--t-sm)', color: 'var(--muted)' }}>
              Do not combine standard mileage rate and actual gas receipts for the same vehicle and period.
            </p>
          </div>
        </div>
      </div>
        </div>
      )}

      {toast && (
        <div className="toast" role="status">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#F2CE8C" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <polyline points="20 6 9 17 4 12" />
          </svg>
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}
