import { localToday } from '../core/money';
import React, { useEffect, useRef, useState } from 'react';
import { calculateTrip } from '../core/calculator';
import { exportMileageLogCsv, triggerTextDownload } from '../core/exporters/csv';
import { formatCents, formatMiles, milesToHundredths } from '../core/money';
import { PrivateMemoryStore } from '../core/storage';
import type { TripRecord } from '../core/ledger';

export default function PrivateWorkbench() {
  const storeRef = useRef(new PrivateMemoryStore());
  const [trips, setTrips] = useState<TripRecord[]>([]);
  const [route, setRoute] = useState('');
  const [miles, setMiles] = useState('25');
  const [date, setDate] = useState('2026-07-15');
  const [msg, setMsg] = useState<string | null>(null);
  const [warnMsg, setWarnMsg] = useState<string | null>(null);

  // Clear memory on browser back-forward cache restore (M20)
  useEffect(() => setDate(localToday()), []);

  useEffect(() => {
    const onPageShow = (e: PageTransitionEvent) => {
      if (e.persisted) {
        storeRef.current.wipe();
        setTrips([]);
        setRoute('');
        setWarnMsg(null);
        setMsg('Private memory cleared after navigation restore.');
      }
    };
    window.addEventListener('pageshow', onPageShow);
    return () => {
      window.removeEventListener('pageshow', onPageShow);
      storeRef.current.wipe();
    };
  }, []);

  // Warn before accidentally closing/refreshing a non-empty memory-only session
  useEffect(() => {
    if (trips.length === 0) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [trips.length]);

  const handleAdd = () => {
    const numMiles = Number(miles);
    if (!Number.isFinite(numMiles) || numMiles <= 0) {
      setMsg(null);
      setWarnMsg('Enter a positive mileage distance above 0.');
      return;
    }
    const t: TripRecord = {
      tripId: `priv-${Date.now()}`,
      vehicleId: 'Private vehicle',
      incurredDate: date,
      route: route.trim() || 'Private trip',
      purpose: 'business',
      inputMode: 'total',
      miles100: milesToHundredths(numMiles),
      parkingTollsCents: 0,
      revision: 1,
    };
    storeRef.current.addTrip(t);
    setTrips(storeRef.current.getSnapshot().trips);
    setRoute('');
    setWarnMsg(null);
    setMsg('Added to RAM only. Zero browser storage or network requests.');
  };

  const handleWipe = () => {
    storeRef.current.wipe();
    setTrips([]);
    setRoute('');
    setWarnMsg(null);
    setMsg('Private memory wiped. Downloaded files remain your responsibility to clear.');
  };

  const handleExport = () => {
    triggerTextDownload('private-mileage-session.csv', exportMileageLogCsv(trips));
    setWarnMsg(null);
    setMsg('Exported session CSV. Remember to delete downloaded files when done on a shared computer.');
  };

  let uncoveredCount = 0;
  const totalIrs = trips.reduce((acc, t) => {
    const c = calculateTrip({ incurredDate: t.incurredDate, purpose: t.purpose, inputMode: 'total', miles: t.miles100 / 100 });
    if (c.irs.status === 'uncovered') uncoveredCount++;
    return acc + (c.irs.cents ?? 0);
  }, 0);
  const totalMiles100 = trips.reduce((acc, t) => acc + t.miles100, 0);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <div className="banner banner-private">
        <span><strong>Private mode (RAM only):</strong> Does not read normal history and never writes to IndexedDB, localStorage, URL parameters, or third-party requests.</span>
        <button type="button" className="btn-white btn-sm" onClick={handleWipe}>Wipe memory now</button>
      </div>
      {msg && <div className="banner banner-ok" role="status">{msg}</div>}
      {warnMsg && <div className="banner banner-warn" role="alert">{warnMsg}</div>}
      {uncoveredCount > 0 && (
        <div className="banner banner-warn" role="status">
          <span>{uncoveredCount} session trip(s) fall outside covered IRS rate dates (2020–2027) and are excluded from the IRS estimate total until official rates are announced.</span>
        </div>
      )}

      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label">Session trips (RAM)</div>
          <strong className="kpi-value">{trips.length}</strong>
          <div className="kpi-sub">Cleared on refresh or close</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Session miles</div>
          <strong className="kpi-value">{formatMiles(totalMiles100)} mi</strong>
          <div className="kpi-sub">Isolated from normal logs</div>
        </div>
        <div className="kpi-card is-accent">
          <div className="kpi-label">IRS estimate (RAM)</div>
          <strong className="kpi-value">{formatCents(totalIrs)}</strong>
          <div className="kpi-sub">Zero third-party fonts or SW</div>
        </div>
      </div>

      <div className="panel">
        <div className="panel-top"><strong>Add memory-only trip</strong></div>
        <div className="panel-body" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(170px, 100%), 1fr))', gap: '12px', alignItems: 'end' }}>
          <label className="cf">Date<div className="input-unit"><input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div></label>
          <label className="cf">Miles<div className="input-unit"><input type="number" step="0.01" min="0.01" value={miles} onChange={(e) => setMiles(e.target.value)} className="tnum" /></div></label>
          <label className="cf">Label / Route<div className="input-unit"><input placeholder="Memory-only note" value={route} onChange={(e) => setRoute(e.target.value)} /></div></label>
          <button type="button" className="btn-forest" onClick={handleAdd}>Add in memory</button>
        </div>
      </div>

      <div className="panel">
        <div className="panel-top">
          <strong>Session trips ({trips.length}) · IRS est. {formatCents(totalIrs)}</strong>
          <button type="button" className="btn-white btn-sm" onClick={handleExport} disabled={trips.length === 0}>Export CSV</button>
        </div>
        <div className="table-wrap">
          <table className="data-table table-compact">
            <thead><tr><th>Date</th><th>Route</th><th className="num">Miles</th></tr></thead>
            <tbody>
              {trips.length === 0 ? (
                <tr><td colSpan={3} style={{ textAlign: 'center', padding: '28px 16px', color: 'var(--muted)' }}>Memory is empty.</td></tr>
              ) : (
                trips.map((t) => (
                  <tr key={t.tripId} className="row-new">
                    <td className="tnum">{t.incurredDate}</td>
                    <td>{t.route}</td>
                    <td className="num">{formatMiles(t.miles100)}</td>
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
