import React, { useEffect, useMemo, useState } from 'react';
import {
  DEFAULT_ROUTES,
  DEFAULT_VEHICLES,
  loadBrowserWorkspace,
  SAMPLE_DATASETS,
  saveBrowserWorkspace,
  type SavedRoute,
  type WorkspaceState,
} from '../core/browser-workspace';
import { exportMileageLogCsv, triggerTextDownload } from '../core/exporters/csv';
import { buildMileagePdf } from '../core/exporters/pdf';
import { buildMileageLogWorkbook, triggerBinaryDownload } from '../core/exporters/xlsx';
import {
  auditOdometerByVehicle,
  commitImportBatch,
  previewImportBatch,
  undoImportBatch,
  type ImportPreviewResult,
  type RawImportRow,
  type TripRecord,
} from '../core/ledger';
import { formatCents, formatMiles, milesToHundredths } from '../core/money';
import type { TripPurpose } from '../core/rates';

function parsePastedText(text: string): RawImportRow[] {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length === 0) return [];
  const delim = lines[0].includes('\t') ? '\t' : ',';
  const rows = lines.map((line) => line.split(delim).map((cell) => cell.trim().replace(/^"|"$/g, '')));
  // Skip header if first cell looks like "date"
  const startIdx = rows[0][0]?.toLowerCase().includes('date') ? 1 : 0;
  return rows.slice(startIdx).map((cols) => ({
    date: cols[0] ?? '',
    vehicleId: cols[1] || 'Camry Hybrid',
    route: cols[2] || 'Imported trip',
    purpose: cols[3] || 'business',
    miles: cols[4] ?? '',
    parking: cols[5] ?? '0',
    odometerStart: cols[6] || undefined,
    odometerEnd: cols[7] || undefined,
  }));
}

