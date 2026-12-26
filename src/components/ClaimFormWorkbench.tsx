import React, { useEffect, useMemo, useState } from 'react';
import {
  loadBrowserWorkspace,
  SAMPLE_DATASETS,
  subscribeWorkspaceUpdates,
  updateBrowserWorkspace,
  type WorkspaceState,
} from '../core/browser-workspace';
import {
  reconcileClaim,
  recordReimbursementEvent,
  voidUnpaidClaim,
  type ClaimRecord,
  type ReimbursementEvent,
} from '../core/claims';
import { triggerBinaryDownload } from '../core/exporters/download';
import type { PaperSize } from '../core/exporters/pdf';
import type { TripRecord } from '../core/ledger';
import { calculateTrip } from '../core/calculator';
import { formatCents, formatMiles } from '../core/money';
import { useAnimatedCents } from './useAnimatedCents';

function createClaimId(): string {
  return `cl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

export default function ClaimFormWorkbench() {
  const [ws, setWs] = useState<WorkspaceState | null>(null);
  const [wsLoaded, setWsLoaded] = useState(false);
  const [trips, setTrips] = useState<TripRecord[]>(SAMPLE_DATASETS.sales);
  const [viewingSample, setViewingSample] = useState(true);
  const [claims, setClaims] = useState<ClaimRecord[]>([]);
  const [events, setEvents] = useState<ReimbursementEvent[]>([]);
  const [tabConflict, setTabConflict] = useState<string | null>(null);
  const [exporting, setExporting] = useState<string | null>(null);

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

  const [draftMode, setDraftMode] = useState(false);
  const [draftClaimId, setDraftClaimId] = useState<string>('cl-draft');

  const [approvedInput, setApprovedInput] = useState('');
  const [payInput, setPayInput] = useState('20.00');
  const [refundInput, setRefundInput] = useState('5.00');
  const [msg, setMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const showSuccess = (text: string) => {
    setErrMsg(null);
    setMsg(text);
  };

  const showError = (text: string) => {
    setMsg(null);
    setErrMsg(text);
  };

  useEffect(() => {
    setDraftClaimId(createClaimId());
    loadBrowserWorkspace().then((loaded) => {
      setWs(loaded);
      if (loaded.trips.length > 0) {
        setTrips(loaded.trips);
        setViewingSample(false);
        const dates = loaded.trips.map((t) => t.incurredDate).filter(Boolean).sort();
        if (dates.length > 0) {
          setFromDate(dates[0]);
          setToDate(dates[dates.length - 1]);
        }
      }
      setClaims(loaded.claims);
      setEvents(loaded.reimbursements);
      setWsLoaded(true);
    });

    return subscribeWorkspaceUpdates((updatedAt) => {
      setTabConflict(updatedAt);
    });
  }, []);

  const handleReloadFromTab = async () => {
    const loaded = await loadBrowserWorkspace();
    setWs(loaded);
    if (loaded.trips.length > 0) {
      setTrips(loaded.trips);
      setViewingSample(false);
    }
    setClaims(loaded.claims);
    setEvents(loaded.reimbursements);
    setTabConflict(null);
    showSuccess('Reloaded latest trips and claims from the other tab.');
  };

  const persistState = (
    nextClaims: ClaimRecord[],
    nextEvents: ReimbursementEvent[],
    nextTrips: TripRecord[] = trips
  ) => {
    setClaims(nextClaims);
    setEvents(nextEvents);
    setTrips(nextTrips);
    if (ws && ws.autoSave && !viewingSample) {
      updateBrowserWorkspace((latest) => ({
        ...latest,
        trips: nextTrips,
        claims: nextClaims,
        reimbursements: nextEvents,
      }))
        .then(setWs)
        .catch(() => {});
    }
  };

  const activeClaim: ClaimRecord = !draftMode && claims[0]
    ? claims[0]
    : {
        claimId: draftClaimId,
        sourceId: 'workspace-trips',
        status: 'draft',
        claimedCents: 0,
        approvedCents: null,
        revision: 1,
        createdAt: new Date().toISOString().slice(0, 10),
      };

  const tripsInRange = useMemo(() => {
    return trips.filter((t) => {
      if (fromDate && t.incurredDate < fromDate) return false;
      if (toDate && t.incurredDate > toDate) return false;
      return true;
    });
  }, [trips, fromDate, toDate]);

  // Valid business trips not claimed by a DIFFERENT active claim
  const activeClaimIds = useMemo(
    () => new Set(claims.filter((c) => c.status !== 'voided').map((c) => c.claimId)),
    [claims]
  );

  const validBusinessTrips = useMemo(() => {
    return tripsInRange.filter((t) => {
      if (t.purpose !== 'business') return false;
      if (t.inputMode === 'odometer' && (t.odometerEnd100 ?? 0) < (t.odometerStart100 ?? 0)) return false;
      return true;
    });
  }, [tripsInRange]);

  const claimableBusinessTrips = useMemo(() => {
    return validBusinessTrips.filter(
      (t) => !t.linkedClaimId || !activeClaimIds.has(t.linkedClaimId) || t.linkedClaimId === activeClaim.claimId
    );
  }, [validBusinessTrips, activeClaimIds, activeClaim.claimId]);

  const selectedBusinessTrips = useMemo(() => {
    return claimableBusinessTrips.filter((t) => selectedIds[t.tripId] !== false);
  }, [claimableBusinessTrips, selectedIds]);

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

  const effectiveActiveClaim: ClaimRecord =
    activeClaim.status === 'draft'
      ? { ...activeClaim, claimedCents: claimedTotalCents }
      : activeClaim;

  const activeEvents = events.filter((e) => e.claimId === effectiveActiveClaim.claimId);
  const reconciliation = reconcileClaim(effectiveActiveClaim, activeEvents);
  const hasSelectionDiff = !draftMode && claims.length > 0 && effectiveActiveClaim.claimedCents !== claimedTotalCents;

  const animClaimed = useAnimatedCents(reconciliation.claimedCents);
  const animApproved = useAnimatedCents(reconciliation.approvedCents);
  const animPaid = useAnimatedCents(reconciliation.netPaidCents);
  const animDue = useAnimatedCents(reconciliation.overpaidCents ? reconciliation.overpaidCents : reconciliation.dueCents);
  const targetBasisCents = reconciliation.approvedCents ?? reconciliation.claimedCents;
  const paidPct = targetBasisCents > 0
    ? Math.max(0, Math.min(100, Math.round((reconciliation.netPaidCents / targetBasisCents) * 100)))
    : 0;

  const bindTripsToClaim = (claimId: string): { nextTrips: TripRecord[]; boundCount: number } => {
    const selectedSet = new Set(selectedBusinessTrips.map((t) => t.tripId));
    const nextTrips: TripRecord[] = trips.map((t) => {
      if (selectedSet.has(t.tripId)) {
        const snap = calculateTrip({
          incurredDate: t.incurredDate,
          purpose: t.purpose,
          inputMode: t.inputMode,
          miles: t.inputMode === 'odometer' ? undefined : t.miles100 / 100,
          roundTrip: t.roundTrip,
          odometerStart: t.odometerStart100 !== null && t.odometerStart100 !== undefined ? t.odometerStart100 / 100 : undefined,
          odometerEnd: t.odometerEnd100 !== null && t.odometerEnd100 !== undefined ? t.odometerEnd100 / 100 : undefined,
        });
        return {
          ...t,
          linkedClaimId: claimId,
          frozenRateCents100: t.frozenRateCents100 ?? snap.irs.rate?.rateCents100 ?? null,
          frozenRateLabel: t.frozenRateLabel ?? snap.irs.rate?.label ?? null,
          revision: t.revision + 1,
        };
      }
      if (t.linkedClaimId === claimId) {
        return { ...t, linkedClaimId: null, revision: t.revision + 1 };
      }
      return t;
    });
    return { nextTrips, boundCount: selectedSet.size };
  };

  const ensureRealDataAndExclusions = () => {
    if (viewingSample) {
      showError('You are viewing sample trips. Add your own trips in the Calculator or Mileage log first, or click "Use sample trips as local draft" above to test claim persistence.');
      return false;
    }
    if (excludedCount > 0 && !confirmExcluded) {
      showError(`Please check the confirmation box acknowledging ${excludedCount} excluded non-business or invalid trip(s) before submitting or exporting.`);
      return false;
    }
    if (selectedBusinessTrips.length === 0) {
      showError('Select at least one unclaimed business trip for this claim.');
      return false;
    }
    return true;
  };

  const handleAdoptSampleTrips = () => {
    const cleanCopies: TripRecord[] = SAMPLE_DATASETS.sales.map((t, i) => ({
      ...t,
      tripId: `local-smp-${Date.now()}-${i}`,
      linkedClaimId: null,
    }));
    setViewingSample(false);
    setTrips(cleanCopies);
    if (ws && ws.autoSave) {
      updateBrowserWorkspace((latest) => ({ ...latest, trips: cleanCopies }))
        .then(setWs)
        .catch(() => {});
    }
    showSuccess('Copied sample trips into your local browser workspace. You can now submit claims and record payouts.');
  };

  const toggleTrip = (tripId: string) => {
    setSelectedIds((prev) => ({ ...prev, [tripId]: prev[tripId] === false ? true : false }));
  };

  const handleConfirmSubmitted = () => {
    if (!ensureRealDataAndExclusions()) return;
    let nextApproved = effectiveActiveClaim.approvedCents;
    if (approvedInput.trim() !== '') {
      const parsedApproved = Math.round(Number(approvedInput) * 100);
      if (!Number.isFinite(parsedApproved) || parsedApproved < 0 || parsedApproved > claimedTotalCents) {
        showError('Approved amount must be between $0.00 and the claimed amount (A).');
        return;
      }
      nextApproved = parsedApproved;
    }
    // Keep stable claimId so any payment recorded earlier stays validly linked (prevents broken refs in backup!)
    const stableId = effectiveActiveClaim.claimId;
    const submitted: ClaimRecord = {
      claimId: stableId,
      sourceId: 'workspace-trips',
      status: 'submitted',
      claimedCents: claimedTotalCents,
      approvedCents: nextApproved,
      revision: effectiveActiveClaim.revision + 1,
      createdAt: effectiveActiveClaim.createdAt || new Date().toISOString().slice(0, 10),
    };

    const { nextTrips, boundCount } = bindTripsToClaim(stableId);
    const nextClaims = [submitted, ...claims.filter((c) => c.claimId !== stableId)];
    setDraftMode(false);
    persistState(nextClaims, events, nextTrips);
    showSuccess(`Self-recorded claim ${stableId} marked submitted (${formatCents(submitted.claimedCents)}) and linked to ${boundCount} trip(s). This tool does not submit to your employer.`);
  };

  const handleNewDraft = () => {
    setDraftClaimId(createClaimId());
    setDraftMode(true);
    setApprovedInput('');
    showSuccess('Started a new draft claim. Unclaimed business trips in this period are ready for selection.');
  };

  const handleRecordApproval = () => {
    if (viewingSample) {
      showError('Log real trips first (or adopt the sample as local draft) before recording approval.');
      return;
    }
    if (approvedInput.trim() === '') {
      showError('Enter an approved dollar amount (blank approval is treated as pending review, not $0).');
      return;
    }
    const cents = Math.round(Number(approvedInput) * 100);
    if (!Number.isFinite(cents) || cents < 0 || cents > effectiveActiveClaim.claimedCents) {
      showError('Approved amount must be between $0.00 and the claimed amount (A).');
      return;
    }
    const claimExists = claims.some((c) => c.claimId === effectiveActiveClaim.claimId);
    const updated: ClaimRecord = {
      ...effectiveActiveClaim,
      status: 'approved',
      approvedCents: cents,
      revision: effectiveActiveClaim.revision + 1,
    };
    const nextTrips = claimExists ? trips : bindTripsToClaim(updated.claimId).nextTrips;
    const nextClaims = [updated, ...claims.filter((c) => c.claimId !== updated.claimId)];
    setDraftMode(false);
    persistState(nextClaims, events, nextTrips);
    showSuccess(`Recorded approved amount: ${formatCents(cents)}.`);
  };

  const handleAddPayment = () => {
    if (viewingSample) {
      showError('Log real trips first (or adopt the sample as local draft) before recording a payout.');
      return;
    }
    const cents = Math.round(Number(payInput) * 100);
    if (!Number.isFinite(cents) || cents <= 0) {
      showError('Payment amount must be greater than $0.00.');
      return;
    }
    const claimExists = claims.some((c) => c.claimId === effectiveActiveClaim.claimId);
    const claimForEvent: ClaimRecord = !claimExists && effectiveActiveClaim.status === 'draft'
      ? { ...effectiveActiveClaim, status: 'submitted', revision: effectiveActiveClaim.revision + 1 }
      : effectiveActiveClaim;
    const ev: ReimbursementEvent = {
      eventId: `pay-${Date.now()}`,
      claimId: claimForEvent.claimId,
      type: 'payment',
      amountCents: cents,
      date: new Date().toISOString().slice(0, 10),
      idempotencyKey: `idem-pay-${claimForEvent.claimId}-${cents}-${Date.now()}`,
    };
    const res = recordReimbursementEvent(events, ev);
    if (!res.ok) {
      showError(res.error ?? 'Could not record payment.');
      return;
    }
    const nextTrips = claimExists ? trips : bindTripsToClaim(claimForEvent.claimId).nextTrips;
    const nextClaims = claimExists ? claims : [claimForEvent, ...claims];
    setDraftMode(false);
    persistState(nextClaims, res.events, nextTrips);
    showSuccess(`Recorded confirmed payout of ${formatCents(cents)} against ${claimForEvent.claimId}.`);
  };

  const handleAddRefund = () => {
    const originalPay = activeEvents.find((e) => e.type === 'payment');
    if (!originalPay) {
      showError('Cannot record a refund before a payment exists on this claim.');
      return;
    }
    const cents = Math.round(Number(refundInput) * 100);
    const res = recordReimbursementEvent(events, {
      eventId: `ref-${Date.now()}`,
      claimId: effectiveActiveClaim.claimId,
      type: 'refund',
      amountCents: cents,
      date: new Date().toISOString().slice(0, 10),
      reversesEventId: originalPay.eventId,
      idempotencyKey: `idem-ref-${Date.now()}`,
    });
    if (!res.ok) {
      showError(res.error ?? 'Refund rejected.');
      return;
    }
    persistState(claims, res.events);
    showSuccess(`Recorded refund of ${formatCents(cents)} against payment ${originalPay.eventId}.`);
  };

  const handleVoid = () => {
    const res = voidUnpaidClaim(claims, events, effectiveActiveClaim.claimId);
    if (!res.ok) {
      showError(res.error ?? 'Cannot void claim.');
      return;
    }
    // Release linkedClaimId on trips tied to the voided claim
    const nextTrips = trips.map((t) =>
      t.linkedClaimId === effectiveActiveClaim.claimId
        ? { ...t, linkedClaimId: null, revision: t.revision + 1 }
        : t
    );
    persistState(res.claims, events, nextTrips);
    showSuccess('Unpaid claim voided and linked trips released for future claims.');
  };

  const handleExportPdf = async () => {
    if (excludedCount > 0 && !confirmExcluded) {
      showError(`Please check the confirmation box acknowledging ${excludedCount} excluded non-business or invalid trip(s) before exporting.`);
      return;
    }
    setExporting('pdf');
    try {
      const { buildMileagePdf } = await import('../core/exporters/pdf');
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
      showSuccess(`Downloaded filled ${paper} PDF with signature block.`);
    } finally {
      setExporting(null);
    }
  };

  const handleExportXlsx = async () => {
    if (excludedCount > 0 && !confirmExcluded) {
      showError(`Please check the confirmation box acknowledging ${excludedCount} excluded non-business or invalid trip(s) before exporting.`);
      return;
    }
    setExporting('xlsx');
    try {
      const { buildClaimFormWorkbook } = await import('../core/exporters/xlsx');
      const buf = await buildClaimFormWorkbook({
        company,
        employee,
        department,
        period,
        signDate,
        attachments,
        trips: selectedBusinessTrips,
        companyRate,
        approvedCents: reconciliation.approvedCents,
        netPaidCents: reconciliation.netPaidCents,
      });
      triggerBinaryDownload('mileage-reimbursement-form-filled.xlsx', buf, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      showSuccess('Downloaded filled XLSX reimbursement form with signature date and attachment notes.');
    } finally {
      setExporting(null);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      {tabConflict && (
        <div className="banner banner-warn" role="alert">
          <span><strong>Updated in another tab:</strong> Reload latest trips and claims to avoid overwriting changes.</span>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button type="button" className="btn-forest btn-sm" onClick={handleReloadFromTab}>Reload latest</button>
            <button type="button" className="btn-white btn-sm" onClick={() => setTabConflict(null)}>Keep mine</button>
          </div>
        </div>
      )}
      {wsLoaded && viewingSample && (
        <div className="banner banner-warn" role="status">
          <span><strong>Sample preview:</strong> No personal trips are saved yet. You can export a sample PDF/XLSX, log trips on the Calculator, or copy sample trips to test claims locally.</span>
          <button type="button" className="btn-white btn-sm" onClick={handleAdoptSampleTrips}>Use sample trips as local draft</button>
        </div>
      )}
      {errMsg && <div className="banner banner-err" role="alert">{errMsg}</div>}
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
      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label">Claimed (A)</div>
          <strong className="kpi-value">{formatCents(animClaimed)}</strong>
          {hasSelectionDiff && (
            <div className="kpi-sub" style={{ color: 'var(--copper)', fontWeight: 600 }}>
              Selected trips: {formatCents(claimedTotalCents)}
            </div>
          )}
        </div>
        <div className="kpi-card"><div className="kpi-label">Approved (B)</div><strong className="kpi-value">{reconciliation.approvedCents === null ? 'Pending' : formatCents(animApproved)}</strong></div>
        <div className="kpi-card"><div className="kpi-label">Net paid (N)</div><strong className="kpi-value">{formatCents(animPaid)}</strong></div>
        <div className="kpi-card is-accent">
          <div className="kpi-label">Due / Overpaid</div>
          <strong className="kpi-value" style={{ color: reconciliation.status === 'pending_reconciliation' ? 'var(--warn)' : 'var(--forest)' }}>
            {reconciliation.status === 'pending_reconciliation' ? 'Reconcile' : reconciliation.overpaidCents ? `Over ${formatCents(animDue)}` : reconciliation.dueCents === null ? 'Pending' : formatCents(animDue)}
          </strong>
        </div>
      </div>

      {/* Payout Reconciliation Progress */}
      <div className="panel">
        <div className="panel-body" style={{ padding: '14px 20px' }}>
          <div className="progress-meta">
            <span>
              <strong>Reimbursement progress</strong> ({paidPct}% settled against {reconciliation.approvedCents !== null ? 'approved' : 'claimed'} amount)
            </span>
            <span className="tnum">
              {formatCents(reconciliation.netPaidCents)} paid / {formatCents(targetBasisCents)}
            </span>
          </div>
          <div className="bar-track" aria-hidden="true">
            <div
              className={`bar-fill ${reconciliation.overpaidCents ? 'is-copper' : ''}`}
              style={{ width: `${paidPct}%` }}
            />
          </div>
        </div>
      </div>

      {/* Form Metadata */}
      <div className="panel">
        <div className="panel-top">
          <strong>Claim details and export</strong>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
            {(fromDate || toDate) && (
              <button
                type="button"
                className="btn-white btn-sm"
                onClick={() => {
                  setFromDate('');
                  setToDate('');
                  showSuccess('Cleared period filter to include all trip dates.');
                }}
              >
                All dates
              </button>
            )}
            <select aria-label="PDF paper size" value={paper} onChange={(e) => setPaper(e.target.value as PaperSize)} style={{ height: '34px', borderRadius: '7px', border: '1px solid var(--border-input)', padding: '0 8px' }}>
              <option value="LETTER">US Letter</option>
              <option value="A4">A4</option>
            </select>
            <button type="button" className="btn-forest btn-sm" onClick={handleExportPdf} disabled={exporting !== null}>
              {exporting === 'pdf' ? 'Building PDF...' : 'Export signed PDF'}
            </button>
            <button type="button" className="btn-white btn-sm" onClick={handleExportXlsx} disabled={exporting !== null}>
              {exporting === 'xlsx' ? 'Building XLSX...' : 'Export XLSX'}
            </button>
          </div>
        </div>
        <div className="panel-body claim-meta-grid">
          <label className="cf">Company<div className="input-unit"><input value={company} onChange={(e) => setCompany(e.target.value)} /></div></label>
          <label className="cf">Employee<div className="input-unit"><input value={employee} onChange={(e) => setEmployee(e.target.value)} /></div></label>
          <label className="cf">Department<div className="input-unit"><input value={department} onChange={(e) => setDepartment(e.target.value)} /></div></label>
          <label className="cf">Signature date<div className="input-unit"><input type="date" value={signDate} onChange={(e) => setSignDate(e.target.value)} /></div></label>
          <label className="cf">Period start<div className="input-unit"><input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} /></div></label>
          <label className="cf">Period end<div className="input-unit"><input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} /></div></label>
          <label className="cf span-full">Attachments checklist / notes<div className="input-unit"><input value={attachments} onChange={(e) => setAttachments(e.target.value)} placeholder="e.g. Parking receipts, Toll statements, Mileage log export" /></div></label>
        </div>
      </div>

      {/* Self-recorded Approval & Payout Ledger */}
      <div className="panel">
        <div className="panel-top">
          <strong>Self-recorded approval and payment ledger</strong>
          <span style={{ fontSize: 'var(--t-sm)', color: 'var(--muted)' }}>
            ID: {effectiveActiveClaim.claimId} · {effectiveActiveClaim.status === 'draft' ? 'Draft (not yet submitted)' : `Status: ${reconciliation.status.replace('_', ' ')}`}
          </span>
        </div>
        {errMsg && (
          <div className="banner banner-err" style={{ borderRadius: 0, borderLeft: 0, borderRight: 0, borderTop: 0 }} role="alert">
            <span>{errMsg}</span>
            <button type="button" className="btn-white btn-sm" onClick={() => setErrMsg(null)}>Dismiss</button>
          </div>
        )}
        <div className="panel-body" style={{ display: 'flex', flexWrap: 'wrap', gap: '14px', alignItems: 'flex-end' }}>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button type="button" className="btn-forest btn-sm" onClick={handleConfirmSubmitted}>Mark submitted</button>
            {claims.length > 0 && (
              <button type="button" className="btn-white btn-sm" onClick={handleNewDraft}>New draft claim</button>
            )}
            <button type="button" className="btn-white btn-sm" onClick={handleVoid}>Void unpaid claim</button>
          </div>
          <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-end' }}>
            <label className="cf" style={{ gap: '6px' }}>
              <span style={{ fontSize: 'var(--t-sm)', fontWeight: 600, lineHeight: 1.3, color: 'var(--ink)' }}>Approved ($)</span>
              <input type="number" step="0.01" placeholder="Pending" aria-label="Approved amount in dollars" value={approvedInput} onChange={(e) => setApprovedInput(e.target.value)} style={{ height: '35px', width: '115px', border: '1px solid var(--border-input)', borderRadius: '8px', padding: '0 9px', background: '#FFF' }} className="tnum" />
            </label>
            <button type="button" className="btn-white btn-sm" onClick={handleRecordApproval}>Save approval</button>
          </div>
          <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-end' }}>
            <label className="cf" style={{ gap: '6px' }}>
              <span style={{ fontSize: 'var(--t-sm)', fontWeight: 600, lineHeight: 1.3, color: 'var(--ink)' }}>Payment ($)</span>
              <input type="number" step="0.01" placeholder="0.00" aria-label="Payment amount in dollars" value={payInput} onChange={(e) => setPayInput(e.target.value)} style={{ height: '35px', width: '105px', border: '1px solid var(--border-input)', borderRadius: '8px', padding: '0 9px', background: '#FFF' }} className="tnum" />
            </label>
            <button type="button" className="btn-white btn-sm" onClick={handleAddPayment}>Record payment</button>
          </div>
          <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-end' }}>
            <label className="cf" style={{ gap: '6px' }}>
              <span style={{ fontSize: 'var(--t-sm)', fontWeight: 600, lineHeight: 1.3, color: 'var(--ink)' }}>Refund ($)</span>
              <input type="number" step="0.01" placeholder="0.00" aria-label="Refund amount in dollars" value={refundInput} onChange={(e) => setRefundInput(e.target.value)} style={{ height: '35px', width: '105px', border: '1px solid var(--border-input)', borderRadius: '8px', padding: '0 9px', background: '#FFF' }} className="tnum" />
            </label>
            <button type="button" className="btn-white btn-sm" onClick={handleAddRefund}>Record refund</button>
          </div>
        </div>
        {activeEvents.length > 0 && (
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Date</th><th>Type</th><th className="num">Amount</th><th>Event ID</th></tr></thead>
              <tbody>
                {activeEvents.map((ev) => (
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

      {/* Included Trips with double-claim lock */}
      <div className="panel">
        <div className="panel-top">
          <strong>Select business trips for this claim ({selectedBusinessTrips.length} of {claimableBusinessTrips.length} available)</strong>
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead><tr><th style={{ width: '40px' }}>Incl.</th><th>Date</th><th>Vehicle</th><th>Route</th><th className="num">Miles</th><th className="num">Parking</th><th>Claim status</th></tr></thead>
            <tbody>
              {validBusinessTrips.length === 0 ? (
                <tr><td colSpan={7} style={{ textAlign: 'center', padding: '24px', color: 'var(--muted)' }}>No valid business trips in the selected date period.</td></tr>
              ) : (
                validBusinessTrips.map((t) => {
                  const lockedElsewhere = Boolean(t.linkedClaimId && activeClaimIds.has(t.linkedClaimId) && t.linkedClaimId !== effectiveActiveClaim.claimId);
                  return (
                    <tr key={t.tripId} style={lockedElsewhere ? { opacity: 0.6 } : undefined}>
                      <td>
                        <input
                          type="checkbox"
                          aria-label={`Include ${t.route}`}
                          disabled={lockedElsewhere}
                          checked={!lockedElsewhere && selectedIds[t.tripId] !== false}
                          onChange={() => toggleTrip(t.tripId)}
                        />
                      </td>
                      <td className="tnum">{t.incurredDate}</td>
                      <td>{t.vehicleId}</td>
                      <td><strong>{t.route}</strong></td>
                      <td className="num">{formatMiles(t.inputMode === 'oneway' && t.roundTrip ? t.miles100 * 2 : t.miles100)}</td>
                      <td className="num">{formatCents(t.parkingTollsCents)}</td>
                      <td>
                        <span className={`status-cell ${lockedElsewhere ? 'is-warn' : t.linkedClaimId === effectiveActiveClaim.claimId ? 'is-ok' : 'is-neutral'}`}>
                          {lockedElsewhere ? `Locked by ${t.linkedClaimId}` : t.linkedClaimId === effectiveActiveClaim.claimId ? 'Linked to this claim' : 'Available'}
                        </span>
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
