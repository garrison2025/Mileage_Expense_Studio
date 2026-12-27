import { priceTrip } from '../core/trip-pricing';
import { localToday } from '../core/money';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  buildAnnualVehicleReport,
  filterTripsByCriteria,
  previewBatchDateShift,
  type BatchShiftPreview,
  type TaxQuarter,
} from '../core/advanced-ledger';
import {
  DEFAULT_ROUTES,
  DEFAULT_VEHICLES,
  loadBrowserWorkspace,
  SAMPLE_DATASETS,
  subscribeWorkspaceUpdates,
  updateBrowserWorkspace,
  type SavedRoute,
  type VehicleProfile,
  type WorkspaceState,
} from '../core/browser-workspace';
import { exportAnnualVehicleReportCsv, exportMileageLogCsv, triggerTextDownload } from '../core/exporters/csv';
import { triggerBinaryDownload } from '../core/exporters/download';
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

type ColField = 'date' | 'vehicleId' | 'route' | 'client' | 'project' | 'purpose' | 'miles' | 'parking' | 'odometerStart' | 'odometerEnd';

const DEFAULT_MAPPING: Record<ColField, number> = {
  date: 0,
  vehicleId: 1,
  route: 2,
  client: -1,
  project: -1,
  purpose: 3,
  miles: 4,
  parking: 5,
  odometerStart: -1,
  odometerEnd: -1,
};

function splitDelimitedLine(line: string, delim: string): string[] {
  if (delim === '\t') return line.split('\t').map((c) => c.trim().replace(/^"|"$/g, ''));
  const cells: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      cells.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  cells.push(cur.trim());
  return cells;
}

function parseTable(text: string): { headers: string[]; hasHeader: boolean; dataRows: string[][] } {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(line => line && !line.startsWith('# Rounding:'));
  if (lines.length === 0) return { headers: [], hasHeader: false, dataRows: [] };
  const delim = lines[0].includes('\t') ? '\t' : ',';
  const rows = lines.map((line) => splitDelimitedLine(line, delim));
  const firstRow = rows[0];
  const hasHeader = firstRow.some((c) => /^(date|vehicle|route|client|project|purpose|miles|parking|odo)/i.test(c));
  const colCount = Math.max(...rows.map((r) => r.length));
  const headers = hasHeader
    ? Array.from({ length: colCount }, (_, i) => firstRow[i] || `Column ${i + 1}`)
    : Array.from({ length: colCount }, (_, i) => `Column ${i + 1}`);
  return { headers, hasHeader, dataRows: hasHeader ? rows.slice(1) : rows };
}

function autoDetectMapping(headers: string[]): Record<ColField, number> {
  const m: Record<ColField, number> = {
    date: -1,
    vehicleId: -1,
    route: -1,
    client: -1,
    project: -1,
    purpose: -1,
    miles: -1,
    parking: -1,
    odometerStart: -1,
    odometerEnd: -1,
  };
  headers.forEach((h, idx) => {
    const low = h.toLowerCase();
    if (m.date === -1 && low.includes('date')) m.date = idx;
    else if (m.vehicleId === -1 && low.includes('vehicle')) m.vehicleId = idx;
    else if (m.client === -1 && low.includes('client')) m.client = idx;
    else if (m.project === -1 && low.includes('project')) m.project = idx;
    else if (m.route === -1 && (low.includes('route') || low.includes('dest') || low.includes('trip'))) m.route = idx;
    else if (m.purpose === -1 && low.includes('purpose')) m.purpose = idx;
    else if (m.odometerStart === -1 && low.includes('start')) m.odometerStart = idx;
    else if (m.odometerEnd === -1 && low.includes('end')) m.odometerEnd = idx;
    else if (m.miles === -1 && (low.includes('mile') || low.includes('dist'))) m.miles = idx;
    else if (m.parking === -1 && (low.includes('park') || low.includes('toll'))) m.parking = idx;
  });
  return m.date === -1 && m.miles === -1 ? { ...DEFAULT_MAPPING } : m;
}

