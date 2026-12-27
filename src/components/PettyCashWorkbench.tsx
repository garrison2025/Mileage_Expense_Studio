import { localToday } from '../core/money';
import React, { useEffect, useMemo, useState } from 'react';
import {
  loadBrowserWorkspace,
  subscribeWorkspaceUpdates,
  updateBrowserWorkspace,
  type WorkspaceState,
} from '../core/browser-workspace';
import { triggerTextDownload } from '../core/exporters/csv';
import { triggerBinaryDownload } from '../core/exporters/download';
import { formatCents } from '../core/money';
import {
  calculatePettyCashLedger,
  exportPettyCashCsv,
  getNextPettyCashVoucherNo,
  INITIAL_PETTY_CASH_FUND_CENTS,
  SAMPLE_PETTY_CASH_ENTRIES,
  type PettyCashEntry,
} from '../core/petty-cash';
import { useAnimatedCents } from './useAnimatedCents';

const PC_CATEGORIES = ['Office Supplies', 'Postage & Shipping', 'Parking & Courier', 'Refreshments', 'Small Repairs', 'Replenishment', 'Other'];

export default function PettyCashWorkbench() {
  const [ws, setWs] = useState<WorkspaceState | null>(null);
  const [wsLoaded, setWsLoaded] = useState(false);
  const [custodian, setCustodian] = useState('Jordan Lee');
  const [openingFundDollars, setOpeningFundDollars] = useState((INITIAL_PETTY_CASH_FUND_CENTS / 100).toFixed(2));
  const [entries, setEntries] = useState<PettyCashEntry[]>(SAMPLE_PETTY_CASH_ENTRIES);
  const [viewingSample, setViewingSample] = useState(true);
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving' | 'error'>('saved');
  const [exporting, setExporting] = useState<string | null>(null);
  const [tabConflict, setTabConflict] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [newestEntryId, setNewestEntryId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<{
    date: string;
    voucherNo: string;
    type: 'disbursement' | 'replenishment';
    payee: string;
    category: string;
    description: string;
    amountDollars: string;
  } | null>(null);

  const MAX_VOUCHER_CENTS = 1_000_000_000; // $10,000,000.00 per-voucher sanity limit

  const showSuccess = (text: string) => {
    setErrMsg(null);
    setMsg(text);
  };
  const showError = (text: string) => {
    setMsg(null);
    setErrMsg(text);
  };

  const [date, setDate] = useState('2026-07-10');
  const [voucherNo, setVoucherNo] = useState('PC-104');
  const [type, setType] = useState<'disbursement' | 'replenishment'>('disbursement');
  const [payee, setPayee] = useState('');
  const [category, setCategory] = useState('Office Supplies');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('15.00');
  const [receiptAttached, setReceiptAttached] = useState(true);

  useEffect(() => setDate(localToday()), []);

  useEffect(() => {
    loadBrowserWorkspace()
      .then((loaded) => {
        setWs(loaded);
        if (typeof loaded.pettyCashFundCents === 'number') {
          setOpeningFundDollars((loaded.pettyCashFundCents / 100).toFixed(2));
        }
        if (Array.isArray(loaded.pettyCashEntries) && loaded.pettyCashEntries.length > 0) {
          setEntries(loaded.pettyCashEntries);
          setViewingSample(false);
          setVoucherNo(getNextPettyCashVoucherNo(loaded.pettyCashEntries));
        } else {
          setVoucherNo('PC-101');
        }
        setWsLoaded(true);
      })
      .catch(() => {
        setSaveStatus('error');
        setWsLoaded(true);
      });

    return subscribeWorkspaceUpdates((updatedAt) => setTabConflict(updatedAt));
  }, []);

  const openingFundCents = Math.max(0, Math.round((Number(openingFundDollars) || 0) * 100));
  const summary = useMemo(() => calculatePettyCashLedger(openingFundCents, entries), [openingFundCents, entries]);
  const animOpening = useAnimatedCents(summary.openingFundCents);
  const animDisbursed = useAnimatedCents(summary.totalDisbursedCents);
  const animEnding = useAnimatedCents(summary.endingBalanceCents);
  const animReplenish = useAnimatedCents(summary.replenishmentNeededCents);
  const cashRemainingPct = summary.openingFundCents > 0
    ? Math.max(0, Math.min(100, Math.round((summary.endingBalanceCents / summary.openingFundCents) * 100)))
    : 0;

  const persist = (nextEntries: PettyCashEntry[], nextFundCents = openingFundCents) => {
    setEntries(nextEntries);
    setViewingSample(false);
    if (!ws || !ws.autoSave) return;
    setSaveStatus('saving');
    updateBrowserWorkspace((latest) => ({
      ...latest,
      pettyCashFundCents: nextFundCents,
      pettyCashEntries: nextEntries,
    }), ws)
      .then((saved) => {
        setWs(saved);
        setSaveStatus('saved');
      })
      .catch(() => setSaveStatus('error'));
  };

  const handleReload = async () => {
    const loaded = await loadBrowserWorkspace();
    setWs(loaded);
    if (typeof loaded.pettyCashFundCents === 'number') setOpeningFundDollars((loaded.pettyCashFundCents / 100).toFixed(2));
    {
      setEntries(loaded.pettyCashEntries ?? []);
      setViewingSample(false);
      setVoucherNo(getNextPettyCashVoucherNo(loaded.pettyCashEntries ?? []));
    }
    setTabConflict(null);
    showSuccess('Reloaded latest petty cash log from the other tab.');
  };

  const handleAdd = () => {
    const cents = Math.round((Number(amount) || 0) * 100);
    if (cents <= 0 || !payee.trim()) {
      showError('Enter a payee and positive dollar amount.');
      return;
    }
    if (cents > MAX_VOUCHER_CENTS) {
      showError('Amount exceeds the $10,000,000.00 per-voucher limit. Check for extra digits.');
      return;
    }
    const base = viewingSample ? [] : entries;
    const resolvedVoucher = voucherNo.trim() || getNextPettyCashVoucherNo(base);
    const item: PettyCashEntry = {
      entryId: `pc-${Date.now()}`,
      date,
      voucherNo: resolvedVoucher,
      type,
      payee: payee.trim(),
      category: type === 'replenishment' ? 'Replenishment' : category,
      description: description.trim() || payee.trim(),
      amountCents: cents,
      receiptAttached: type === 'replenishment' ? true : receiptAttached,
    };
    const nextList = [...base, item];
    persist(nextList);
    setNewestEntryId(item.entryId);
    setPayee('');
    setDescription('');
    setVoucherNo(getNextPettyCashVoucherNo(nextList));
    showSuccess(
      viewingSample
        ? `Started your personal petty cash log with voucher ${item.voucherNo} (${formatCents(cents)}).`
        : `Recorded voucher ${item.voucherNo} (${type === 'disbursement' ? '-' : '+'}${formatCents(cents)}).`
    );
  };

  const startEdit = (entry: PettyCashEntry) => {
    setErrMsg(null);
    setMsg(null);
    setEditingId(entry.entryId);
    setEditDraft({
      date: entry.date,
      voucherNo: entry.voucherNo,
      type: entry.type,
      payee: entry.payee,
      category: entry.category,
      description: entry.description,
      amountDollars: (entry.amountCents / 100).toFixed(2),
    });
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEditDraft(null);
  };

  const saveEdit = () => {
    if (!editingId || !editDraft) return;
    const cents = Math.round((Number(editDraft.amountDollars) || 0) * 100);
    if (cents <= 0 || !editDraft.payee.trim()) {
      showError('Enter a payee and positive dollar amount.');
      return;
    }
    if (cents > MAX_VOUCHER_CENTS) {
      showError('Amount exceeds the $10,000,000.00 per-voucher limit. Check for extra digits.');
      return;
    }
    const next = entries.map((e) =>
      e.entryId === editingId
        ? {
            ...e,
            date: editDraft.date,
            voucherNo: editDraft.voucherNo.trim() || e.voucherNo,
            type: editDraft.type,
            payee: editDraft.payee.trim(),
            category: editDraft.type === 'replenishment' ? 'Replenishment' : editDraft.category,
            description: editDraft.description.trim() || editDraft.payee.trim(),
            amountCents: cents,
          }
        : e
    );
    setEditingId(null);
    setEditDraft(null);
    if (viewingSample) {
      setEntries(next);
      showSuccess('Updated voucher in sample preview.');
      return;
    }
    persist(next);
    setVoucherNo(getNextPettyCashVoucherNo(next));
    showSuccess('Updated petty cash voucher.');
  };

  const handleDelete = (entryId: string) => {
    const next = entries.filter((e) => e.entryId !== entryId);
    if (editingId === entryId) {
      setEditingId(null);
      setEditDraft(null);
    }
    if (viewingSample) {
      setEntries(next);
      return;
    }
    persist(next);
    setVoucherNo(getNextPettyCashVoucherNo(next));
    showSuccess('Removed petty cash voucher.');
  };

  const handleToggleReceipt = (entryId: string) => {
    const next = entries.map((e) => (e.entryId === entryId ? { ...e, receiptAttached: !e.receiptAttached } : e));
    if (viewingSample) {
      setEntries(next);
      return;
    }
    persist(next);
  };

  const handleExportXlsx = async () => {
    setExporting('xlsx');
    try {
      const { buildPettyCashWorkbook } = await import('../core/exporters/xlsx');
      const buf = await buildPettyCashWorkbook(openingFundCents, summary.rows, { custodian });
      triggerBinaryDownload('petty-cash-log-filled.xlsx', buf, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      showSuccess('Downloaded filled petty cash XLSX workbook with running balance formulas.');
    } finally {
      setExporting(null);
    }
  };

  const handleExportPdf = async () => {
    setExporting('pdf');
    try {
      const { buildPettyCashPdf } = await import('../core/exporters/pdf');
      const bytes = await buildPettyCashPdf({ title: 'Petty Cash Log (Filled)', custodian, summary });
      triggerBinaryDownload('petty-cash-log-filled.pdf', bytes, 'application/pdf');
      showSuccess('Downloaded filled US Letter petty cash PDF with custodian signature lines.');
    } finally {
      setExporting(null);
    }
  };

  const handleExportCsv = () => {
    triggerTextDownload('petty-cash-log-filled.csv', exportPettyCashCsv(summary));
    showSuccess('Downloaded UTF-8 BOM petty cash CSV.');
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {tabConflict && (
        <div className="banner banner-warn" role="alert">
          <span><strong>Updated in another tab:</strong> Reload latest petty cash entries or keep editing here.</span>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button type="button" className="btn-forest btn-sm" onClick={handleReload}>Reload latest</button>
            <button type="button" className="btn-white btn-sm" onClick={() => setTabConflict(null)}>Keep mine</button>
          </div>
        </div>
      )}
      {wsLoaded && viewingSample && (
        <div className="banner banner-warn" role="status">
          <span><strong>Sample preview:</strong> Sample vouchers are not saved locally. Recording your first voucher starts your clean petty cash ledger.</span>
          <button type="button" className="btn-white btn-sm" onClick={() => persist([])}>Start blank</button>
        </div>
      )}
      {summary.isNegative && (
        <div className="banner banner-err" role="alert">
          <strong>Negative cash box balance ({formatCents(summary.endingBalanceCents)}):</strong> Disbursements exceed the opening fund plus replenishments. Verify vouchers or record a replenishment.
        </div>
      )}
      {errMsg && <div className="banner banner-err" role="alert">{errMsg}</div>}
      {msg && <div className="banner banner-ok" role="status">{msg}</div>}

      {/* Summary Cards */}
      <div className="kpi-grid">
        <div className="kpi-card"><div className="kpi-label">Opening imprest fund</div><strong className="kpi-value">{formatCents(animOpening)}</strong></div>
        <div className="kpi-card"><div className="kpi-label">Total disbursed</div><strong className="kpi-value">{formatCents(animDisbursed)}</strong></div>
        <div className="kpi-card"><div className="kpi-label">Ending cash balance</div><strong className="kpi-value" style={{ color: summary.isNegative ? 'var(--err)' : 'var(--forest)' }}>{formatCents(animEnding)}</strong></div>
        <div className="kpi-card is-accent"><div className="kpi-label">Replenishment needed</div><strong className="kpi-value">{formatCents(animReplenish)}</strong><div className="kpi-sub">{summary.missingReceiptCount} missing {summary.missingReceiptCount === 1 ? 'receipt' : 'receipts'}</div></div>
      </div>

      {/* Imprest Cash Box Level Indicator */}
      <div className="panel">
        <div className="panel-body" style={{ padding: '14px 20px' }}>
          <div className="progress-meta">
            <span><strong>Imprest cash remaining</strong> ({cashRemainingPct}% of opening fund)</span>
            <span className="tnum">{formatCents(summary.endingBalanceCents)} on hand / {formatCents(summary.openingFundCents)} target</span>
          </div>
          <div className="bar-track" aria-hidden="true">
            <div
              className={`bar-fill ${summary.isNegative ? 'is-err' : cashRemainingPct < 30 ? 'is-copper' : ''}`}
              style={{ width: `${summary.isNegative ? 100 : cashRemainingPct}%` }}
            />
          </div>
        </div>
      </div>

      {/* Fund Setup & Export Bar */}
      <div className="panel">
        <div className="panel-top">
          <strong>Custodian &amp; export</strong>
          <span style={{ fontSize: 'var(--t-sm)', color: 'var(--muted)' }}>
            {viewingSample ? 'Sample preview' : !ws ? 'Storage unavailable' : !ws.autoSave ? 'Session only' : saveStatus === 'saving' ? 'Saving...' : saveStatus === 'error' ? 'Not saved. Reload latest data.' : 'Saved locally'}
          </span>
        </div>
        <div className="panel-body" style={{ display: 'flex', justifyContent: 'space-between', gap: '14px', flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
            <label className="cf">Custodian<div className="input-unit"><input value={custodian} onChange={(e) => setCustodian(e.target.value)} /></div></label>
            <label className="cf">Opening fund ($)<div className="input-unit"><input type="number" step="0.01" min="0" value={openingFundDollars} onChange={(e) => setOpeningFundDollars(e.target.value)} onBlur={() => { if (!viewingSample) persist(entries, Math.max(0, Math.round((Number(openingFundDollars) || 0) * 100))); }} className="tnum" /></div></label>
          </div>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button type="button" className="btn-forest btn-sm" onClick={handleExportXlsx} disabled={exporting !== null}>{exporting === 'xlsx' ? 'Building XLSX...' : 'Export XLSX'}</button>
            <button type="button" className="btn-white btn-sm" onClick={handleExportPdf} disabled={exporting !== null}>{exporting === 'pdf' ? 'Building PDF...' : 'Export PDF'}</button>
            <button type="button" className="btn-white btn-sm" onClick={handleExportCsv}>Export CSV</button>
            <a className="btn-white btn-sm" href="/downloads/petty-cash-log-template.pdf" download>Blank PDF</a>
            <a className="btn-white btn-sm" href="/downloads/petty-cash-log-template.xlsx" download>Blank XLSX</a>
          </div>
        </div>
      </div>

      {/* Add Voucher */}
      <div className="panel">
        <div className="panel-top"><strong>Add petty cash voucher</strong></div>
        <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(175px, 100%), 1fr))', gap: '12px', alignItems: 'end' }}>
            <label className="cf">Date<div className="input-unit"><input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div></label>
            <label className="cf">Voucher #<div className="input-unit"><input value={voucherNo} onChange={(e) => setVoucherNo(e.target.value)} /></div></label>
            <label className="cf">Type<div className="input-unit"><select value={type} onChange={(e) => setType(e.target.value as 'disbursement' | 'replenishment')}><option value="disbursement">Cash Out</option><option value="replenishment">Replenish (Cash In)</option></select></div></label>
            <label className="cf">Payee<div className="input-unit"><input placeholder="Vendor or staff" value={payee} onChange={(e) => setPayee(e.target.value)} /></div></label>
            <label className="cf">Category<div className="input-unit"><select value={category} onChange={(e) => setCategory(e.target.value)}>{PC_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}</select></div></label>
            <label className="cf">Description<div className="input-unit"><input placeholder="Purpose" value={description} onChange={(e) => setDescription(e.target.value)} /></div></label>
            <label className="cf">Amount ($)<div className="input-unit"><input type="number" step="0.01" min="0" value={amount} onChange={(e) => setAmount(e.target.value)} className="tnum" /></div></label>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap', paddingTop: '10px', borderTop: '1px solid var(--border)' }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: '7px', fontSize: 'var(--t-sm)', fontWeight: 600, cursor: 'pointer' }}>
              <input type="checkbox" checked={receiptAttached} onChange={(e) => setReceiptAttached(e.target.checked)} style={{ width: '16px', height: '16px', accentColor: 'var(--forest)' }} />
              Receipt on file
            </label>
            <button type="button" className="btn-forest" onClick={handleAdd}>Add voucher</button>
          </div>
        </div>
      </div>

      {/* Voucher Table */}
      <div className="panel">
        <div className="panel-top"><strong>Petty cash ledger ({summary.rows.length} {summary.rows.length === 1 ? 'voucher' : 'vouchers'})</strong></div>
        <div className="table-wrap">
          <table className="data-table">
            <thead><tr><th>Date</th><th>Voucher</th><th>Payee &amp; Description</th><th>Category</th><th>Receipt</th><th className="num">In</th><th className="num">Out</th><th className="num">Balance</th><th /></tr></thead>
            <tbody>
              {summary.rows.length === 0 ? (
                <tr><td colSpan={9} style={{ textAlign: 'center', padding: '24px', color: 'var(--muted)' }}>No vouchers logged yet.</td></tr>
              ) : (
                summary.rows.map((r) => {
                  const isEditing = editingId === r.entryId && editDraft !== null;
                  if (isEditing && editDraft) {
                    return (
                      <tr key={`edit-${r.entryId}`}>
                        <td><input type="date" aria-label="Edit voucher date" value={editDraft.date} onChange={(e) => setEditDraft({ ...editDraft, date: e.target.value })} style={{ height: '32px', border: '1px solid var(--border-input)', borderRadius: '6px', padding: '0 6px', width: '130px', background: '#FFF' }} /></td>
                        <td><input aria-label="Edit voucher number" value={editDraft.voucherNo} onChange={(e) => setEditDraft({ ...editDraft, voucherNo: e.target.value })} style={{ height: '32px', border: '1px solid var(--border-input)', borderRadius: '6px', padding: '0 6px', width: '78px', background: '#FFF' }} className="tnum" /></td>
                        <td>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                            <input aria-label="Edit payee" placeholder="Payee" value={editDraft.payee} onChange={(e) => setEditDraft({ ...editDraft, payee: e.target.value })} style={{ height: '30px', border: '1px solid var(--border-input)', borderRadius: '6px', padding: '0 6px', minWidth: '120px', background: '#FFF' }} />
                            <input aria-label="Edit description" placeholder="Description" value={editDraft.description} onChange={(e) => setEditDraft({ ...editDraft, description: e.target.value })} style={{ height: '30px', border: '1px solid var(--border-input)', borderRadius: '6px', padding: '0 6px', minWidth: '120px', background: '#FFF' }} />
                          </div>
                        </td>
                        <td>
                          <select aria-label="Edit voucher category" value={editDraft.category} onChange={(e) => setEditDraft({ ...editDraft, category: e.target.value })} style={{ height: '32px', border: '1px solid var(--border-input)', borderRadius: '6px', padding: '0 6px', background: '#FFF' }}>
                            {PC_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                          </select>
                        </td>
                        <td>
                          <select aria-label="Edit voucher type" value={editDraft.type} onChange={(e) => setEditDraft({ ...editDraft, type: e.target.value as 'disbursement' | 'replenishment' })} style={{ height: '32px', border: '1px solid var(--border-input)', borderRadius: '6px', padding: '0 6px', background: '#FFF' }}>
                            <option value="disbursement">Out</option>
                            <option value="replenishment">In</option>
                          </select>
                        </td>
                        <td className="num" colSpan={2}>
                          <input type="number" step="0.01" min="0" aria-label="Edit voucher amount" value={editDraft.amountDollars} onChange={(e) => setEditDraft({ ...editDraft, amountDollars: e.target.value })} className="tnum" style={{ height: '32px', border: '1px solid var(--border-input)', borderRadius: '6px', padding: '0 6px', width: '90px', textAlign: 'right', background: '#FFF' }} />
                        </td>
                        <td className="num" style={{ color: 'var(--muted)' }}>—</td>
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
                    <tr key={r.entryId} className={`${r.runningBalanceCents < 0 ? 'has-err' : ''} ${newestEntryId === r.entryId ? 'row-new' : ''}`}>
                      <td className="tnum">{r.date}</td>
                      <td className="tnum">{r.voucherNo}</td>
                      <td><strong>{r.payee}</strong><div style={{ fontSize: 'var(--t-sm)', color: 'var(--muted)' }}>{r.description}</div></td>
                      <td>{r.category}</td>
                      <td>
                        <button
                          type="button"
                          className="btn-white btn-sm"
                          onClick={() => handleToggleReceipt(r.entryId)}
                          style={{ color: r.receiptAttached ? 'var(--ok)' : 'var(--warn)', borderColor: r.receiptAttached ? '#ABEFC6' : '#F1D399' }}
                        >
                          {r.receiptAttached ? 'On file' : 'Missing'}
                        </button>
                      </td>
                      <td className="num">{r.type === 'replenishment' ? formatCents(r.amountCents) : '-'}</td>
                      <td className="num">{r.type === 'disbursement' ? formatCents(r.amountCents) : '-'}</td>
                      <td className="num" style={{ fontWeight: 700, color: r.runningBalanceCents < 0 ? 'var(--err)' : 'var(--forest)' }}>{formatCents(r.runningBalanceCents)}</td>
                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <div style={{ display: 'inline-flex', gap: '6px' }}>
                          <button type="button" className="btn-white btn-sm" onClick={() => startEdit(r)}>Edit</button>
                          <button type="button" className="btn-white btn-sm" onClick={() => handleDelete(r.entryId)}>Remove</button>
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
    </div>
  );
}
