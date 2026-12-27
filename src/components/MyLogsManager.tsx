import React, { useEffect, useRef, useState } from 'react';
import {
  buildBackupJson,
  previousBackup,
  loadBrowserWorkspace,
  saveBrowserWorkspace,
  subscribeWorkspaceUpdates,
  updateBrowserWorkspace,
  wipeBrowserWorkspace,
  type WorkspaceState,
} from '../core/browser-workspace';
import { formatMiles } from '../core/money';
import type { TripRecord } from '../core/ledger';
import { validateBackup, type WorkspaceBackup } from '../core/storage';
import { triggerTextDownload } from '../core/exporters/csv';

interface PendingRestorePreview {
  backup: WorkspaceBackup;
  newTrips: number;
  conflictTrips: number;
  claims: number;
  reimbursements: number;
  vehicles: number;
  routes: number;
  bookEntries: number;
  pettyCashEntries: number;
}

export default function MyLogsManager() {
  const backupFileRef = useRef<HTMLInputElement>(null);
  const [ws, setWs] = useState<WorkspaceState | null>(null);
  const [filterMonth, setFilterMonth] = useState('');
  const [filterVehicle, setFilterVehicle] = useState('ALL');
  const [restorePreview, setRestorePreview] = useState<PendingRestorePreview | null>(null);
  const [tabConflict, setTabConflict] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  useEffect(() => {
    loadBrowserWorkspace().then(setWs).catch(() => setErrMsg('Could not open local IndexedDB storage.'));
    return subscribeWorkspaceUpdates((updatedAt) => {
      setTabConflict(updatedAt);
    });
  }, []);

  useEffect(() => {
    if (!restorePreview) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [restorePreview]);

  const handleReloadFromTab = async () => {
    setWs(await loadBrowserWorkspace());
    setTabConflict(null);
    setMsg('Reloaded latest saved records from the other tab.');
  };

  const handleExportBackup = () => {
    if (!ws) return;
    const backup = buildBackupJson(ws);
    triggerTextDownload(`mileage-expense-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(backup, null, 2), 'application/json');
    setMsg('Downloaded complete JSON backup (trips, claims, payouts, expenses, vehicles, saved routes, and settings). Keep this file safe.');
  };

  const handleImportBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !ws) return;
    setErrMsg(null);
    setMsg(null);
    try {
      const parsed = JSON.parse(await file.text());
      const check = validateBackup(parsed);
      if (!check.valid) {
        setRestorePreview(null);
        setErrMsg(`Restore blocked: ${check.errors.join(' ')} ${check.brokenRefs.join('; ')}`);
        return;
      }
      const b = parsed as WorkspaceBackup;
      const existingById = new Map(ws.trips.map((t) => [t.tripId, t]));
      let newTrips = 0;
      let conflictTrips = 0;
      for (const incoming of b.trips) {
        const cur = existingById.get(incoming.tripId);
        if (!cur) newTrips++;
        else if (cur.revision !== incoming.revision) conflictTrips++;
      }
      setRestorePreview({
        backup: b,
        newTrips,
        conflictTrips,
        claims: b.claims.length,
        reimbursements: b.reimbursements.length,
        vehicles: b.vehicles?.length ?? 0,
        routes: b.routes?.length ?? 0,
        bookEntries: b.bookEntries?.length ?? 0,
        pettyCashEntries: b.pettyCashEntries?.length ?? 0,
      });
    } catch {
      setRestorePreview(null);
      setErrMsg('Invalid JSON backup file. Existing local data was not changed.');
    } finally {
      e.target.value = '';
    }
  };

  const applyRestore = async (mode: 'merge' | 'overwrite') => {
    if (!ws || !restorePreview) return;
    const b = restorePreview.backup;
    let next: WorkspaceState;
    if (mode === 'overwrite') {
      next = {
        ...ws,
        trips: b.trips,
        expenses: b.expenses,
        claims: b.claims,
        reimbursements: b.reimbursements,
        vehicles: b.vehicles && b.vehicles.length > 0 ? b.vehicles : ws.vehicles,
        routes: b.routes && b.routes.length > 0 ? b.routes : ws.routes,
        bookEntries: b.bookEntries ?? [],
        pettyCashFundCents: b.pettyCashFundCents ?? ws.pettyCashFundCents,
        pettyCashEntries: b.pettyCashEntries ?? [],
        autoSave: b.settings?.autoSave ?? ws.autoSave,
        companyRate: b.settings?.companyRate ?? ws.companyRate,
        mpg: b.settings?.mpg ?? ws.mpg,
        gasPrice: b.settings?.gasPrice ?? ws.gasPrice,
      };
    } else {
      const tripMap = new Map(ws.trips.map((t) => [t.tripId, t]));
      for (const t of b.trips) {
        const existing = tripMap.get(t.tripId);
        if (!existing || t.revision >= existing.revision) tripMap.set(t.tripId, t);
      }
      const expMap = new Map(ws.expenses.map((x) => [x.expenseId, x]));
      for (const x of b.expenses) expMap.set(x.expenseId, x);
      const claimMap = new Map(ws.claims.map((c) => [c.claimId, c]));
      for (const c of b.claims) claimMap.set(c.claimId, c);
      const eventMap = new Map(ws.reimbursements.map((r) => [r.eventId, r]));
      for (const r of b.reimbursements) eventMap.set(r.eventId, r);
      const vehMap = new Map(ws.vehicles.map((v) => [v.vehicleId, v]));
      for (const v of b.vehicles ?? []) vehMap.set(v.vehicleId, v);
      const routeMap = new Map(ws.routes.map((r) => [r.routeId, r]));
      for (const r of b.routes ?? []) routeMap.set(r.routeId, r);
      const bookKey = (r: { date: string; type: string; category: string; description: string; amountCents: number }) =>
        `${r.date}|${r.type}|${r.category}|${r.amountCents}|${r.description.trim().toLowerCase()}`;
      const bookMap = new Map((ws.bookEntries ?? []).map((e) => [bookKey(e), e]));
      for (const e of b.bookEntries ?? []) bookMap.set(bookKey(e), e);
      const pcMap = new Map((ws.pettyCashEntries ?? []).map((p) => [p.entryId, p]));
      for (const p of b.pettyCashEntries ?? []) pcMap.set(p.entryId, p);

      next = {
        ...ws,
        trips: [...tripMap.values()],
        expenses: [...expMap.values()],
        claims: [...claimMap.values()],
        reimbursements: [...eventMap.values()],
        vehicles: [...vehMap.values()],
        routes: [...routeMap.values()],
        bookEntries: [...bookMap.values()],
        pettyCashFundCents: b.pettyCashFundCents ?? ws.pettyCashFundCents,
        pettyCashEntries: [...pcMap.values()],
        autoSave: b.settings?.autoSave ?? ws.autoSave,
        companyRate: b.settings?.companyRate ?? ws.companyRate,
        mpg: b.settings?.mpg ?? ws.mpg,
        gasPrice: b.settings?.gasPrice ?? ws.gasPrice,
      };
    }
    next.claimExpenseRefs = mode === 'overwrite' ? b.claimExpenseRefs :
      [...new Map([...(ws.claimExpenseRefs ?? []), ...(b.claimExpenseRefs ?? [])].map(ref => [JSON.stringify(ref), ref])).values()];
    const validation = validateBackup(buildBackupJson(next));
    if (!validation.valid) {
      setErrMsg([...validation.errors, ...validation.brokenRefs].join(' '));
      return;
    }
    try { await saveBrowserWorkspace(next); }
    catch { setErrMsg('Restore failed. Reload the latest data and check storage.'); return; }
    setWs(next);
    setRestorePreview(null);
    setMsg(`Backup restored (${mode === 'merge' ? 'merged & deduplicated' : 'overwritten'}): ${next.trips.length} trip(s), ${next.claims.length} claim(s), ${(next.bookEntries ?? []).length} expense entry(s), ${next.vehicles.length} vehicle(s).`);
  };

  const handleToggleAutoSave = async () => {
    if (!ws) return;
    const saved = await updateBrowserWorkspace((latest) => ({ ...latest, autoSave: !latest.autoSave }));
    setWs(saved);
    setMsg(`Auto-save ${saved.autoSave ? 'enabled' : 'disabled'}.`);
  };

  const handleDeleteTrip = async (trip: TripRecord) => {
    if (!ws) return;
    if (trip.linkedClaimId) {
      setErrMsg(`Delete blocked: "${trip.route}" is linked to submitted claim ${trip.linkedClaimId}. Void the unpaid claim first.`);
      return;
    }
    const saved = await updateBrowserWorkspace((latest) => ({
      ...latest,
      trips: latest.trips.filter((t) => t.tripId !== trip.tripId),
    }), ws).catch(() => null);
    if (!saved) { setErrMsg('Delete failed. Reload the latest data.'); return; }
    setWs(saved);
    setMsg(`Deleted trip "${trip.route}". A local recovery backup is available until the next trip removal or workspace wipe.`);
  };

  const handleCopyAsDraft = async (trip: TripRecord) => {
    if (!ws) return;
    const odoSpan =
      trip.inputMode === 'odometer' && trip.odometerStart100 !== null && trip.odometerStart100 !== undefined && trip.odometerEnd100 !== null && trip.odometerEnd100 !== undefined
        ? Math.max(0, trip.odometerEnd100 - trip.odometerStart100)
        : trip.miles100;
    const copy: TripRecord = {
      ...trip,
      tripId: `draft-${Date.now()}`,
      route: `${trip.route} (draft copy)`,
      inputMode: trip.inputMode === 'odometer' ? 'total' : trip.inputMode,
      miles100: odoSpan,
      roundTrip: trip.inputMode === 'odometer' ? false : trip.roundTrip,
      odometerStart100: null,
      odometerEnd100: null,
      linkedClaimId: null,
      sourceBatchId: null,
      pricing: undefined,
      frozenRateCents100: null,
      frozenRateLabel: null,
      revision: 1,
    };
    const saved = await updateBrowserWorkspace((latest) => ({ ...latest, trips: [copy, ...latest.trips] }));
    setWs(saved);
    setMsg(`Copied "${trip.route}" as an unlinked draft (no odometer readings or claim links carried over).`);
  };

  const handleWipeAll = async () => {
    if (!window.confirm('Delete all locally saved trips, expenses, vehicles, routes, and claims in this browser?')) return;
    await wipeBrowserWorkspace();
    setWs(await loadBrowserWorkspace());
    setMsg('All local records cleared.');
  };

  const vehicleOptions = [...new Set([...(ws?.vehicles.map((v) => v.alias) ?? []), ...(ws?.trips.map((t) => t.vehicleId) ?? [])])];

  const filtered = (ws?.trips ?? []).filter((t) => {
    if (filterMonth && !t.incurredDate.startsWith(filterMonth)) return false;
    if (filterVehicle !== 'ALL' && t.vehicleId !== filterVehicle) return false;
    return true;
  });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {tabConflict && (
        <div className="banner banner-warn" role="alert">
          <span><strong>Updated in another tab:</strong> Reload to see the latest saved workspace data.</span>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button type="button" className="btn-forest btn-sm" onClick={handleReloadFromTab}>Reload latest</button>
            <button type="button" className="btn-white btn-sm" onClick={() => setTabConflict(null)}>Dismiss</button>
          </div>
        </div>
      )}
      {msg && <div className="banner banner-ok" role="status">{msg}</div>}
      {errMsg && <div className="banner banner-err" role="alert">{errMsg}</div>}

      {/* Unified Local Workspace Asset Summary */}
      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label">Saved trips</div>
          <strong className="kpi-value">{ws?.trips.length ?? 0}</strong>
          <div className="kpi-sub"><a href="/irs-mileage-log-template/" style={{ color: 'var(--copper)', fontWeight: 600, textDecoration: 'none' }}>Open mileage log →</a></div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Expense entries</div>
          <strong className="kpi-value">{ws?.bookEntries?.length ?? 0}</strong>
          <div className="kpi-sub"><a href="/business-expense-tracker/" style={{ color: 'var(--copper)', fontWeight: 600, textDecoration: 'none' }}>Open expense tracker →</a></div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Petty cash vouchers</div>
          <strong className="kpi-value">{ws?.pettyCashEntries?.length ?? 0}</strong>
          <div className="kpi-sub"><a href="/petty-cash-log-template/" style={{ color: 'var(--copper)', fontWeight: 600, textDecoration: 'none' }}>Open petty cash →</a></div>
        </div>
        <div className="kpi-card is-accent">
          <div className="kpi-label">Claims &amp; vehicles</div>
          <strong className="kpi-value">{ws?.claims.length ?? 0} / {ws?.vehicles.length ?? 0}</strong>
          <div className="kpi-sub"><a href="/mileage-reimbursement-form/" style={{ color: 'var(--copper)', fontWeight: 600, textDecoration: 'none' }}>Open claim form →</a></div>
        </div>
      </div>

      <div className="panel">
        <div className="panel-top">
          <strong>Backup, restore, and storage settings</strong>
          <label style={{ display: 'inline-flex', gap: '7px', alignItems: 'center', fontSize: 'var(--t-sm)', fontWeight: 600 }}>
            <input type="checkbox" checked={ws?.autoSave ?? true} onChange={handleToggleAutoSave} />
            Auto-save enabled
          </label>
        </div>
        <div className="panel-body" style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', alignItems: 'center' }}>
          <button type="button" className="btn-forest btn-sm" onClick={handleExportBackup}>Download JSON backup</button>
          <button type="button" className="btn-white btn-sm" onClick={async () => {
            try {
              const backup = await previousBackup();
              if (!backup) { setErrMsg('No previous removal backup is available.'); return; }
              triggerTextDownload('before-trip-removal.json', JSON.stringify(backup, null, 2), 'application/json');
            } catch { setErrMsg('Could not read the local backup.'); }
          }}>Download pre-removal backup</button>
          <input ref={backupFileRef} type="file" accept="application/json" aria-label="Restore JSON backup file" onChange={handleImportBackup} style={{ display: 'none' }} aria-hidden="true" tabIndex={-1} />
          <button type="button" className="btn-white btn-sm" onClick={() => backupFileRef.current?.click()}>Restore JSON backup</button>
          <button type="button" className="btn-white btn-sm" onClick={handleWipeAll} style={{ color: 'var(--err)' }}>Delete all local records</button>
          <span style={{ fontSize: 'var(--t-sm)', color: 'var(--muted)' }}>
            Backup includes trips, claims, payouts, expense ledger, vehicles, routes, and settings.
          </span>
        </div>
      </div>

      {restorePreview && (
        <div className="panel" style={{ borderColor: 'var(--copper)', background: 'var(--sand-soft)' }}>
          <div className="panel-top"><strong>Backup restore preview (not applied yet)</strong></div>
          <div className="panel-body" style={{ display: 'flex', justifyContent: 'space-between', gap: '16px', flexWrap: 'wrap', alignItems: 'center' }}>
            <div style={{ fontSize: 'var(--t-sm)', color: 'var(--ink)' }}>
              New trips: <strong>{restorePreview.newTrips}</strong> · Conflicting IDs: <strong>{restorePreview.conflictTrips}</strong> · Claims: <strong>{restorePreview.claims}</strong> · Payouts: <strong>{restorePreview.reimbursements}</strong> · Expenses: <strong>{restorePreview.bookEntries}</strong> · Petty cash: <strong>{restorePreview.pettyCashEntries}</strong> · Vehicles: <strong>{restorePreview.vehicles}</strong> · Routes: <strong>{restorePreview.routes}</strong>
            </div>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <button type="button" className="btn-forest btn-sm" onClick={() => applyRestore('merge')}>Merge &amp; deduplicate</button>
              <button type="button" className="btn-white btn-sm" onClick={() => applyRestore('overwrite')} style={{ color: 'var(--err)' }}>Overwrite all</button>
              <button type="button" className="btn-white btn-sm" onClick={() => setRestorePreview(null)}>Cancel</button>
            </div>
          </div>
        </div>
      )}

      <div className="panel">
        <div className="panel-top">
          <strong>Saved trips ({filtered.length})</strong>
          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
            <input type="month" aria-label="Filter saved trips by month" value={filterMonth} onChange={(e) => setFilterMonth(e.target.value)} style={{ height: '32px', border: '1px solid var(--border-input)', borderRadius: '6px', padding: '0 8px' }} />
            <select aria-label="Filter saved trips by vehicle" value={filterVehicle} onChange={(e) => setFilterVehicle(e.target.value)} style={{ height: '32px', border: '1px solid var(--border-input)', borderRadius: '6px', padding: '0 8px' }}>
              <option value="ALL">All vehicles</option>
              {vehicleOptions.map((v) => <option key={v} value={v}>{v}</option>)}
            </select>
          </div>
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead><tr><th>Date</th><th>Vehicle</th><th>Route</th><th>Purpose</th><th className="num">Miles</th><th>Claim</th><th>Actions</th></tr></thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr><td colSpan={7} style={{ textAlign: 'center', padding: '32px', color: 'var(--muted)' }}>No saved trips match the current filter.</td></tr>
              ) : (
                filtered.map((t) => (
                  <tr key={t.tripId}>
                    <td className="tnum">{t.incurredDate}</td>
                    <td>{t.vehicleId}</td>
                    <td><strong>{t.route}</strong></td>
                    <td style={{ textTransform: 'capitalize' }}>{t.purpose}</td>
                    <td className="num">{formatMiles(t.inputMode === 'oneway' && t.roundTrip ? t.miles100 * 2 : t.miles100)}</td>
                    <td style={{ fontSize: 'var(--t-sm)', color: t.linkedClaimId ? 'var(--forest)' : 'var(--muted)' }}>{t.linkedClaimId ?? 'Unclaimed'}</td>
                    <td style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                      <button type="button" className="btn-white btn-sm" onClick={() => handleCopyAsDraft(t)}>Copy draft</button>
                      <button type="button" className="btn-white btn-sm" onClick={() => handleDeleteTrip(t)} style={{ color: t.linkedClaimId ? 'var(--muted)' : 'var(--err)' }}>Delete</button>
                    </td>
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
