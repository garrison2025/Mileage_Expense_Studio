import React, { useEffect, useMemo, useState } from 'react';
import {
  loadBrowserWorkspace,
  SAMPLE_DATASETS,
  saveBrowserWorkspace,
  type WorkspaceState,
} from '../core/browser-workspace';
import {
  reconcileClaim,
  recordReimbursementEvent,
  voidUnpaidClaim,
  type ClaimRecord,
  type ReimbursementEvent,
} from '../core/claims';
import { buildMileagePdf, type PaperSize } from '../core/exporters/pdf';
import { buildClaimFormWorkbook, triggerBinaryDownload } from '../core/exporters/xlsx';
import type { TripRecord } from '../core/ledger';
import { calculateTrip } from '../core/calculator';
import { formatCents, formatMiles } from '../core/money';

export default function ClaimFormWorkbench() {
  const [ws, setWs] = useState<WorkspaceState | null>(null);
  const [trips, setTrips] = useState<TripRecord[]>(SAMPLE_DATASETS.sales);
  const [claims, setClaims] = useState<ClaimRecord[]>([]);
  const [events, setEvents] = useState<ReimbursementEvent[]>([]);

  const [company, setCompany] = useState('Acme Field Services');
  const [employee, setEmployee] = useState('Jordan Lee');
  const [department, setDepartment] = useState('Operations');
  const [fromDate, setFromDate] = useState('2026-06-01');
  const [toDate, setToDate] = useState('2026-07-31');
  const [signDate, setSignDate] = useState('2026-07-06');
  const [attachments, setAttachments] = useState('Parking receipts, Mileage log export');
  const [paper, setPaper] = useState<PaperSize>('LETTER');
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({});
  const [confirmExcluded, setConfirmExcluded] = useState(false);

  const [approvedInput, setApprovedInput] = useState('');
  const [payInput, setPayInput] = useState('20.00');
  const [refundInput, setRefundInput] = useState('5.00');
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    loadBrowserWorkspace().then((loaded) => {
      setWs(loaded);
      if (loaded.trips.length > 0) setTrips(loaded.trips);
      setClaims(loaded.claims);
      setEvents(loaded.reimbursements);
    });
  }, []);

  const persistClaims = (nextClaims: ClaimRecord[], nextEvents: ReimbursementEvent[]) => {
    setClaims(nextClaims);
    setEvents(nextEvents);
    if (ws && ws.autoSave) {
      const updated = { ...ws, claims: nextClaims, reimbursements: nextEvents };
      setWs(updated);
      saveBrowserWorkspace(updated).catch(() => {});
    }
  };

  const tripsInRange = useMemo(() => {
    return trips.filter((t) => {
      if (fromDate && t.incurredDate < fromDate) return false;
      if (toDate && t.incurredDate > toDate) return false;
      return true;
    });
  }, [trips, fromDate, toDate]);

  const validBusinessTrips = useMemo(() => {
    return tripsInRange.filter((t) => {
      if (t.purpose !== 'business') return false;
      if (t.inputMode === 'odometer' && (t.odometerEnd100 ?? 0) < (t.odometerStart100 ?? 0)) return false;
      return true;
    });
  }, [tripsInRange]);

  const selectedBusinessTrips = useMemo(() => {
    return validBusinessTrips.filter((t) => selectedIds[t.tripId] !== false);
  }, [validBusinessTrips, selectedIds]);

  const excludedCount = tripsInRange.length - validBusinessTrips.length;
  const companyRate = ws?.companyRate ?? 0.5;
  const period = `${fromDate || 'Start'} to ${toDate || 'End'}`;

  const claimedTotalCents = useMemo(() => {
    return selectedBusinessTrips.reduce((sum, t) => {
      const c = calculateTrip({
        incurredDate: t.incurredDate,
        purpose: t.purpose,
        inputMode: t.inputMode,
        miles: t.inputMode === 'odometer' ? undefined : t.miles100 / 100,
        roundTrip: t.roundTrip,
        odometerStart: t.odometerStart100 !== null && t.odometerStart100 !== undefined ? t.odometerStart100 / 100 : undefined,
        odometerEnd: t.odometerEnd100 !== null && t.odometerEnd100 !== undefined ? t.odometerEnd100 / 100 : undefined,
        companyRateDollarsPerMile: companyRate,
        parkingTollsCents: t.parkingTollsCents,
      });
      return sum + (c.employer.totalCents ?? 0);
    }, 0);
  }, [selectedBusinessTrips, companyRate]);

  const [draftMode, setDraftMode] = useState(false);

  const activeClaim: ClaimRecord = !draftMode && claims[0]
    ? claims[0]
    : {
        claimId: 'claim-draft-1',
        sourceId: 'workspace-trips',
        status: 'draft',
        claimedCents: claimedTotalCents,
        approvedCents: null,
        revision: 1,
        createdAt: new Date().toISOString().slice(0, 10),
      };

  const activeEvents = events.filter((e) => e.claimId === activeClaim.claimId);
  const reconciliation = reconcileClaim(activeClaim, activeEvents);
  const hasSelectionDiff = !draftMode && claims.length > 0 && activeClaim.claimedCents !== claimedTotalCents;

  const ensureExclusionConfirmed = () => {
    if (excludedCount > 0 && !confirmExcluded) {
      setMsg(`Please check the confirmation box below acknowledging ${excludedCount} excluded non-business or invalid trip(s) before submitting or exporting.`);
      return false;
    }
    return true;
  };

  const toggleTrip = (tripId: string) => {
    setSelectedIds((prev) => ({ ...prev, [tripId]: prev[tripId] === false ? true : false }));
  };

  const handleConfirmSubmitted = () => {
    if (!ensureExclusionConfirmed()) return;
    const submitted: ClaimRecord = {
      claimId: activeClaim.claimId === 'claim-draft-1' ? `cl-${Date.now()}` : activeClaim.claimId,
      sourceId: 'workspace-trips',
      status: 'submitted',
      claimedCents: claimedTotalCents,
      approvedCents: approvedInput.trim() === '' ? null : Math.round(Number(approvedInput) * 100),
      revision: activeClaim.revision + 1,
      createdAt: new Date().toISOString().slice(0, 10),
    };
    const next = [submitted, ...claims.filter((c) => c.claimId !== activeClaim.claimId)];
    setDraftMode(false);
    persistClaims(next, events);
    setMsg(`Self-recorded claim marked submitted (${formatCents(submitted.claimedCents)}). Note: this tool does not submit to your employer.`);
  };

  const handleNewDraft = () => {
    setDraftMode(true);
    setApprovedInput('');
    setMsg(`Started a new draft claim from ${selectedBusinessTrips.length} selected trip(s) (${formatCents(claimedTotalCents)}).`);
  };

  const handleRecordApproval = () => {
    if (approvedInput.trim() === '') {
      setMsg('Enter an approved dollar amount (blank approval is treated as pending review, not $0).');
      return;
    }
    const cents = Math.round(Number(approvedInput) * 100);
    if (!Number.isFinite(cents) || cents < 0 || cents > activeClaim.claimedCents) {
      setMsg('Approved amount must be between $0.00 and the claimed amount (A).');
      return;
    }
    const updated: ClaimRecord = { ...activeClaim, status: 'approved', approvedCents: cents, revision: activeClaim.revision + 1 };
    const next = [updated, ...claims.filter((c) => c.claimId !== activeClaim.claimId)];
    persistClaims(next, events);
    setMsg(`Recorded approved amount: ${formatCents(cents)}.`);
  };

  const handleAddPayment = () => {
    const cents = Math.round(Number(payInput) * 100);
    if (!Number.isFinite(cents) || cents <= 0) {
      setMsg('Payment amount must be greater than $0.00.');
      return;
    }
    const ev: ReimbursementEvent = {
      eventId: `pay-${Date.now()}`,
      claimId: activeClaim.claimId,
      type: 'payment',
      amountCents: cents,
      date: new Date().toISOString().slice(0, 10),
      idempotencyKey: `idem-pay-${activeClaim.claimId}-${cents}-${Date.now()}`,
    };
    const res = recordReimbursementEvent(events, ev);
    if (!res.ok) {
      setMsg(res.error ?? 'Could not record payment.');
      return;
    }
    if (claims.length === 0) persistClaims([activeClaim], res.events);
    else persistClaims(claims, res.events);
    setMsg(`Recorded confirmed payout of ${formatCents(cents)}.`);
  };

  const handleAddRefund = () => {
    const originalPay = events.find((e) => e.claimId === activeClaim.claimId && e.type === 'payment');
    if (!originalPay) {
      setMsg('Cannot record a refund before a payment exists on this claim.');
      return;
    }
    const cents = Math.round(Number(refundInput) * 100);
    const res = recordReimbursementEvent(events, {
      eventId: `ref-${Date.now()}`,
      claimId: activeClaim.claimId,
      type: 'refund',
      amountCents: cents,
      date: new Date().toISOString().slice(0, 10),
      reversesEventId: originalPay.eventId,
      idempotencyKey: `idem-ref-${Date.now()}`,
    });
    if (!res.ok) {
      setMsg(res.error ?? 'Refund rejected.');
      return;
    }
    persistClaims(claims, res.events);
    setMsg(`Recorded refund of ${formatCents(cents)} against payment ${originalPay.eventId}.`);
  };

  const handleVoid = () => {
    const res = voidUnpaidClaim(claims, events, activeClaim.claimId);
    if (!res.ok) {
      setMsg(res.error ?? 'Cannot void claim.');
      return;
    }
    persistClaims(res.claims, events);
    setMsg('Unpaid claim voided and source quota released.');
  };

  const handleExportPdf = async () => {
    if (!ensureExclusionConfirmed()) return;
    const bytes = await buildMileagePdf({
      title: 'Employee Mileage Reimbursement Form',
      subtitle: 'Self-recorded claim form with signature block. Not an online approval submission.',
      paper,
      trips: selectedBusinessTrips,
      companyRate,
      includeSignature: true,
      metaFields: [
        ['Company', company],
        ['Employee', employee],
        ['Department', department],
        ['Period', period],
        ['Signature date', signDate],
        ['Attachments', attachments || 'None listed'],
      ],
      summaryLines: [
        ['Claimed Amount (A)', formatCents(reconciliation.claimedCents)],
        ['Approved Amount (B)', reconciliation.approvedCents === null ? 'Pending review' : formatCents(reconciliation.approvedCents)],
        ['Net Paid (N)', formatCents(reconciliation.netPaidCents)],
        ['Balance Due', reconciliation.dueCents === null ? 'Pending reconciliation' : formatCents(reconciliation.dueCents)],
      ],
    });
    triggerBinaryDownload(`mileage-reimbursement-form-${paper.toLowerCase()}.pdf`, bytes, 'application/pdf');
    setMsg(`Downloaded filled ${paper} PDF with signature block.`);
  };

  const handleExportXlsx = async () => {
    const buf = await buildClaimFormWorkbook({
      company,
      employee,
      department,
      period,
      trips: selectedBusinessTrips,
      companyRate,
      approvedCents: reconciliation.approvedCents,
      netPaidCents: reconciliation.netPaidCents,
    });
    triggerBinaryDownload('mileage-reimbursement-form-filled.xlsx', buf, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    setMsg('Downloaded filled XLSX reimbursement form.');
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      {msg && <div className="banner banner-ok" role="status">{msg}</div>}
      {excludedCount > 0 && (
        <div className="banner banner-warn" style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap', alignItems: 'center' }}>
          <span>
            {excludedCount} non-business or invalid trip(s) in this period are excluded from the formal claim. Resolve issues in the <a href="/irs-mileage-log-template/" style={{ color: 'var(--forest)', fontWeight: 700 }}>Mileage log</a> if needed.
          </span>
          <label style={{ display: 'inline-flex', gap: '6px', alignItems: 'center', fontWeight: 600, cursor: 'pointer' }}>
            <input type="checkbox" checked={confirmExcluded} onChange={(e) => setConfirmExcluded(e.target.checked)} />
            Confirm excluding {excludedCount} trip(s)
          </label>
        </div>
      )}

      {/* A / B / N Control Strip */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: '14px' }}>
        <div className="panel">
          <div className="panel-body">
            <div style={{ fontSize: 'var(--t-sm)', color: 'var(--muted)' }}>Claimed (A)</div>
            <strong className="tnum" style={{ fontSize: '1.5rem', color: 'var(--forest)' }}>{formatCents(reconciliation.claimedCents)}</strong>
            {hasSelectionDiff && (
              <div style={{ fontSize: 'var(--t-sm)', color: 'var(--copper)', marginTop: '2px' }}>
                Selected trips: {formatCents(claimedTotalCents)}
              </div>
            )}
          </div>
        </div>
        <div className="panel"><div className="panel-body"><div style={{ fontSize: 'var(--t-sm)', color: 'var(--muted)' }}>Approved (B)</div><strong className="tnum" style={{ fontSize: '1.5rem', color: 'var(--forest)' }}>{reconciliation.approvedCents === null ? 'Pending' : formatCents(reconciliation.approvedCents)}</strong></div></div>
        <div className="panel"><div className="panel-body"><div style={{ fontSize: 'var(--t-sm)', color: 'var(--muted)' }}>Net paid (N)</div><strong className="tnum" style={{ fontSize: '1.5rem', color: 'var(--forest)' }}>{formatCents(reconciliation.netPaidCents)}</strong></div></div>
        <div className="panel"><div className="panel-body"><div style={{ fontSize: 'var(--t-sm)', color: 'var(--muted)' }}>Due / Overpaid</div><strong className="tnum" style={{ fontSize: '1.5rem', color: reconciliation.status === 'pending_reconciliation' ? 'var(--warn)' : 'var(--forest)' }}>{reconciliation.status === 'pending_reconciliation' ? 'Reconcile' : reconciliation.overpaidCents ? `Over ${formatCents(reconciliation.overpaidCents)}` : reconciliation.dueCents === null ? 'Pending' : formatCents(reconciliation.dueCents)}</strong></div></div>
      </div>

      {/* Form Metadata */}
      <div className="panel">
        <div className="panel-top">
          <strong>Claim details and export</strong>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <select value={paper} onChange={(e) => setPaper(e.target.value as PaperSize)} style={{ height: '34px', borderRadius: '7px', border: '1px solid var(--border-input)', padding: '0 8px' }}>
              <option value="LETTER">US Letter</option>
              <option value="A4">A4</option>
            </select>
            <button type="button" className="btn-forest btn-sm" onClick={handleExportPdf}>Export signed PDF</button>
            <button type="button" className="btn-white btn-sm" onClick={handleExportXlsx}>Export XLSX</button>
          </div>
        </div>
        <div className="panel-body" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '14px' }}>
          <label className="cf">Company<div className="input-unit"><input value={company} onChange={(e) => setCompany(e.target.value)} /></div></label>
          <label className="cf">Employee<div className="input-unit"><input value={employee} onChange={(e) => setEmployee(e.target.value)} /></div></label>
          <label className="cf">Department<div className="input-unit"><input value={department} onChange={(e) => setDepartment(e.target.value)} /></div></label>
          <label className="cf">Signature date<div className="input-unit"><input type="date" value={signDate} onChange={(e) => setSignDate(e.target.value)} /></div></label>
          <label className="cf">Period start<div className="input-unit"><input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} /></div></label>
          <label className="cf">Period end<div className="input-unit"><input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} /></div></label>
          <label className="cf" style={{ gridColumn: '1 / -1' }}>Attachments checklist / notes<div className="input-unit"><input value={attachments} onChange={(e) => setAttachments(e.target.value)} placeholder="e.g. Parking receipts, Toll statements, Mileage log export" /></div></label>
        </div>
      </div>

      {/* Self-recorded Approval & Payout Ledger */}
      <div className="panel">
        <div className="panel-top">
          <strong>Self-recorded approval and payment ledger</strong>
          <span style={{ fontSize: 'var(--t-sm)', color: 'var(--muted)' }}>Status: {reconciliation.status.replace('_', ' ')}</span>
        </div>
        <div className="panel-body" style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', alignItems: 'flex-end' }}>
          <button type="button" className="btn-forest btn-sm" onClick={handleConfirmSubmitted}>Mark submitted</button>
          {claims.length > 0 && (
            <button type="button" className="btn-white btn-sm" onClick={handleNewDraft}>New draft claim</button>
          )}
          <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
            <input type="number" step="0.01" placeholder="Approved $" value={approvedInput} onChange={(e) => setApprovedInput(e.target.value)} style={{ height: '34px', width: '120px', border: '1px solid var(--border-input)', borderRadius: '7px', padding: '0 8px' }} />
            <button type="button" className="btn-white btn-sm" onClick={handleRecordApproval}>Save approval</button>
          </div>
          <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
            <input type="number" step="0.01" value={payInput} onChange={(e) => setPayInput(e.target.value)} style={{ height: '34px', width: '100px', border: '1px solid var(--border-input)', borderRadius: '7px', padding: '0 8px' }} />
            <button type="button" className="btn-white btn-sm" onClick={handleAddPayment}>Record payment</button>
          </div>
          <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
            <input type="number" step="0.01" value={refundInput} onChange={(e) => setRefundInput(e.target.value)} style={{ height: '34px', width: '100px', border: '1px solid var(--border-input)', borderRadius: '7px', padding: '0 8px' }} />
            <button type="button" className="btn-white btn-sm" onClick={handleAddRefund}>Record refund</button>
          </div>
          <button type="button" className="btn-white btn-sm" onClick={handleVoid}>Void unpaid claim</button>
        </div>
        {events.length > 0 && (
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Date</th><th>Type</th><th className="num">Amount</th><th>Event ID</th></tr></thead>
              <tbody>
                {events.map((ev) => (
                  <tr key={ev.eventId}>
                    <td className="tnum">{ev.date}</td>
                    <td style={{ textTransform: 'capitalize' }}>{ev.type}</td>
                    <td className="num" style={{ fontWeight: 700 }}>{ev.type === 'refund' ? '-' : ''}{formatCents(ev.amountCents)}</td>
                    <td style={{ fontSize: 'var(--t-sm)', color: 'var(--muted)' }}>{ev.eventId}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Included Trips with checkboxes */}
      <div className="panel">
        <div className="panel-top">
          <strong>Select business trips for this claim ({selectedBusinessTrips.length} of {validBusinessTrips.length} selected)</strong>
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead><tr><th style={{ width: '40px' }}>Incl.</th><th>Date</th><th>Vehicle</th><th>Route</th><th className="num">Miles</th><th className="num">Parking</th></tr></thead>
            <tbody>
              {validBusinessTrips.length === 0 ? (
                <tr><td colSpan={6} style={{ textAlign: 'center', padding: '24px', color: 'var(--muted)' }}>No valid business trips in the selected date period.</td></tr>
              ) : (
                validBusinessTrips.map((t) => (
                  <tr key={t.tripId}>
                    <td><input type="checkbox" aria-label={`Include ${t.route}`} checked={selectedIds[t.tripId] !== false} onChange={() => toggleTrip(t.tripId)} /></td>
                    <td className="tnum">{t.incurredDate}</td>
                    <td>{t.vehicleId}</td>
                    <td><strong>{t.route}</strong></td>
                    <td className="num">{formatMiles(t.roundTrip ? t.miles100 * 2 : t.miles100)}</td>
                    <td className="num">{formatCents(t.parkingTollsCents)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
