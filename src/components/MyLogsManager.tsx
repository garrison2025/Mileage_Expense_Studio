import React, { useEffect, useState } from 'react';
import {
  buildBackupJson,
  loadBrowserWorkspace,
  saveBrowserWorkspace,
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
}

export default function MyLogsManager() {
  const [ws, setWs] = useState<WorkspaceState | null>(null);
  const [filterMonth, setFilterMonth] = useState('');
  const [filterVehicle, setFilterVehicle] = useState('ALL');
  const [restorePreview, setRestorePreview] = useState<PendingRestorePreview | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  useEffect(() => {
    loadBrowserWorkspace().then(setWs).catch(() => setErrMsg('Could not open local IndexedDB storage.'));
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

  const handleExportBackup = () => {
    if (!ws) return;
    const backup = buildBackupJson(ws);
    triggerTextDownload(`mileage-expense-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(backup, null, 2), 'application/json');
    setMsg('Downloaded JSON backup. Keep this file safe because it contains your personal logs.');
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
      const existingById = new Map(ws.trips.map((t) => [t.tripId, t]));
      let newTrips = 0;
      let conflictTrips = 0;
      for (const incoming of parsed.trips as TripRecord[]) {
        const cur = existingById.get(incoming.tripId);
        if (!cur) newTrips++;
        else if (cur.revision !== incoming.revision) conflictTrips++;
      }
      setRestorePreview({
        backup: parsed as WorkspaceBackup,
        newTrips,
        conflictTrips,
        claims: parsed.claims.length,
        reimbursements: parsed.reimbursements.length,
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
      next = {
        ...ws,
        trips: [...tripMap.values()],
        expenses: [...expMap.values()],
        claims: [...claimMap.values()],
        reimbursements: [...eventMap.values()],
      };
    }
    await saveBrowserWorkspace(next);
    setWs(next);
    setRestorePreview(null);
    setMsg(`Backup restored (${mode === 'merge' ? 'merged & deduplicated' : 'overwritten'}): ${next.trips.length} trip(s), ${next.claims.length} claim(s).`);
  };

  const handleToggleAutoSave = async () => {
    if (!ws) return;
    const next = { ...ws, autoSave: !ws.autoSave };
    await saveBrowserWorkspace(next);
    setWs(next);
    setMsg(`Auto-save ${next.autoSave ? 'enabled' : 'disabled'}.`);
  };

  const handleDeleteTrip = async (trip: TripRecord) => {
    if (!ws) return;
    if (trip.linkedClaimId) {
      setErrMsg(`Delete blocked: "${trip.route}" is linked to submitted claim ${trip.linkedClaimId}. Void the unpaid claim first.`);
      return;
    }
    const next: WorkspaceState = { ...ws, trips: ws.trips.filter((t) => t.tripId !== trip.tripId) };
    await saveBrowserWorkspace(next);
    setWs(next);
    setMsg(`Deleted trip "${trip.route}".`);
  };

  const handleCopyAsDraft = async (trip: TripRecord) => {
    if (!ws) return;
    const copy: TripRecord = {
      ...trip,
      tripId: `draft-${Date.now()}`,
      route: `${trip.route} (draft copy)`,
      odometerStart100: null,
      odometerEnd100: null,
      linkedClaimId: null,
      sourceBatchId: null,
      revision: 1,
    };
    const next: WorkspaceState = { ...ws, trips: [copy, ...ws.trips] };
    await saveBrowserWorkspace(next);
    setWs(next);
    setMsg(`Copied "${trip.route}" as an unlinked draft (no odometer readings or claim links carried over).`);
  };

  const handleWipeAll = async () => {
    if (!window.confirm('Delete all locally saved trips, expenses, and claims in this browser?')) return;
    await wipeBrowserWorkspace();
    setWs(await loadBrowserWorkspace());
    setMsg('All local records cleared.');
  };

  const vehicleOptions = [...new Set(['Camry Hybrid', 'Outback Work', ...(ws?.trips.map((t) => t.vehicleId) ?? [])])];

  const filtered = (ws?.trips ?? []).filter((t) => {
    if (filterMonth && !t.incurredDate.startsWith(filterMonth)) return false;
    if (filterVehicle !== 'ALL' && t.vehicleId !== filterVehicle) return false;
    return true;
  });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {msg && <div className="banner banner-ok" role="status">{msg}</div>}
      {errMsg && <div className="banner banner-err" role="alert">{errMsg}</div>}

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
          <label className="btn-white btn-sm" style={{ cursor: 'pointer' }}>
            Restore JSON backup
            <input type="file" accept="application/json" onChange={handleImportBackup} hidden />
          </label>
          <button type="button" className="btn-white btn-sm" onClick={handleWipeAll} style={{ color: 'var(--err)' }}>Delete all local records</button>
          <span style={{ fontSize: 'var(--t-sm)', color: 'var(--muted)' }}>Clearing browser data removes local history. No cross-device sync is performed.</span>
        </div>
      </div>

      {restorePreview && (
        <div className="panel" style={{ borderColor: 'var(--copper)', background: 'var(--sand-soft)' }}>
          <div className="panel-top"><strong>Backup restore preview (not applied yet)</strong></div>
          <div className="panel-body" style={{ display: 'flex', justifyContent: 'space-between', gap: '16px', flexWrap: 'wrap', alignItems: 'center' }}>
            <div style={{ fontSize: 'var(--t-sm)', color: 'var(--ink)' }}>
              New trips: <strong>{restorePreview.newTrips}</strong> · Conflicting IDs (different revision): <strong>{restorePreview.conflictTrips}</strong> · Claims: <strong>{restorePreview.claims}</strong> · Events: <strong>{restorePreview.reimbursements}</strong>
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
            <input type="month" value={filterMonth} onChange={(e) => setFilterMonth(e.target.value)} style={{ height: '32px', border: '1px solid var(--border-input)', borderRadius: '6px', padding: '0 8px' }} />
            <select value={filterVehicle} onChange={(e) => setFilterVehicle(e.target.value)} style={{ height: '32px', border: '1px solid var(--border-input)', borderRadius: '6px', padding: '0 8px' }}>
              <option value="ALL">All vehicles</option>
              {vehicleOptions.map((v) => <option key={v} value={v}>{v}</option>)}
            </select>
          </div>
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead><tr><th>Date</th><th>Vehicle</th><th>Route</th><th>Purpose</th><th className="num">Miles</th><th>Actions</th></tr></thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr><td colSpan={6} style={{ textAlign: 'center', padding: '32px', color: 'var(--muted)' }}>No saved trips match the current filter.</td></tr>
              ) : (
                filtered.map((t) => (
                  <tr key={t.tripId}>
                    <td className="tnum">{t.incurredDate}</td>
                    <td>{t.vehicleId}</td>
                    <td><strong>{t.route}</strong></td>
                    <td style={{ textTransform: 'capitalize' }}>{t.purpose}</td>
                    <td className="num">{formatMiles(t.roundTrip ? t.miles100 * 2 : t.miles100)}</td>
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
