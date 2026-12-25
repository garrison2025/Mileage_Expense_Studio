import React, { useEffect, useState } from 'react';
import {
  buildBackupJson,
  loadBrowserWorkspace,
  saveBrowserWorkspace,
  wipeBrowserWorkspace,
  type WorkspaceState,
} from '../core/browser-workspace';
import { formatMiles } from '../core/money';
import { validateBackup } from '../core/storage';
import { triggerTextDownload } from '../core/exporters/csv';

export default function MyLogsManager() {
  const [ws, setWs] = useState<WorkspaceState | null>(null);
  const [filterMonth, setFilterMonth] = useState('');
  const [filterVehicle, setFilterVehicle] = useState('ALL');
  const [msg, setMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  useEffect(() => {
    loadBrowserWorkspace().then(setWs).catch(() => setErrMsg('Could not open local IndexedDB storage.'));
  }, []);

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
        setErrMsg(`Restore blocked: ${check.errors.join(' ')} ${check.brokenRefs.join('; ')}`);
        return;
      }
      const next: WorkspaceState = {
        ...ws,
        trips: parsed.trips,
        expenses: parsed.expenses,
        claims: parsed.claims,
        reimbursements: parsed.reimbursements,
      };
      await saveBrowserWorkspace(next);
      setWs(next);
      setMsg(`Backup restored: ${next.trips.length} trip(s), ${next.claims.length} claim(s).`);
    } catch {
      setErrMsg('Invalid JSON backup file. Existing local data was not changed.');
    }
  };

  const handleToggleAutoSave = async () => {
    if (!ws) return;
    const next = { ...ws, autoSave: !ws.autoSave };
    await saveBrowserWorkspace(next);
    setWs(next);
    setMsg(`Auto-save ${next.autoSave ? 'enabled' : 'disabled'}.`);
  };

  const handleWipeAll = async () => {
    if (!window.confirm('Delete all locally saved trips, expenses, and claims in this browser?')) return;
    await wipeBrowserWorkspace();
    setWs(await loadBrowserWorkspace());
    setMsg('All local records cleared.');
  };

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

      <div className="panel">
        <div className="panel-top">
          <strong>Saved trips ({filtered.length})</strong>
          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
            <input type="month" value={filterMonth} onChange={(e) => setFilterMonth(e.target.value)} style={{ height: '32px', border: '1px solid var(--border-input)', borderRadius: '6px', padding: '0 8px' }} />
            <select value={filterVehicle} onChange={(e) => setFilterVehicle(e.target.value)} style={{ height: '32px', border: '1px solid var(--border-input)', borderRadius: '6px', padding: '0 8px' }}>
              <option value="ALL">All vehicles</option>
              <option value="Camry Hybrid">Camry Hybrid</option>
              <option value="Outback Work">Outback Work</option>
            </select>
          </div>
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead><tr><th>Date</th><th>Vehicle</th><th>Route</th><th>Purpose</th><th className="num">Miles</th></tr></thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr><td colSpan={5} style={{ textAlign: 'center', padding: '32px', color: 'var(--muted)' }}>No saved trips match the current filter.</td></tr>
              ) : (
                filtered.map((t) => (
                  <tr key={t.tripId}>
                    <td className="tnum">{t.incurredDate}</td>
                    <td>{t.vehicleId}</td>
                    <td><strong>{t.route}</strong></td>
                    <td style={{ textTransform: 'capitalize' }}>{t.purpose}</td>
                    <td className="num">{formatMiles(t.roundTrip ? t.miles100 * 2 : t.miles100)}</td>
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