export default function MileageLogWorkbench() {
  const [ws, setWs] = useState<WorkspaceState | null>(null);
  const [trips, setTrips] = useState<TripRecord[]>(SAMPLE_DATASETS.sales);
  const [routes, setRoutes] = useState<SavedRoute[]>(DEFAULT_ROUTES);
  const [pasteText, setPasteText] = useState(
    'Date,Vehicle,Route,Purpose,Miles,Parking\n2026-07-12,Camry Hybrid,North Loop Client Visit,business,42.5,4.00\n2026-07-13,Outback Work,Warehouse Supply Run,business,18.0,0'
  );
  const [preview, setPreview] = useState<ImportPreviewResult | null>(null);
  const [lastBatchId, setLastBatchId] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving' | 'error'>('saved');

  useEffect(() => {
    loadBrowserWorkspace()
      .then((loaded) => {
        setWs(loaded);
        if (loaded.trips.length > 0) setTrips(loaded.trips);
        if (loaded.routes.length > 0) setRoutes(loaded.routes);
      })
      .catch(() => setSaveStatus('error'));
  }, []);

  const persist = (nextTrips: TripRecord[], nextRoutes: SavedRoute[] = routes) => {
    setTrips(nextTrips);
    setRoutes(nextRoutes);
    if (!ws || !ws.autoSave) return;
    setSaveStatus('saving');
    const updated = { ...ws, trips: nextTrips, routes: nextRoutes };
    setWs(updated);
    saveBrowserWorkspace(updated)
      .then(() => setSaveStatus('saved'))
      .catch(() => setSaveStatus('error'));
  };

  const odoIssues = useMemo(() => auditOdometerByVehicle(trips), [trips]);

  const handlePreview = () => {
    const parsed = parsePastedText(pasteText);
    const batchId = `imp-${Date.now()}`;
    setPreview(previewImportBatch(parsed, trips, batchId));
    setStatusMsg(`Preview ready: ${parsed.length} row(s) analyzed.`);
  };

  const handleCommit = () => {
    if (!preview) return;
    const batchId = preview.rows.find((r) => r.trip)?.trip?.sourceBatchId ?? `imp-${Date.now()}`;
    const committed = commitImportBatch(trips, preview);
    persist(committed);
    setLastBatchId(batchId);
    setStatusMsg(`Committed ${preview.validCount} valid row(s). Skipped ${preview.duplicateCount} duplicate(s) and ${preview.errorCount} error(s).`);
    setPreview(null);
  };

  const handleUndo = () => {
    if (!lastBatchId) return;
    const res = undoImportBatch(trips, lastBatchId);
    if (!res.ok) {
      setStatusMsg(`Undo blocked: ${res.blockedConflicts.length} trip(s) linked to submitted claims (${res.blockedConflicts.map((c) => c.linkedClaimId).join(', ')}).`);
      return;
    }
    persist(res.trips);
    setStatusMsg(`Undid import batch: removed ${res.removedCount} row(s).`);
    setLastBatchId(null);
  };

  const handleDuplicateLastMonth = () => {
    const drafts: TripRecord[] = routes.map((r, i) => ({
      tripId: `dup-${Date.now()}-${i}`,
      vehicleId: DEFAULT_VEHICLES[0].vehicleId,
      incurredDate: '2026-08-01',
      route: `${r.name} (draft copy)`,
      purpose: r.purpose,
      inputMode: 'oneway',
      miles100: r.oneWayMiles100,
      roundTrip: false,
      parkingTollsCents: 0,
      revision: 1,
    }));
    persist([...drafts, ...trips]);
    setStatusMsg(`Copied ${drafts.length} saved route(s) as unconfirmed draft trips (no odometer, payment, or signatures carried over).`);
  };

  const handleExportXlsx = async () => {
    const buf = await buildMileageLogWorkbook(trips, { companyRate: ws?.companyRate ?? 0.5 });
    triggerBinaryDownload('mileage-log-filled-2026.xlsx', buf, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    setStatusMsg('Downloaded filled XLSX workbook with live SUM and SUMIF formulas.');
  };

  const handleExportPdf = async () => {
    const bytes = await buildMileagePdf({
      title: 'IRS Mileage Log (Filled Export)',
      subtitle: 'Generated locally by Mileage & Expense Studio. Per-trip rounding half-up to $0.01.',
      trips,
      companyRate: ws?.companyRate ?? 0.5,
      includeSignature: false,
    });
    triggerBinaryDownload('mileage-log-filled-2026.pdf', bytes, 'application/pdf');
    setStatusMsg('Downloaded filled US Letter PDF mileage log.');
  };

  const handleExportCsv = () => {
    triggerTextDownload('mileage-log-filled-2026.csv', exportMileageLogCsv(trips, { companyRate: ws?.companyRate ?? 0.5 }));
    setStatusMsg('Downloaded UTF-8 BOM formula-safe CSV.');
  };

  const updatePurpose = (id: string, p: TripPurpose) => {
    persist(trips.map((t) => (t.tripId === id ? { ...t, purpose: p, revision: t.revision + 1 } : t)));
  };

  const totalMiles = trips.reduce((acc, t) => acc + (t.inputMode === 'odometer' && (t.odometerEnd100 ?? 0) < (t.odometerStart100 ?? 0) ? 0 : t.roundTrip ? t.miles100 * 2 : t.miles100), 0);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      {statusMsg && <div className="banner banner-ok" role="status">{statusMsg}</div>}

      {/* Export & Blank Templates Bar */}
      <div className="panel">
        <div className="panel-top">
          <strong>Export filled log or download blank templates</strong>
          <span style={{ fontSize: 'var(--t-sm)', color: 'var(--muted)' }}>
            {trips.length} trips · {formatMiles(totalMiles)} mi · {saveStatus === 'saving' ? 'Saving...' : 'Saved locally'}
          </span>
        </div>
        <div className="panel-body" style={{ display: 'flex', justifyContent: 'space-between', gap: '16px', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
            <button type="button" className="btn-forest btn-sm" onClick={handleExportXlsx}>Export filled XLSX</button>
            <button type="button" className="btn-white btn-sm" onClick={handleExportPdf}>Export filled PDF</button>
            <button type="button" className="btn-white btn-sm" onClick={handleExportCsv}>Export filled CSV</button>
          </div>
          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
            <span style={{ fontSize: 'var(--t-sm)', color: 'var(--muted)' }}>Blank templates:</span>
            <a className="btn-white btn-sm" href="/downloads/irs-mileage-log-template.xlsx" download>Blank XLSX</a>
            <a className="btn-white btn-sm" href="/downloads/irs-mileage-log-printable-blank.pdf" download>Blank PDF</a>
          </div>
        </div>
      </div>

      {/* CSV / Excel Paste Importer */}
      <div className="panel">
        <div className="panel-top">
          <strong>CSV or Excel paste importer</strong>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button type="button" className="btn-white btn-sm" onClick={handleDuplicateLastMonth}>Copy saved routes as drafts</button>
            {lastBatchId && <button type="button" className="btn-white btn-sm" onClick={handleUndo}>Undo last batch</button>}
          </div>
        </div>
        <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <label htmlFor="pasteArea" style={{ fontSize: 'var(--t-sm)', color: 'var(--muted)' }}>
            Paste comma- or tab-separated rows: Date (YYYY-MM-DD), Vehicle, Route, Purpose, Miles, Parking, Optional Start Odo, End Odo. P0 does not parse arbitrary .xlsx imports.
          </label>
          <textarea
            id="pasteArea"
            rows={4}
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            style={{ width: '100%', padding: '10px 12px', borderRadius: '10px', border: '1px solid var(--border-input)', fontFamily: 'inherit', fontSize: 'var(--t-sm)' }}
          />
          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
            <button type="button" className="btn-forest btn-sm" onClick={handlePreview}>Preview import</button>
            {preview && (
              <button type="button" className="btn-white btn-sm" onClick={handleCommit}>
                Commit {preview.validCount} valid row(s) (skip {preview.duplicateCount} dup / {preview.errorCount} err)
              </button>
            )}
          </div>
          {preview && (
            <div className="banner banner-warn">
              <span>
                Valid: <strong>{preview.validCount}</strong> · Duplicates: <strong>{preview.duplicateCount}</strong> · Errors: <strong>{preview.errorCount}</strong>
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Odometer Continuity Warnings */}
      {odoIssues.length > 0 && (
        <div className="banner banner-err">
          <div>
            <strong>Odometer audit findings ({odoIssues.length}):</strong>{' '}
            {odoIssues.map((i) => i.message).join(' | ')}
          </div>
        </div>
      )}

      {/* Full Trip Table */}
      <div className="panel">
        <div className="panel-top">
          <strong>Editable mileage log</strong>
          <button
            type="button"
            className="btn-white btn-sm"
            onClick={() =>
              persist([
                {
                  tripId: `manual-${Date.now()}`,
                  vehicleId: 'Camry Hybrid',
                  incurredDate: '2026-07-15',
                  route: 'New client trip',
                  purpose: 'business',
                  inputMode: 'total',
                  miles100: milesToHundredths(15),
                  parkingTollsCents: 0,
                  revision: 1,
                },
                ...trips,
              ])
            }
          >
            Add blank row
          </button>
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Vehicle</th>
                <th>Route</th>
                <th>Purpose</th>
                <th className="num">Miles</th>
                <th className="num">Parking</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {trips.map((t) => {
                const isBad = t.inputMode === 'odometer' && (t.odometerEnd100 ?? 0) < (t.odometerStart100 ?? 0);
                return (
                  <tr key={t.tripId} className={isBad ? 'has-err' : ''}>
                    <td className="tnum">{t.incurredDate}</td>
                    <td>{t.vehicleId}</td>
                    <td><strong>{t.route}</strong></td>
                    <td>
                      <select value={t.purpose} onChange={(e) => updatePurpose(t.tripId, e.target.value as TripPurpose)} style={{ border: '1px solid var(--border-input)', borderRadius: '6px', padding: '3px 6px', background: '#FFF' }}>
                        <option value="business">Business</option>
                        <option value="medical">Medical</option>
                        <option value="charity">Charity</option>
                        <option value="commute">Commute</option>
                        <option value="personal">Personal</option>
                      </select>
                    </td>
                    <td className="num">{isBad ? '-' : formatMiles(t.roundTrip ? t.miles100 * 2 : t.miles100)}</td>
                    <td className="num">{formatCents(t.parkingTollsCents)}</td>
                    <td style={{ fontSize: 'var(--t-sm)', color: isBad ? 'var(--err)' : 'var(--forest)', fontWeight: 600 }}>
                      {isBad ? 'Odometer rollback' : t.linkedClaimId ? `Claimed (${t.linkedClaimId})` : 'Ready'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