export default function MileageLogWorkbench() {
  const csvFileRef = useRef<HTMLInputElement>(null);
  const [ws, setWs] = useState<WorkspaceState | null>(null);
  const [wsLoaded, setWsLoaded] = useState(false);
  const [trips, setTrips] = useState<TripRecord[]>(SAMPLE_DATASETS.sales);
  const [viewingSample, setViewingSample] = useState(true);
  const [vehicles, setVehicles] = useState<VehicleProfile[]>(DEFAULT_VEHICLES);
  const [routes, setRoutes] = useState<SavedRoute[]>(DEFAULT_ROUTES);
  const [pasteText, setPasteText] = useState(
    'Date,Vehicle,Route,Purpose,Miles,Parking\n2026-07-12,Camry Hybrid,North Loop Client Visit,business,42.5,4.00\n2026-07-13,Outback Work,Warehouse Supply Run,business,18.0,0'
  );
  const [mapping, setMapping] = useState<Record<ColField, number>>(DEFAULT_MAPPING);
  const [preview, setPreview] = useState<ImportPreviewResult | null>(null);
  const [lastBatchId, setLastBatchId] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const showStatus = (text: string) => {
    setErrMsg(null);
    setStatusMsg(text);
  };

  const showError = (text: string) => {
    setStatusMsg(null);
    setErrMsg(text);
  };
  const [exporting, setExporting] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving' | 'error'>('saved');
  const [tabConflict, setTabConflict] = useState<string | null>(null);

  // Filters: Year, Quarter, Client, Project
  const [filterYear, setFilterYear] = useState('ALL');
  const [filterQuarter, setFilterQuarter] = useState<TaxQuarter>('ALL');
  const [filterClient, setFilterClient] = useState('ALL');
  const [filterProject, setFilterProject] = useState('ALL');

  // Batch Shift (+1 week or target month with cross-rate-period diff preview)
  const [shiftMode, setShiftMode] = useState<'week' | 'month'>('week');
  const [shiftTargetMonth, setShiftTargetMonth] = useState('2026-07');
  const [shiftPreview, setShiftPreview] = useState<BatchShiftPreview | null>(null);

  // Saved route copy target
  const [copyTargetMonth, setCopyTargetMonth] = useState('2026-08');
  const [copyTargetDay, setCopyTargetDay] = useState('31');

  // Vehicle & Route creation form state
  const [newVehAlias, setNewVehAlias] = useState('');
  const [newVehMpg, setNewVehMpg] = useState('30');
  const [newVehRate, setNewVehRate] = useState('0.50');
  const [newRouteName, setNewRouteName] = useState('');
  const [newRouteOrigin, setNewRouteOrigin] = useState('');
  const [newRouteDest, setNewRouteDest] = useState('');
  const [newRouteMiles, setNewRouteMiles] = useState('15.0');
  const [newRoutePurpose, setNewRoutePurpose] = useState<TripPurpose>('business');

  useEffect(() => {
    loadBrowserWorkspace()
      .then((loaded) => {
        setWs(loaded);
        if (loaded.trips.length > 0) {
          setTrips(loaded.trips);
          setViewingSample(false);
        }
        if (loaded.vehicles.length > 0) setVehicles(loaded.vehicles);
        if (loaded.routes.length > 0) setRoutes(loaded.routes);
        setWsLoaded(true);
      })
      .catch(() => {
        setSaveStatus('error');
        setWsLoaded(true);
      });

    return subscribeWorkspaceUpdates((updatedAt) => setTabConflict(updatedAt));
  }, []);

  const parsedTable = useMemo(() => parseTable(pasteText), [pasteText]);

  const persistTripsSlice = (
    nextTrips: TripRecord[],
    nextRoutes: SavedRoute[] = routes,
    nextVehicles: VehicleProfile[] = vehicles,
    markReal = true
  ) => {
    if (markReal) nextTrips = nextTrips.map(t => priceTrip(t, ws ?? {}));
    setTrips(nextTrips);
    setRoutes(nextRoutes);
    setVehicles(nextVehicles);
    if (markReal) setViewingSample(false);
    if (!ws || !ws.autoSave) return;
    setSaveStatus('saving');
    updateBrowserWorkspace((latest) => ({
      ...latest,
      trips: markReal ? nextTrips : latest.trips,
      routes: nextRoutes,
      vehicles: nextVehicles,
    }), ws)
      .then((saved) => {
        setWs(saved);
        setSaveStatus('saved');
      })
      .catch(() => setSaveStatus('error'));
  };

  const clientOptions = useMemo(() => [...new Set(trips.map((t) => t.client).filter(Boolean) as string[])].sort(), [trips]);
  const projectOptions = useMemo(() => [...new Set(trips.map((t) => t.project).filter(Boolean) as string[])].sort(), [trips]);
  const yearOptions = useMemo(() => [...new Set(trips.map((t) => t.incurredDate.slice(0, 4)).filter(Boolean))].sort().reverse(), [trips]);

  const filteredTrips = useMemo(
    () =>
      filterTripsByCriteria(trips, {
        year: filterYear,
        quarter: filterQuarter,
        client: filterClient,
        project: filterProject,
      }),
    [trips, filterYear, filterQuarter, filterClient, filterProject]
  );

  const odoIssues = useMemo(() => auditOdometerByVehicle(filteredTrips), [filteredTrips]);
  const annualReport = useMemo(() => buildAnnualVehicleReport(trips, filterYear), [trips, filterYear]);

  const exportSuffix = useMemo(() => {
    const parts: string[] = [];
    if (filterYear !== 'ALL') parts.push(filterYear);
    if (filterQuarter !== 'ALL') parts.push(filterQuarter);
    if (filterClient !== 'ALL') parts.push(filterClient.toLowerCase().replace(/[^a-z0-9]+/g, '-'));
    return parts.length > 0 ? parts.join('-') : '2026';
  }, [filterYear, filterQuarter, filterClient]);

  const handleCsvFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setPasteText(text);
    const tbl = parseTable(text);
    setMapping(autoDetectMapping(tbl.headers));
    setPreview(null);
    setStatusMsg(`Loaded "${file.name}" (${tbl.dataRows.length} data row(s)). Review column mapping and click Preview import.`);
    e.target.value = '';
  };

  const handleAutoDetect = () => {
    setMapping(autoDetectMapping(parsedTable.headers));
    setStatusMsg('Column mapping updated from detected headers.');
  };

  const handlePreview = () => {
    const col = (row: string[], idx: number) => (idx >= 0 ? row[idx] ?? '' : '');
    const field = (row: string[], name: string) => col(row, parsedTable.headers.indexOf(name));
    const numeric = (row: string[], name: string) => field(row, name) === '' ? null : Number(field(row, name));
    const mappedRows: RawImportRow[] = parsedTable.dataRows.map((row) => ({
      snapshot: ['IRS', 'Company'].includes(field(row, 'Reimbursement mode')) ? {
        pricing: {
          employerUsesIrsRate: field(row, 'Reimbursement mode') === 'IRS',
          companyRate: numeric(row, 'Company rate'),
          mpg: numeric(row, 'Vehicle MPG'),
          gasPrice: numeric(row, 'Gas price'),
          paidDate: field(row, 'Payment date') || null,
        },
        frozenRateCents100: numeric(row, 'IRS cents x100'),
        frozenRateLabel: field(row, 'IRS Rate Period') || null,
      } : undefined,
      date: col(row, mapping.date),
      vehicleId: col(row, mapping.vehicleId) || vehicles[0]?.alias || 'Camry Hybrid',
      route: col(row, mapping.route) || 'Imported trip',
      client: mapping.client >= 0 ? col(row, mapping.client) || undefined : undefined,
      project: mapping.project >= 0 ? col(row, mapping.project) || undefined : undefined,
      purpose: col(row, mapping.purpose) || 'business',
      miles: mapping.miles >= 0 ? col(row, mapping.miles) : undefined,
      parking: mapping.parking >= 0 ? col(row, mapping.parking) : '0',
      odometerStart: mapping.odometerStart >= 0 ? col(row, mapping.odometerStart) || undefined : undefined,
      odometerEnd: mapping.odometerEnd >= 0 ? col(row, mapping.odometerEnd) || undefined : undefined,
    }));
    const batchId = `imp-${Date.now()}`;
    const existingReal = viewingSample ? [] : trips;
    setPreview(previewImportBatch(mappedRows, existingReal, batchId));
    setStatusMsg(`Preview ready: ${mappedRows.length} row(s) checked against your real log.`);
  };

  const handleCommit = () => {
    if (!preview) return;
    const batchId = preview.rows.find((r) => r.trip)?.trip?.sourceBatchId ?? `imp-${Date.now()}`;
    const base = viewingSample ? [] : trips;
    const committed = commitImportBatch(base, preview);
    persistTripsSlice(committed);
    setLastBatchId(batchId);
    setStatusMsg(`Committed ${preview.validCount} valid row(s) to your real log (sample rows excluded). Skipped ${preview.duplicateCount} duplicate(s) and ${preview.errorCount} error(s).`);
    setPreview(null);
  };

  const handleUndo = () => {
    if (!lastBatchId) return;
    const res = undoImportBatch(trips, lastBatchId);
    if (!res.ok) {
      showError(`Undo blocked: ${res.blockedConflicts.length} trip(s) linked to submitted claims (${res.blockedConflicts.map((c) => c.linkedClaimId).join(', ')}).`);
      return;
    }
    persistTripsSlice(res.trips);
    showStatus(`Undid import batch: removed ${res.removedCount} row(s).`);
    setLastBatchId(null);
  };

  const handlePreviewBatchShift = () => {
    const validForShift = filteredTrips.filter(
      (t) => !(t.inputMode === 'odometer' && (t.odometerEnd100 ?? 0) < (t.odometerStart100 ?? 0))
    );
    if (validForShift.length === 0) {
      setStatusMsg('No valid trips in current filter to shift.');
      return;
    }
    const res = previewBatchDateShift(
      validForShift,
      shiftMode === 'week'
        ? { mode: 'days', deltaDays: 7 }
        : { mode: 'month', targetYearMonth: shiftTargetMonth }
    );
    setShiftPreview(res);
    setStatusMsg(
      `Shift preview ready for ${res.items.length} trip(s): ${res.ratePeriodChangeCount} cross-rate-period change(s), ${res.clampedDateCount} month-end date adjustment(s). Review before confirming.`
    );
  };

  const handleConfirmBatchShift = () => {
    if (!shiftPreview) return;
    const drafts = shiftPreview.items.map((i) => i.draftTrip);
    const base = viewingSample ? [] : trips;
    persistTripsSlice([...drafts, ...base]);
    setShiftPreview(null);
    setStatusMsg(`Confirmed and added ${drafts.length} shifted draft trip(s) (odometer & claim links cleared).`);
  };

  const handleReloadFromTab = async () => {
    const loaded = await loadBrowserWorkspace();
    setWs(loaded);
    {
      setTrips(loaded.trips);
      setViewingSample(false);
    }
    setVehicles(loaded.vehicles);
    setRoutes(loaded.routes);
    setTabConflict(null);
    setStatusMsg('Reloaded latest changes from the other browser tab.');
  };

  const handleDuplicateLastMonth = () => {
    const [yStr, mStr] = copyTargetMonth.split('-');
    const year = Number(yStr) || 2026;
    const month = Number(mStr) || 8;
    const maxDayInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const requestedDay = Math.max(1, Math.min(31, Number(copyTargetDay) || 1));
    const clampedDay = Math.min(requestedDay, maxDayInMonth);
    const targetDate = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
    const monthEndNotice = requestedDay > maxDayInMonth
      ? ` Note: ${copyTargetMonth} has only ${maxDayInMonth} days, so day ${requestedDay} was adjusted to ${targetDate}.`
      : '';

    const drafts: TripRecord[] = routes.map((r, i) => ({
      tripId: `dup-${Date.now()}-${i}`,
      vehicleId: vehicles[0]?.alias || 'Camry Hybrid',
      incurredDate: targetDate,
      route: `${r.name} (draft copy)`,
      client: r.client,
      purpose: r.purpose,
      inputMode: 'oneway',
      miles100: r.oneWayMiles100,
      roundTrip: false,
      parkingTollsCents: 0,
      revision: 1,
    }));
    const base = viewingSample ? [] : trips;
    persistTripsSlice([...drafts, ...base]);
    setStatusMsg(`Copied ${drafts.length} saved route(s) as unconfirmed draft trips for ${targetDate}.${monthEndNotice}`);
  };

  const handleAddVehicle = () => {
    const alias = newVehAlias.trim();
    if (!alias) return;
    if (vehicles.some((v) => v.alias.toLowerCase() === alias.toLowerCase())) {
      showError(`Vehicle "${alias}" already exists.`);
      return;
    }
    const next: VehicleProfile = {
      vehicleId: alias,
      alias,
      defaultMpg: Math.max(1, Number(newVehMpg) || 25),
      companyRate: Math.max(0, Number(newVehRate) || 0.5),
    };
    persistTripsSlice(trips, routes, [...vehicles, next], !viewingSample);
    setNewVehAlias('');
    showStatus(`Added vehicle profile "${alias}".`);
  };

  const handleAddRoute = () => {
    const name = newRouteName.trim();
    const miles = Number(newRouteMiles);
    if (!name || !Number.isFinite(miles) || miles <= 0) {
      showError('Enter a route name and positive one-way distance.');
      return;
    }
    const next: SavedRoute = {
      routeId: `rt-${Date.now()}`,
      name,
      origin: newRouteOrigin.trim() || 'Origin',
      destination: newRouteDest.trim() || 'Destination',
      oneWayMiles100: milesToHundredths(miles),
      purpose: newRoutePurpose,
    };
    persistTripsSlice(trips, [...routes, next], vehicles, !viewingSample);
    setNewRouteName('');
    setNewRouteOrigin('');
    setNewRouteDest('');
    setStatusMsg(`Added reusable route "${name}".`);
  };

  const handleDeleteRoute = (routeId: string) => {
    persistTripsSlice(trips, routes.filter((r) => r.routeId !== routeId), vehicles, !viewingSample);
    setStatusMsg('Removed saved route (existing trips were not modified).');
  };

  const handleExportXlsx = async () => {
    setExporting('xlsx');
    try {
      const { buildMileageLogWorkbook } = await import('../core/exporters/xlsx');
      const buf = await buildMileageLogWorkbook(filteredTrips, { companyRate: ws?.companyRate ?? 0.5 });
      triggerBinaryDownload(`mileage-log-${exportSuffix}.xlsx`, buf, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      setStatusMsg(`Downloaded filled XLSX workbook (${filteredTrips.length} filtered trips).`);
    } finally {
      setExporting(null);
    }
  };

  const handleExportPdf = async () => {
    setExporting('pdf');
    try {
      const { buildMileagePdf } = await import('../core/exporters/pdf');
      const bytes = await buildMileagePdf({
        title: `IRS Mileage Log (${exportSuffix.toUpperCase()})`,
        subtitle: 'Generated locally by Mileage & Expense Studio. Per-trip rounding half-up to $0.01.',
        trips: filteredTrips,
        companyRate: ws?.companyRate ?? 0.5,
        includeSignature: false,
      });
      triggerBinaryDownload(`mileage-log-${exportSuffix}.pdf`, bytes, 'application/pdf');
      setStatusMsg(`Downloaded filled US Letter PDF (${filteredTrips.length} filtered trips).`);
    } finally {
      setExporting(null);
    }
  };

  const handleExportCsv = () => {
    triggerTextDownload(`mileage-log-${exportSuffix}.csv`, exportMileageLogCsv(filteredTrips, { companyRate: ws?.companyRate ?? 0.5 }));
    setStatusMsg(`Downloaded UTF-8 BOM CSV (${filteredTrips.length} filtered trips).`);
  };

  const handleExportVehicleReportCsv = () => {
    triggerTextDownload(
      `annual-vehicle-report-${filterYear === 'ALL' ? 'all' : filterYear}.csv`,
      exportAnnualVehicleReportCsv(annualReport)
    );
    showStatus('Downloaded Annual Vehicle Mileage Report CSV.');
  };

  const updateTripField = (id: string, patch: Partial<TripRecord>) => {
    const target = trips.find((t) => t.tripId === id);
    if (target?.linkedClaimId) {
      showError(`Edit blocked: "${target.route}" is locked to claim ${target.linkedClaimId}. Void the unpaid claim first.`);
      return;
    }
    if (viewingSample) {
      setTrips(trips.map((t) => (t.tripId === id ? { ...t, ...patch } : t)));
      showStatus('Sample preview updated in memory only. Add a row or import CSV to start saving your own log.');
      return;
    }
    persistTripsSlice(trips.map(t => {
      if (t.tripId !== id) return t;
      const row = { ...t, ...patch, revision: t.revision + 1 };
      if (row.purpose === t.purpose && row.incurredDate === t.incurredDate) return row;
      const fresh = priceTrip({ ...row, pricing: undefined, frozenRateCents100: null, frozenRateLabel: null }, ws ?? {});
      return { ...fresh, pricing: t.pricing ? { ...t.pricing, paidDate: null } : fresh.pricing };
    }));
  };

  const handleDeleteTripRow = (trip: TripRecord) => {
    if (trip.linkedClaimId) {
      showError(`Delete blocked: "${trip.route}" is linked to claim ${trip.linkedClaimId}. Void the unpaid claim first.`);
      return;
    }
    const next = trips.filter((t) => t.tripId !== trip.tripId);
    if (viewingSample) {
      setTrips(next);
      showStatus(`Removed "${trip.route}" from sample preview.`);
      return;
    }
    persistTripsSlice(next);
    showStatus(`Removed trip "${trip.route}".`);
  };

  const totalMiles = filteredTrips.reduce((acc, t) => acc + (t.inputMode === 'odometer' && (t.odometerEnd100 ?? 0) < (t.odometerStart100 ?? 0) ? 0 : t.inputMode === 'oneway' && t.roundTrip ? t.miles100 * 2 : t.miles100), 0);
  const businessMiles = filteredTrips.reduce((acc, t) => acc + (t.purpose !== 'business' || (t.inputMode === 'odometer' && (t.odometerEnd100 ?? 0) < (t.odometerStart100 ?? 0)) ? 0 : t.inputMode === 'oneway' && t.roundTrip ? t.miles100 * 2 : t.miles100), 0);
  const businessShare = totalMiles > 0 ? Math.round((businessMiles / totalMiles) * 100) : 0;

  const mappingFields: Array<{ key: ColField; label: string }> = [
    { key: 'date', label: 'Date' },
    { key: 'vehicleId', label: 'Vehicle' },
    { key: 'route', label: 'Route' },
    { key: 'client', label: 'Client' },
    { key: 'project', label: 'Project' },
    { key: 'purpose', label: 'Purpose' },
    { key: 'miles', label: 'Miles' },
    { key: 'parking', label: 'Parking' },
    { key: 'odometerStart', label: 'Start Odo' },
    { key: 'odometerEnd', label: 'End Odo' },
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      {tabConflict && (
        <div className="banner banner-warn" role="alert">
          <span><strong>Cross-tab edit detected:</strong> Another tab saved newer workspace data.</span>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button type="button" className="btn-forest btn-sm" onClick={handleReloadFromTab}>Reload latest</button>
            <button type="button" className="btn-white btn-sm" onClick={() => setTabConflict(null)}>Keep my copy</button>
          </div>
        </div>
      )}
      {wsLoaded && viewingSample && (
        <div className="banner banner-warn" role="status">
          <span><strong>Sample preview:</strong> Sample trips are not saved to browser storage. Adding a row, shifting trips, or importing CSV automatically starts your clean personal log.</span>
          <button type="button" className="btn-white btn-sm" onClick={() => persistTripsSlice([])}>Start blank log</button>
        </div>
      )}
      {errMsg && <div className="banner banner-err" role="alert">{errMsg}</div>}
      {statusMsg && <div className="banner banner-ok" role="status">{statusMsg}</div>}

      {/* Unified Plausible-Style Mileage Log KPI Strip */}
      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label">Filtered trips</div>
          <strong className="kpi-value">{filteredTrips.length}</strong>
          <div className="kpi-sub">of {trips.length} total recorded</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Business miles</div>
          <strong className="kpi-value">{formatMiles(businessMiles)} mi</strong>
          <div className="kpi-sub">{businessShare}% business share</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Total valid miles</div>
          <strong className="kpi-value">{formatMiles(totalMiles)} mi</strong>
          <div className="kpi-sub">{vehicles.length} vehicle profile(s)</div>
        </div>
        <div className="kpi-card is-accent">
          <div className="kpi-label">Odometer audit</div>
          <strong className="kpi-value" style={{ color: odoIssues.length > 0 ? 'var(--err)' : 'var(--ok)' }}>
            {odoIssues.length === 0 ? 'Clean' : `${odoIssues.length} flag${odoIssues.length === 1 ? '' : 's'}`}
          </strong>
          <div className="kpi-sub">{odoIssues.length === 0 ? 'No continuity errors' : 'Review highlighted below'}</div>
        </div>
      </div>

      {/* Quarterly, Client & Project Filters + Scoped Export */}
      <div className="panel">
        <div className="panel-top">
          <strong>Filter by quarter, client, or project &amp; export</strong>
          <span style={{ fontSize: 'var(--t-sm)', color: 'var(--muted)' }}>
            {filteredTrips.length} of {trips.length} trips · {formatMiles(totalMiles)} mi · {viewingSample ? 'Sample preview' : !ws ? 'Storage unavailable' : !ws.autoSave ? 'Session only' : saveStatus === 'saving' ? 'Saving...' : saveStatus === 'error' ? 'Not saved. Reload latest data.' : 'Saved locally'}
          </span>
        </div>
        <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: 'var(--t-sm)', fontWeight: 600 }}>
              Year
              <select value={filterYear} onChange={(e) => setFilterYear(e.target.value)} style={{ height: '34px', borderRadius: '8px', border: '1px solid var(--border-input)', padding: '0 8px', background: '#FFF' }}>
                <option value="ALL">All years</option>
                {yearOptions.map((y) => <option key={y} value={y}>{y}</option>)}
              </select>
            </label>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: 'var(--t-sm)', fontWeight: 600 }}>
              Quarter
              <select value={filterQuarter} onChange={(e) => setFilterQuarter(e.target.value as TaxQuarter)} style={{ height: '34px', borderRadius: '8px', border: '1px solid var(--border-input)', padding: '0 8px', background: '#FFF' }}>
                <option value="ALL">All quarters</option>
                <option value="Q1">Q1 (Jan–Mar)</option>
                <option value="Q2">Q2 (Apr–Jun)</option>
                <option value="Q3">Q3 (Jul–Sep)</option>
                <option value="Q4">Q4 (Oct–Dec)</option>
              </select>
            </label>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: 'var(--t-sm)', fontWeight: 600 }}>
              Client
              <select value={filterClient} onChange={(e) => setFilterClient(e.target.value)} style={{ height: '34px', borderRadius: '8px', border: '1px solid var(--border-input)', padding: '0 8px', background: '#FFF' }}>
                <option value="ALL">All clients</option>
                {clientOptions.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </label>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: 'var(--t-sm)', fontWeight: 600 }}>
              Project
              <select value={filterProject} onChange={(e) => setFilterProject(e.target.value)} style={{ height: '34px', borderRadius: '8px', border: '1px solid var(--border-input)', padding: '0 8px', background: '#FFF' }}>
                <option value="ALL">All projects</option>
                {projectOptions.map((p) => <option key={p} value={p}>{p}</option>)}
              </select>
            </label>
            {(filterYear !== 'ALL' || filterQuarter !== 'ALL' || filterClient !== 'ALL' || filterProject !== 'ALL') && (
              <button type="button" className="btn-white btn-sm" onClick={() => { setFilterYear('ALL'); setFilterQuarter('ALL'); setFilterClient('ALL'); setFilterProject('ALL'); }}>
                Clear filters
              </button>
            )}
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: '16px', flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
              <button type="button" className="btn-forest btn-sm" onClick={handleExportXlsx} disabled={exporting !== null}>
                {exporting === 'xlsx' ? 'Building XLSX...' : `Export filtered XLSX (${filteredTrips.length})`}
              </button>
              <button type="button" className="btn-white btn-sm" onClick={handleExportPdf} disabled={exporting !== null}>
                {exporting === 'pdf' ? 'Building PDF...' : 'Export filtered PDF'}
              </button>
              <button type="button" className="btn-white btn-sm" onClick={handleExportCsv}>Export filtered CSV</button>
            </div>
            <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
              <span style={{ fontSize: 'var(--t-sm)', color: 'var(--muted)' }}>Blank templates:</span>
              <a className="btn-white btn-sm" href="/downloads/irs-mileage-log-template.xlsx" download>Blank XLSX</a>
              <a className="btn-white btn-sm" href="/downloads/irs-mileage-log-printable-blank.pdf" download>Blank PDF</a>
            </div>
          </div>
        </div>
      </div>

      {/* Batch Shift (+1 Week / Target Month) with Cross-Rate-Period Diff Preview */}
      <div className="panel">
        <div className="panel-top">
          <strong>Batch shift routes (+1 week or target month) with rate-change preview</strong>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
            <select aria-label="Batch shift mode" value={shiftMode} onChange={(e) => { setShiftMode(e.target.value as 'week' | 'month'); setShiftPreview(null); }} style={{ height: '34px', borderRadius: '8px', border: '1px solid var(--border-input)', padding: '0 8px', background: '#FFF' }}>
              <option value="week">Shift filtered trips +1 week (+7 days)</option>
              <option value="month">Adjust filtered trips to target month</option>
            </select>
            {shiftMode === 'month' && (
              <input type="month" aria-label="Batch shift target month" value={shiftTargetMonth} onChange={(e) => { setShiftTargetMonth(e.target.value); setShiftPreview(null); }} style={{ height: '34px', borderRadius: '8px', border: '1px solid var(--border-input)', padding: '0 8px', background: '#FFF' }} />
            )}
            <button type="button" className="btn-forest btn-sm" onClick={handlePreviewBatchShift}>Preview shift &amp; rate diff</button>
          </div>
        </div>
        {shiftPreview && (
          <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div className="banner banner-warn">
              <span>
                <strong>{shiftPreview.items.length}</strong> draft trip(s) · Cross-rate-period changes: <strong>{shiftPreview.ratePeriodChangeCount}</strong> · Net IRS estimate diff: <strong>{shiftPreview.netIrsDiffCents >= 0 ? '+' : ''}{formatCents(shiftPreview.netIrsDiffCents)}</strong>
              </span>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button type="button" className="btn-forest btn-sm" onClick={handleConfirmBatchShift}>Confirm &amp; add drafts</button>
                <button type="button" className="btn-white btn-sm" onClick={() => setShiftPreview(null)}>Cancel</button>
              </div>
            </div>
            <div className="table-wrap" style={{ maxHeight: '220px', overflowY: 'auto', border: '1px solid var(--border)', borderRadius: '8px' }}>
              <table className="data-table table-compact">
                <thead><tr><th>Route</th><th>Old → New Date</th><th>Rate Period Transition</th><th className="num">Old Est.</th><th className="num">New Est.</th><th className="num">Diff</th></tr></thead>
                <tbody>
                  {shiftPreview.items.map((it) => (
                    <tr key={it.originalTripId} className={it.ratePeriodChanged ? 'is-hl' : ''}>
                      <td><strong>{it.route}</strong>{it.dateClampedNote && <div style={{ color: 'var(--warn)' }}>{it.dateClampedNote}</div>}</td>
                      <td className="tnum">{it.originalDate} → {it.newDate}</td>
                      <td>{it.ratePeriodChanged ? <strong>{it.oldRateLabel} → {it.newRateLabel}</strong> : it.newRateLabel}</td>
                      <td className="num">{it.oldIrsCents !== null ? formatCents(it.oldIrsCents) : 'No rate'}</td>
                      <td className="num">{it.newIrsCents !== null ? formatCents(it.newIrsCents) : 'No rate'}</td>
                      <td className="num" style={{ fontWeight: 700, color: it.diffCents && it.diffCents !== 0 ? 'var(--copper)' : 'var(--muted)' }}>
                        {it.diffCents === null ? '-' : `${it.diffCents >= 0 ? '+' : ''}${formatCents(it.diffCents)}`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* CSV Upload / Excel Paste Importer */}
      <div className="panel">
        <div className="panel-top">
          <strong>CSV file upload or Excel paste importer</strong>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
            <input ref={csvFileRef} type="file" accept=".csv,.txt,text/csv" aria-label="Import CSV file" onChange={handleCsvFileUpload} style={{ display: 'none' }} aria-hidden="true" tabIndex={-1} />
            <button type="button" className="btn-white btn-sm" onClick={() => csvFileRef.current?.click()}>Upload .csv file</button>
            <input type="month" aria-label="Target month for route copy" value={copyTargetMonth} onChange={(e) => setCopyTargetMonth(e.target.value)} style={{ height: '34px', borderRadius: '8px', border: '1px solid var(--border-input)', padding: '0 8px', background: '#FFF' }} />
            <input type="number" min={1} max={31} aria-label="Target day of month" value={copyTargetDay} onChange={(e) => setCopyTargetDay(e.target.value)} style={{ height: '34px', width: '60px', borderRadius: '8px', border: '1px solid var(--border-input)', padding: '0 8px', background: '#FFF' }} title="Day of month (1-31)" />
            <button type="button" className="btn-white btn-sm" onClick={handleDuplicateLastMonth}>Copy saved routes as drafts</button>
            {lastBatchId && <button type="button" className="btn-white btn-sm" onClick={handleUndo}>Undo last batch</button>}
          </div>
        </div>
        <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <label htmlFor="pasteArea" style={{ fontSize: 'var(--t-sm)', color: 'var(--muted)' }}>
            Upload a <code>.csv</code> file or paste comma-/tab-separated rows from Excel, then map columns below before previewing. Arbitrary <code>.xlsx</code> uploads are not parsed directly.
          </label>
          <textarea
            id="pasteArea"
            rows={4}
            value={pasteText}
            onChange={(e) => { setPasteText(e.target.value); setPreview(null); }}
            style={{ width: '100%', padding: '10px 12px', borderRadius: '10px', border: '1px solid var(--border-input)', fontFamily: 'inherit', fontSize: 'var(--t-sm)' }}
          />
          {parsedTable.headers.length > 0 && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(125px, 1fr))', gap: '8px', background: 'var(--sand-soft)', padding: '10px', borderRadius: '8px', border: '1px solid var(--border)' }}>
              {mappingFields.map(({ key, label }) => (
                <label key={key} style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: 'var(--t-sm)' }}>
                  <strong>{label}</strong>
                  <select
                    value={mapping[key]}
                    onChange={(e) => setMapping({ ...mapping, [key]: Number(e.target.value) })}
                    style={{ height: '30px', borderRadius: '6px', border: '1px solid var(--border-input)', background: '#FFF' }}
                  >
                    <option value={-1}>(Unmapped)</option>
                    {parsedTable.headers.map((h, i) => (
                      <option key={`${key}-${i}`} value={i}>{`${i + 1}: ${h}`}</option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
          )}
          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
            <button type="button" className="btn-white btn-sm" onClick={handleAutoDetect}>Auto-map headers</button>
            <button type="button" className="btn-forest btn-sm" onClick={handlePreview}>Preview import</button>
            {preview && (
              <button type="button" className="btn-white btn-sm" onClick={handleCommit}>
                Commit {preview.validCount} valid row(s) (skip {preview.duplicateCount} dup / {preview.errorCount} err)
              </button>
            )}
          </div>
          {preview && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div className="banner banner-warn">
                <span>
                  Valid: <strong>{preview.validCount}</strong> · Duplicates: <strong>{preview.duplicateCount}</strong> · Errors: <strong>{preview.errorCount}</strong>
                </span>
              </div>
              <div className="table-wrap" style={{ maxHeight: '220px', overflowY: 'auto', border: '1px solid var(--border)', borderRadius: '8px' }}>
                <table className="data-table">
                  <thead><tr><th>Row #</th><th>Status</th><th>Details</th></tr></thead>
                  <tbody>
                    {preview.rows.map((r) => (
                      <tr key={r.rowNumber} className={r.status === 'error' ? 'has-err' : ''}>
                        <td className="tnum">{r.rowNumber}</td>
                        <td style={{ fontWeight: 700, textTransform: 'capitalize', color: r.status === 'valid' ? 'var(--ok)' : r.status === 'duplicate' ? 'var(--warn)' : 'var(--err)' }}>{r.status}</td>
                        <td>{r.status === 'valid' && r.trip ? `${r.trip.incurredDate} · ${r.trip.vehicleId} · ${r.trip.route} (${formatMiles(r.trip.miles100)} mi)` : r.reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Annual Vehicle Report & Saved Routes */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(340px, 100%), 1fr))', gap: '20px' }}>
        <div className="panel">
          <div className="panel-top">
            <strong>Annual vehicle report ({filterYear === 'ALL' ? 'All years' : filterYear})</strong>
            <button type="button" className="btn-white btn-sm" onClick={handleExportVehicleReportCsv}>Export report CSV</button>
          </div>
          <div className="table-wrap">
            <table className="data-table table-compact">
              <thead><tr><th>Vehicle</th><th className="num">Biz</th><th className="num">Med/Char</th><th className="num">Total</th><th className="num">Biz %</th><th className="num">Unclass.</th><th className="num">IRS Est.</th></tr></thead>
              <tbody>
                {annualReport.map((v) => (
                  <tr key={v.vehicleId}>
                    <td><strong>{v.vehicleId}</strong></td>
                    <td className="num">{formatMiles(v.businessMiles100)}</td>
                    <td className="num">{formatMiles(v.medicalMiles100 + v.charityMiles100)}</td>
                    <td className="num" style={{ fontWeight: 700 }}>{formatMiles(v.recordedSubtotal100)}</td>
                    <td className="num">{v.businessSharePct}%</td>
                    <td className="num" style={{ color: v.unclassifiedGapMiles100 > 0 ? 'var(--warn)' : 'var(--muted)' }}>{formatMiles(v.unclassifiedGapMiles100)}</td>
                    <td className="num" style={{ fontWeight: 700 }}>{formatCents(v.irsEstimateCents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="panel-body" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))', gap: '8px', alignItems: 'end', borderTop: '1px solid var(--border)' }}>
            <label className="cf">Vehicle alias<div className="input-unit"><input placeholder="e.g. Cargo Van" value={newVehAlias} onChange={(e) => setNewVehAlias(e.target.value)} /></div></label>
            <label className="cf">Default MPG<div className="input-unit"><input type="number" min="1" value={newVehMpg} onChange={(e) => setNewVehMpg(e.target.value)} className="tnum" /></div></label>
            <label className="cf">Company rate<div className="input-unit"><input type="number" step="0.01" min="0" value={newVehRate} onChange={(e) => setNewVehRate(e.target.value)} className="tnum" /></div></label>
            <button type="button" className="btn-forest btn-sm" onClick={handleAddVehicle} style={{ height: '42px' }}>Add vehicle</button>
          </div>
        </div>

        <div className="panel">
          <div className="panel-top"><strong>Saved routes ({routes.length})</strong></div>
          <div className="table-wrap">
            <table className="data-table table-compact">
              <thead><tr><th>Route</th><th className="num">1-way mi</th><th>Purpose</th><th /></tr></thead>
              <tbody>
                {routes.map((r) => (
                  <tr key={r.routeId}>
                    <td><strong>{r.name}</strong><div style={{ fontSize: 'var(--t-sm)', color: 'var(--muted)' }}>{r.origin} → {r.destination}</div></td>
                    <td className="num">{formatMiles(r.oneWayMiles100)}</td>
                    <td style={{ textTransform: 'capitalize' }}>{r.purpose}</td>
                    <td style={{ textAlign: 'right' }}><button type="button" className="btn-white btn-sm" onClick={() => handleDeleteRoute(r.routeId)}>Delete</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="panel-body" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', alignItems: 'end', borderTop: '1px solid var(--border)' }}>
            <label className="cf" style={{ gridColumn: '1 / -1' }}>Route name<div className="input-unit"><input placeholder="Office to Warehouse C" value={newRouteName} onChange={(e) => setNewRouteName(e.target.value)} /></div></label>
            <label className="cf">Origin<div className="input-unit"><input placeholder="Origin" value={newRouteOrigin} onChange={(e) => setNewRouteOrigin(e.target.value)} /></div></label>
            <label className="cf">Destination<div className="input-unit"><input placeholder="Destination" value={newRouteDest} onChange={(e) => setNewRouteDest(e.target.value)} /></div></label>
            <label className="cf">One-way mi<div className="input-unit"><input type="number" step="0.1" min="0.1" value={newRouteMiles} onChange={(e) => setNewRouteMiles(e.target.value)} className="tnum" /></div></label>
            <div style={{ display: 'flex', gap: '6px', alignItems: 'end' }}>
              <select aria-label="Saved route purpose" value={newRoutePurpose} onChange={(e) => setNewRoutePurpose(e.target.value as TripPurpose)} style={{ height: '38px', borderRadius: '8px', border: '1px solid var(--border-input)', background: '#FFF', flex: 1 }}>
                <option value="business">Business</option>
                <option value="medical">Medical</option>
                <option value="charity">Charity</option>
              </select>
              <button type="button" className="btn-forest btn-sm" onClick={handleAddRoute} style={{ height: '38px' }}>Save</button>
            </div>
          </div>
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

      {/* Full Trip Table with Client & Project */}
      <div className="panel">
        <div className="panel-top">
          <strong>Editable mileage log ({filteredTrips.length})</strong>
          <button
            type="button"
            className="btn-white btn-sm"
            onClick={() => {
              const base = viewingSample ? [] : trips;
              persistTripsSlice([
                {
                  tripId: `manual-${Date.now()}`,
                  vehicleId: vehicles[0]?.alias || 'Camry Hybrid',
                  incurredDate: localToday(),
                  route: 'New client trip',
                  client: filterClient !== 'ALL' ? filterClient : '',
                  project: filterProject !== 'ALL' ? filterProject : '',
                  purpose: 'business',
                  inputMode: 'total',
                  miles100: milesToHundredths(15),
                  parkingTollsCents: 0,
                  revision: 1,
                },
                ...base,
              ]);
              showStatus(viewingSample ? 'Started your personal log with a new trip row.' : 'Added a new trip row.');
            }}
          >
            Add trip row
          </button>
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Vehicle</th>
                <th>Route</th>
                <th>Client / Project</th>
                <th>Purpose</th>
                <th className="num">Miles</th>
                <th className="num">Parking ($)</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {filteredTrips.length === 0 ? (
                <tr><td colSpan={9} style={{ textAlign: 'center', padding: '28px', color: 'var(--muted)' }}>No trips match the current filter.</td></tr>
              ) : (
                filteredTrips.map((t) => {
                  const isBad = t.inputMode === 'odometer' && (t.odometerEnd100 ?? 0) < (t.odometerStart100 ?? 0);
                  const isLocked = Boolean(t.linkedClaimId);
                  const effectiveMiles100 = t.inputMode === 'oneway' && t.roundTrip ? t.miles100 * 2 : t.miles100;
                  const missingRoute = !t.route.trim();
                  const zeroMiles = !isBad && effectiveMiles100 <= 0;
                  const isIncomplete = !isBad && !isLocked && (missingRoute || zeroMiles);
                  const statusLabel = isBad
                    ? 'Odometer rollback'
                    : isLocked
                      ? `Claimed (${t.linkedClaimId})`
                      : missingRoute && zeroMiles
                        ? 'Missing route & miles'
                        : missingRoute
                          ? 'Missing route'
                          : zeroMiles
                            ? 'Enter miles > 0'
                            : 'Ready';
                  const vehicleChoices = [...new Set([...vehicles.map((v) => v.alias), t.vehicleId])];
                  return (
                    <tr key={t.tripId} className={isBad ? 'has-err' : ''}>
                      <td>
                        <input
                          type="date"
                          aria-label={`Trip date for ${t.route}`}
                          value={t.incurredDate}
                          disabled={isLocked}
                          onChange={(e) => updateTripField(t.tripId, { incurredDate: e.target.value })}
                          className="tnum"
                          style={{ width: '132px', border: '1px solid var(--border-input)', borderRadius: '6px', padding: '3px 6px', fontSize: 'var(--t-sm)', background: '#FFF' }}
                        />
                      </td>
                      <td>
                        <select
                          aria-label={`Vehicle for ${t.route}`}
                          value={t.vehicleId}
                          disabled={isLocked}
                          onChange={(e) => updateTripField(t.tripId, { vehicleId: e.target.value })}
                          style={{ maxWidth: '138px', border: '1px solid var(--border-input)', borderRadius: '6px', padding: '3px 6px', fontSize: 'var(--t-sm)', background: '#FFF' }}
                        >
                          {vehicleChoices.map((v) => <option key={v} value={v}>{v}</option>)}
                        </select>
                      </td>
                      <td>
                        <input
                          aria-label={`Route for ${t.incurredDate}`}
                          value={t.route}
                          disabled={isLocked}
                          onChange={(e) => updateTripField(t.tripId, { route: e.target.value })}
                          style={{ width: '150px', border: '1px solid var(--border-input)', borderRadius: '6px', padding: '3px 6px', fontSize: 'var(--t-sm)', fontWeight: 600, background: '#FFF' }}
                        />
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                          <input
                            aria-label="Client"
                            placeholder="Client"
                            value={t.client ?? ''}
                            disabled={isLocked}
                            onChange={(e) => updateTripField(t.tripId, { client: e.target.value })}
                            style={{ width: '84px', border: '1px solid var(--border-input)', borderRadius: '6px', padding: '3px 6px', fontSize: 'var(--t-sm)', background: '#FFF' }}
                          />
                          <input
                            aria-label="Project"
                            placeholder="Project"
                            value={t.project ?? ''}
                            disabled={isLocked}
                            onChange={(e) => updateTripField(t.tripId, { project: e.target.value })}
                            style={{ width: '84px', border: '1px solid var(--border-input)', borderRadius: '6px', padding: '3px 6px', fontSize: 'var(--t-sm)', background: '#FFF' }}
                          />
                        </div>
                      </td>
                      <td>
                        <select aria-label={`Purpose for ${t.route}`} value={t.purpose} disabled={isLocked} onChange={(e) => updateTripField(t.tripId, { purpose: e.target.value as TripPurpose })} style={{ border: '1px solid var(--border-input)', borderRadius: '6px', padding: '3px 6px', fontSize: 'var(--t-sm)', background: '#FFF' }}>
                          <option value="business">Business</option>
                          <option value="medical">Medical</option>
                          <option value="charity">Charity</option>
                          <option value="commute">Commute</option>
                          <option value="personal">Personal</option>
                        </select>
                      </td>
                      <td className="num">
                        {t.inputMode === 'odometer' ? (
                          <span className="tnum" title="Odometer entry">{isBad ? '-' : formatMiles(effectiveMiles100)}</span>
                        ) : (
                          <input
                            type="number"
                            step="0.1"
                            min="0"
                            aria-label={`Miles for ${t.route}`}
                            value={(effectiveMiles100 / 100).toString()}
                            disabled={isLocked}
                            onChange={(e) => {
                              const parsed = Math.max(0, Number(e.target.value) || 0);
                              updateTripField(t.tripId, { inputMode: 'total', roundTrip: false, miles100: milesToHundredths(parsed) });
                            }}
                            className="tnum"
                            style={{ width: '74px', textAlign: 'right', border: '1px solid var(--border-input)', borderRadius: '6px', padding: '3px 6px', fontSize: 'var(--t-sm)', background: '#FFF' }}
                          />
                        )}
                      </td>
                      <td className="num">
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          aria-label={`Parking dollars for ${t.route}`}
                          value={(t.parkingTollsCents / 100).toFixed(2)}
                          disabled={isLocked}
                          onChange={(e) => {
                            const cents = Math.max(0, Math.round((Number(e.target.value) || 0) * 100));
                            updateTripField(t.tripId, { parkingTollsCents: cents });
                          }}
                          className="tnum"
                          style={{ width: '74px', textAlign: 'right', border: '1px solid var(--border-input)', borderRadius: '6px', padding: '3px 6px', fontSize: 'var(--t-sm)', background: '#FFF' }}
                        />
                      </td>
                      <td style={{ fontSize: 'var(--t-sm)', color: isBad ? 'var(--err)' : isIncomplete ? 'var(--warn)' : 'var(--forest)', fontWeight: 600 }}>
                        {statusLabel}
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <button
                          type="button"
                          className="btn-white btn-sm"
                          disabled={isLocked}
                          onClick={() => handleDeleteTripRow(t)}
                          style={{ color: isLocked ? 'var(--muted)' : 'var(--err)' }}
                        >
                          Remove
                        </button>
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
