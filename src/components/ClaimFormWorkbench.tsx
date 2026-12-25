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
  const [trips, setTrips] = useState<TripRecord[]>(SAMPLE_DATASETS.sales.slice(0, 2));
  const [claims, setClaims] = useState<ClaimRecord[]>([]);
  const [events, setEvents] = useState<ReimbursementEvent[]>([]);

  const [company, setCompany] = useState('Acme Field Services');
  const [employee, setEmployee] = useState('Jordan Lee');
  const [department, setDepartment] = useState('Operations');
  const [period, setPeriod] = useState('2026-06-30 to 2026-07-01');
  const [paper, setPaper] = useState<PaperSize>('LETTER');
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

  const validBusinessTrips = useMemo(() => {
    return trips.filter((t) => {
      if (t.purpose !== 'business') return false;
      if (t.inputMode === 'odometer' && (t.odometerEnd100 ?? 0) < (t.odometerStart100 ?? 0)) return false;
      return true;
    });
  }, [trips]);

  const excludedCount = trips.length - validBusinessTrips.length;
  const companyRate = ws?.companyRate ?? 0.5;

  const claimedTotalCents = useMemo(() => {
    return validBusinessTrips.reduce((sum, t) => {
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
  }, [validBusinessTrips, companyRate]);

  const activeClaim: ClaimRecord = claims[0] ?? {
    claimId: 'claim-draft-1',
    sourceId: 'workspace-trips',
    status: 'draft',
    claimedCents: claimedTotalCents,
    approvedCents: null,
    revision: 1,
    createdAt: '2026-07-01',
  };

  const reconciliation = reconcileClaim(activeClaim, events);

  const handleConfirmSubmitted = () => {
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
    persistClaims(next, events);
    setMsg(`Self-recorded claim marked submitted (${formatCents(submitted.claimedCents)}). Note: this tool does not submit to your employer.`);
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
    const bytes = await buildMileagePdf({
      title: 'Employee Mileage Reimbursement Form',
      subtitle: 'Self-recorded claim form with signature block. Not an online approval submission.',
      paper,
      trips: validBusinessTrips,
      companyRate,
      includeSignature: true,
      metaFields: [
        ['Company', company],
        ['Employee', employee],
        ['Department', department],
        ['Period', period],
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
      trips: validBusinessTrips,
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
        <div className="banner banner-warn">
          <span>
            {excludedCount} non-business or invalid trip(s) are automatically excluded from this formal claim form. Resolve errors in the <a href="/irs-mileage-log-template/" style={{ color: 'var(--forest)', fontWeight: 700 }}>Mileage log</a> if needed.
          </span>
        </div>
      )}

      {/* A / B / N Control Strip */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: '14px' }}>
        <div className="panel"><div className="panel-body"><div style={{ fontSize: 'var(--t-sm)', color: 'var(--muted)' }}>Claimed (A)</div><strong className="tnum" style={{ fontSize: '1.5rem', color: 'var(--forest)' }}>{formatCents(reconciliation.claimedCents)}</strong></div></div>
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
        <div className="panel-body" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '14px' }}>
          <label className="cf">Company<div className="input-unit"><input value={company} onChange={(e) => setCompany(e.target.value)} /></div></label>
          <label className="cf">Employee<div className="input-unit"><input value={employee} onChange={(e) => setEmployee(e.target.value)} /></div></label>
          <label className="cf">Department<div className="input-unit"><input value={department} onChange={(e) => setDepartment(e.target.value)} /></div></label>
          <label className="cf">Period<div className="input-unit"><input value={period} onChange={(e) => setPeriod(e.target.value)} /></div></label>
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

      {/* Included Trips */}
      <div className="panel">
        <div className="panel-top"><strong>Included business trips ({validBusinessTrips.length})</strong></div>
        <div className="table-wrap">
          <table className="data-table">
            <thead><tr><th>Date</th><th>Vehicle</th><th>Route</th><th className="num">Miles</th><th className="num">Parking</th></tr></thead>
            <tbody>
              {validBusinessTrips.map((t) => (
                <tr key={t.tripId}>
                  <td className="tnum">{t.incurredDate}</td>
                  <td>{t.vehicleId}</td>
                  <td><strong>{t.route}</strong></td>
                  <td className="num">{formatMiles(t.roundTrip ? t.miles100 * 2 : t.miles100)}</td>
                  <td className="num">{formatCents(t.parkingTollsCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
