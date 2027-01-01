import { localToday } from '../core/money';
import { evaluateTrip } from '../core/trip-pricing';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { calculateTrip, summarizeTripCalculations } from '../core/calculator';
import {
  loadBrowserWorkspace,
  SAMPLE_DATASETS,
  subscribeWorkspaceUpdates,
  updateBrowserWorkspace,
  type WorkspaceState,
} from '../core/browser-workspace';
import { exportMileageLogCsv, triggerTextDownload } from '../core/exporters/csv';
import type { TripRecord } from '../core/ledger';
import {
  dollarsToCents,
  formatCents,
  formatMiles,
  formatRateCents,
  milesToHundredths,
} from '../core/money';
import { getLatestCoveredDate, type TripPurpose } from '../core/rates';
import { useAnimatedCents } from './useAnimatedCents';

function safeParking(value: string) {
  return /^\d+(?:\.\d+)?$/.test(value) && Number(value) <= 1e9 ? dollarsToCents(value) : 0;
}

const QUICK_SAMPLES = [
  { miles: '100', rate: '0.50', date: '2026-07-15', purpose: 'business' as TripPurpose, park: '6.00', mpg: '25', gas: '3.50', mode: 'distance' as const, rt: false },
  { miles: '100', rate: '0.50', date: '2026-06-30', purpose: 'business' as TripPurpose, park: '6.00', mpg: '25', gas: '3.50', mode: 'distance' as const, rt: false },
  { miles: '12.5', rate: '0.65', date: '2026-07-10', purpose: 'business' as TripPurpose, park: '4.00', mpg: '30', gas: '3.60', mode: 'distance' as const, rt: true },
];

export default function TripCalculatorWorkbench() {
  const [inputMode, setInputMode] = useState<'distance' | 'odometer'>('distance');
  const [miles, setMiles] = useState('100');
  const [odoStart, setOdoStart] = useState('100');
  const [odoEnd, setOdoEnd] = useState('125');
  const [companyRate, setCompanyRate] = useState('0.50');
  const [date, setDate] = useState('2026-07-15');
  const [purpose, setPurpose] = useState<TripPurpose>('business');
  const [parking, setParking] = useState('6.00');
  const [mpg, setMpg] = useState('25');
  const [gasPrice, setGasPrice] = useState('3.50');
  const [employerUsesIrsRate, setEmployerUsesIrsRate] = useState(false);
  const [paymentDate, setPaymentDate] = useState('');
  const [roundTrip, setRoundTrip] = useState(false);
  const [accOpen, setAccOpen] = useState(false);
  const [activeMode, setActiveMode] = useState<'employer' | 'irs' | 'fuel'>('employer');
  const [quickIdx, setQuickIdx] = useState(0);
  const [pulseKey, setPulseKey] = useState(0);

  const [workspace, setWorkspace] = useState<WorkspaceState | null>(null);
  const [trips, setTrips] = useState<TripRecord[]>(SAMPLE_DATASETS.sales);
  const [savedDraft, setSavedDraft] = useState<TripRecord[]>([]);
  const [viewingSample, setViewingSample] = useState(true);
  const [sampleKey, setSampleKey] = useState<'sales' | 'gig' | 'roundtrip'>('sales');
  const [purposeFilter, setPurposeFilter] = useState<TripPurpose | null>(null);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [tabConflict, setTabConflict] = useState<string | null>(null);
  const [newestTripId, setNewestTripId] = useState<string | null>(null);
  const [addedConfirm, setAddedConfirm] = useState(false);
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [sliderDragging, setSliderDragging] = useState(false);
  const [toast, setToast] = useState<{ text: string; tone: 'ok' | 'error' } | null>(null);
  const writing = useRef(false);
  const accInnerRef = useRef<HTMLDivElement | null>(null);
  const segDistBtnRef = useRef<HTMLButtonElement | null>(null);
  const segOdoBtnRef = useRef<HTMLButtonElement | null>(null);
  const latestCoveredDate = useMemo(() => getLatestCoveredDate(), []);

  useEffect(() => {
    if (accInnerRef.current) {
      accInnerRef.current.inert = !accOpen;
    }
  }, [accOpen]);

  const showToast = (text: string, tone: 'ok' | 'error' = 'ok') => {
    setToast({ text, tone });
    window.setTimeout(() => setToast((cur) => (cur?.text === text ? null : cur)), 2400);
  };

  // Honor ?period=2020..2027 presets from /irs-mileage-rate/ (default remains 2026-07-15 / 76¢ until 2027-01-01)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const period = params.get('period');
    const periodDates: Record<string, string> = {
      '2020': '2020-06-15',
      '2021': '2021-06-15',
      '2022-h1': '2022-03-15',
      '2022-h2': '2022-09-15',
      '2023': '2023-06-15',
      '2024': '2024-06-15',
      '2025': '2025-06-15',
      '2026-h1': '2026-03-15',
      '2026-h2': '2026-07-15',
      '2027': '2027-01-15',
    };
    if (period && periodDates[period]) {
      setDate(periodDates[period]);
    } else setDate(localToday());
  }, []);

  // Load persisted IndexedDB workspace (keeps sample copy non-destructive if empty)
  useEffect(() => {
    loadBrowserWorkspace()
      .then((ws) => {
        setWorkspace(ws);
        setCompanyRate(String(ws.companyRate));
        setMpg(String(ws.mpg));
        setGasPrice(String(ws.gasPrice));
        if (ws.trips.length > 0) {
          setTrips(ws.trips);
          setSavedDraft(ws.trips);
          setViewingSample(false);
          setSaveState('saved');
        }
      })
      .catch(() => setSaveState('error'));

    return subscribeWorkspaceUpdates((updatedAt) => {
      setTabConflict(updatedAt);
    });
  }, []);

  const handleReloadFromTab = async () => {
    const ws = await loadBrowserWorkspace();
    setWorkspace(ws);
    setTrips(ws.trips);
    setSavedDraft(ws.trips);
    setViewingSample(false);
    setCompanyRate(String(ws.companyRate));
    setGasPrice(String(ws.gasPrice));
    setMpg(String(ws.mpg));
    setSaveState('saved');
    setTabConflict(null);
    showToast('Reloaded latest changes from the other tab.');
  };

  const persistTrips = async (next: TripRecord[]) => {
    if (writing.current) return false;
    if (!workspace || tabConflict) {
      showToast('Not saved. Reload the latest workspace before editing.', 'error');
      return false;
    }
    if (workspace.autoSave) {
      writing.current = true;
      setSaveState('saving');
      try {
        const saved = await updateBrowserWorkspace(latest => ({
          ...latest, trips: next,
          companyRate: companyRate === '' ? latest.companyRate : Number(companyRate),
          mpg: mpg === '' ? latest.mpg : Number(mpg),
          gasPrice: gasPrice === '' ? latest.gasPrice : Number(gasPrice),
        }), workspace);
        setWorkspace(saved);
        setSaveState('saved');
      } catch {
        setSaveState('error');
        showToast('Not saved. Check browser storage or reload the latest log.', 'error');
        return false;
      } finally { writing.current = false; }
    } else setSaveState('idle');
    setTrips(next);
    setSavedDraft(next);
    setViewingSample(false);
    return true;
  };

  const quickCalc = useMemo(() => {
    const parkingCents = safeParking(parking);
    return calculateTrip({
      incurredDate: date,
      isEmployeeReimbursement: employerUsesIrsRate,
      employerUsesIrsRate,
      paidDate: employerUsesIrsRate && paymentDate ? paymentDate : null,
      purpose,
      inputMode: inputMode === 'odometer' ? 'odometer' : 'oneway',
      miles: inputMode === 'distance' ? miles : undefined,
      roundTrip: inputMode === 'distance' && roundTrip,
      odometerStart: inputMode === 'odometer' ? odoStart : undefined,
      odometerEnd: inputMode === 'odometer' ? odoEnd : undefined,
      companyRateDollarsPerMile: companyRate,
      parkingTollsCents: parkingCents,
      allowParkingInEmployer: true,
      mpg,
      gasPriceDollarsPerGallon: gasPrice,
    });
  }, [inputMode, miles, odoStart, odoEnd, companyRate, date, employerUsesIrsRate, paymentDate, purpose, parking, mpg, gasPrice, roundTrip]);

  const isFutureUncoveredDate = Boolean(date && date > latestCoveredDate && quickCalc.irs.status === 'uncovered');

  useEffect(() => {
    setPulseKey((k) => k + 1);
  }, [quickCalc.employer.totalCents, quickCalc.irs.cents, quickCalc.fuel.cents]);

  const ledgerEvaluated = useMemo(() => {
    return trips.map((t) => ({
      trip: t,
      result: evaluateTrip(t, { companyRate: Number(companyRate), mpg: Number(mpg), gasPrice: Number(gasPrice) }),
    }));
  }, [trips, companyRate, mpg, gasPrice]);

  const summary = useMemo(
    () => summarizeTripCalculations(ledgerEvaluated.map((e) => ({ purpose: e.trip.purpose, result: e.result }))),
    [ledgerEvaluated]
  );

  const visibleLedgerEvaluated = useMemo(
    () => (purposeFilter ? ledgerEvaluated.filter(({ trip }) => trip.purpose === purposeFilter) : ledgerEvaluated),
    [ledgerEvaluated, purposeFilter]
  );

  const handleAddTrip = async () => {
    if (!date || (parking && !/^\d+(?:\.\d+)?$/.test(parking)) || (!employerUsesIrsRate && quickCalc.employer.totalCents == null) ||
        (purpose === 'business' && employerUsesIrsRate && quickCalc.employer.totalCents == null) ||
        [parking, mpg, gasPrice, companyRate].some(v => v && (!Number.isFinite(Number(v)) || Number(v) < 0 || Number(v) > 1e9))) {
      showToast('Check the date, rate and non-negative input values.', 'error');
      return;
    }
    if (quickCalc.errors.length > 0) {
      showToast(quickCalc.errors[0], 'error');
      return;
    }
    if (quickCalc.effectiveMiles100 <= 0) {
      showToast('Enter a trip distance above 0 miles before adding to your log.', 'error');
      return;
    }
    const id = `trip-${crypto.randomUUID()}`;
    const newTrip: TripRecord = {
      tripId: id,
      vehicleId: workspace?.vehicles[0]?.alias ?? 'Camry Hybrid',
      incurredDate: date,
      frozenRateCents100: quickCalc.irs.rate?.rateCents100 ?? null,
      frozenRateLabel: quickCalc.irs.rate?.label ?? null,
      pricing: {
        employerUsesIrsRate, paidDate: employerUsesIrsRate && paymentDate ? paymentDate : null,
        companyRate: companyRate === '' ? null : Number(companyRate),
        mpg: mpg === '' ? null : Number(mpg),
        gasPrice: gasPrice === '' ? null : Number(gasPrice),
      },
      route: inputMode === 'odometer' ? `Trip (odometer ${odoStart} to ${odoEnd})` : `Work trip (${miles} mi${roundTrip ? ' x 2' : ''})`,
      purpose,
      inputMode: inputMode === 'odometer' ? 'odometer' : 'oneway',
      miles100: inputMode === 'odometer' ? quickCalc.effectiveMiles100 : milesToHundredths(miles || 0),
      roundTrip: inputMode === 'distance' && roundTrip,
      odometerStart100: inputMode === 'odometer' ? milesToHundredths(odoStart || 0) : null,
      odometerEnd100: inputMode === 'odometer' ? milesToHundredths(odoEnd || 0) : null,
      parkingTollsCents: safeParking(parking),
      revision: 1,
    };

    const baseTrips = viewingSample ? savedDraft : trips;
    const next = [newTrip, ...baseTrips];
    if (!await persistTrips(next)) return;
    setNewestTripId(id);
    setAddedConfirm(true);
    window.setTimeout(() => setAddedConfirm(false), 1250);
    showToast(workspace?.autoSave ? 'Trip saved to your browser mileage log.' : 'Auto-save is off. Trip added to this session only.');
    document.getElementById('workbench')?.scrollIntoView({ behavior: 'smooth' });
  };

  const handleSampleCycle = () => {
    const nextIdx = (quickIdx + 1) % QUICK_SAMPLES.length;
    setQuickIdx(nextIdx);
    const s = QUICK_SAMPLES[nextIdx];
    setMiles(s.miles);
    setCompanyRate(s.rate);
    setDate(s.date);
    setPurpose(s.purpose);
    setParking(s.park);
    setMpg(s.mpg);
    setGasPrice(s.gas);
    setInputMode(s.mode);
    setRoundTrip(s.rt);
  };

  const handleSwitchDataset = (key: 'sales' | 'gig' | 'roundtrip') => {
    if (!viewingSample) setSavedDraft(trips);
    setSampleKey(key);
    setTrips(SAMPLE_DATASETS[key]);
    setViewingSample(true);
  };

  const handleRestoreDraft = () => {
    setTrips(savedDraft);
    setViewingSample(false);
  };

  const handleDeleteTrip = (tripId: string) => {
    const target = trips.find((t) => t.tripId === tripId);
    if (target?.linkedClaimId) {
      showToast(`Blocked: trip is linked to submitted claim ${target.linkedClaimId}. Void the unpaid claim first.`, 'error');
      return;
    }
    const next = trips.filter((t) => t.tripId !== tripId);
    if (viewingSample) setTrips(next);
    else void persistTrips(next);
  };

  const handleQuickExportCsv = () => {
    const csv = exportMileageLogCsv(trips, {
      companyRate: Number(companyRate),
      mpg: Number(mpg),
      gasPrice: Number(gasPrice),
    });
    triggerTextDownload(`mileage-log-filled-${date || 'undated'}.csv`, csv);
    showToast('Downloaded filled CSV with UTF-8 BOM.');
  };

  const handleCopySummary = async () => {
    if (quickCalc.errors.length > 0) return;
    const empStr = quickCalc.employer.totalCents !== null ? formatCents(quickCalc.employer.totalCents) : 'N/A';
    const irsStr = quickCalc.irs.status === 'ok' && quickCalc.irs.cents !== null ? formatCents(quickCalc.irs.cents) : 'N/A';
    const fuelStr = quickCalc.fuel.status === 'ok' && quickCalc.fuel.cents !== null ? formatCents(quickCalc.fuel.cents) : 'N/A';
    const text = [
      `Trip summary (${date || 'undated'}, ${formatMiles(quickCalc.effectiveMiles100)} mi, ${purpose}):`,
      `- Employer reimbursement: ${empStr}`,
      `- IRS standard mileage estimate: ${irsStr}`,
      `- Gasoline fuel cost: ${fuelStr}`,
      `Note: Three independent estimates for records only; never summed together.`,
    ].join('\n');
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setCopiedSummary(true);
      window.setTimeout(() => setCopiedSummary(false), 1600);
      showToast('Copied 3-mode trip summary to clipboard.');
    } catch {
      showToast('Clipboard unavailable in this browser context.', 'error');
    }
  };

  const hasDistanceErr = quickCalc.errors.length > 0;
  const hasNegativeRate = !hasDistanceErr && quickCalc.employer.reason === 'negative_rate';
  const isGasPriceInvalid = !hasDistanceErr && quickCalc.fuel.status === 'unavailable' && quickCalc.fuel.reason === 'gas_price_required';

  const sameBasisText = useMemo(() => {
    if (hasDistanceErr) return 'Fix the distance input above to compare all three estimates.';
    if (hasNegativeRate) return 'Employer estimate paused because company rate is negative. IRS and fuel estimates stay active.';
    if (isGasPriceInvalid) return 'Fuel paused because gas price is negative or blank. Employer and IRS estimates stay active.';
    if (quickCalc.fuel.status === 'unavailable') return 'Fuel paused because MPG is 0. Employer and IRS estimates stay active.';
    if (quickCalc.employer.status !== 'ok' || quickCalc.employer.mileageCents === null) {
      return 'Employer estimate unavailable. IRS and fuel estimates remain independent.';
    }
    const empBase = quickCalc.employer.mileageCents;
    const fuel = quickCalc.fuel.cents ?? 0;
    const diff = empBase - fuel;
    return `Same-basis excluding parking: Employer ${formatCents(empBase)} vs. fuel ${formatCents(fuel)} (${diff >= 0 ? '+' : ''}${formatCents(diff)}).`;
  }, [quickCalc, hasDistanceErr, hasNegativeRate, isGasPriceInvalid]);

  const sliderVal = inputMode === 'odometer'
    ? Math.min(500, Math.max(0, Math.round(quickCalc.effectiveMiles100 / 100)))
    : Math.min(500, Math.max(0, Math.round(Number(miles) || 0)));
  const sliderPct = `${Math.min(100, Math.max(0, (sliderVal / 500) * 100))}%`;

  const animEmployerCents = useAnimatedCents(hasDistanceErr || quickCalc.employer.status !== 'ok' ? null : quickCalc.employer.totalCents);
  const animIrsCents = useAnimatedCents(hasDistanceErr || quickCalc.irs.status !== 'ok' ? null : quickCalc.irs.cents);
  const animFuelCents = useAnimatedCents(hasDistanceErr || quickCalc.fuel.status !== 'ok' ? null : quickCalc.fuel.cents);
  const animLedgerEmployer = useAnimatedCents(summary.employerTotalCents);
  const animLedgerIrs = useAnimatedCents(summary.irsTotalCents);

  const compareBars = useMemo(() => {
    const emp = hasDistanceErr || quickCalc.employer.status !== 'ok' ? 0 : Math.max(0, quickCalc.employer.totalCents ?? 0);
    const irs = hasDistanceErr || quickCalc.irs.status !== 'ok' ? 0 : Math.max(0, quickCalc.irs.cents ?? 0);
    const fuel = hasDistanceErr || quickCalc.fuel.status !== 'ok' ? 0 : Math.max(0, quickCalc.fuel.cents ?? 0);
    const maxVal = Math.max(emp, irs, fuel, 1);
    return {
      empPct: emp > 0 ? Math.max(4, Math.round((emp / maxVal) * 100)) : 0,
      irsPct: irs > 0 ? Math.max(4, Math.round((irs / maxVal) * 100)) : 0,
      fuelPct: fuel > 0 ? Math.max(4, Math.round((fuel / maxVal) * 100)) : 0,
    };
  }, [quickCalc, hasDistanceErr]);

  return (
    <>
      <section className="mes-hero" id="top">
        <div className="mes-hero-bg" aria-hidden="true" />
        <div className="mes-hero-veil" aria-hidden="true" />
        <div className="mes-hero-inner" data-layout-group="page" data-layout-region="hero">
          <div className="mes-hero-intro hero-enter-1">
            <h1 data-type-role="display">Mileage reimbursement calculator</h1>
            <p className="mes-hero-copy">
              Price every work trip, three ways: compare employer reimbursement, the IRS estimate for your trip date, and fuel cost side by side. Pick one answer and never add them.
            </p>
          </div>

          <div className="mes-hero-actions hero-enter-2">
            <div className="hero-cta-row">
              <a className="btn-forest hero-primary-cta" href="#calcCard">Calculate a trip</a>
              <a className="hero-text-link" href="#how-it-works">See how the three methods compare →</a>
            </div>
            <div className="mes-hero-checks">
              <span><i className="ck" aria-hidden="true">✓</i>Free to use</span>
              <span><i className="ck" aria-hidden="true">✓</i>Runs locally in your browser</span>
              <span><i className="ck" aria-hidden="true">✓</i>No account required</span>
            </div>
            <a className="mes-rate-link" href="/irs-mileage-rate/">Compare IRS mileage rates by year</a>
          </div>

          {/* Elevated Zero-Jump Trip Calculator Card */}
          <div className="mes-calc-card hero-enter-3" id="calcCard" aria-label="Trip calculator">
            <div className="cc-head">
              <div>
                <h2>Trip calculator</h2>
                <p className="cc-sub">Free and local to your browser. Amounts update as you type.</p>
              </div>
              <button type="button" className="pill-sample" onClick={handleSampleCycle}>
                <svg
                  className="sample-spin-icon"
                  style={{ transform: `rotate(${quickIdx * 180}deg)` }}
                  width="13"
                  height="13"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
                  <path d="M3 3v5h5" />
                  <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />
                  <path d="M16 16h5v5" />
                </svg>
                <span>Sample trip</span>
              </button>
            </div>

            <div className="seg-sliding" data-index={inputMode === 'odometer' ? '1' : '0'} role="group" aria-label="Distance input method" style={{ marginBottom: '14px' }}>
              <div className="seg-thumb" aria-hidden="true" />
              <button
                ref={segDistBtnRef}
                type="button"
                aria-pressed={inputMode === 'distance'}
                onClick={() => setInputMode('distance')}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
                    e.preventDefault();
                    setInputMode('odometer');
                    setRoundTrip(false);
                    segOdoBtnRef.current?.focus();
                  }
                }}
              >
                Trip distance
              </button>
              <button
                ref={segOdoBtnRef}
                type="button"
                aria-pressed={inputMode === 'odometer'}
                onClick={() => {
                  setInputMode('odometer');
                  setRoundTrip(false);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                    e.preventDefault();
                    setInputMode('distance');
                    segDistBtnRef.current?.focus();
                  }
                }}
              >
                Odometer
              </button>
            </div>

            <div key={inputMode} className="cc-grid tab-stage">
              {inputMode === 'distance' ? (
                <div className="cf">
                  <label htmlFor="cMiles">Distance</label>
                  <div className="input-unit">
                    <input id="cMiles" type="number" step="0.01" min="0" value={miles} onChange={(e) => setMiles(e.target.value)} className="tnum" />
                    <span className="unit-suffix">miles</span>
                  </div>
                </div>
              ) : (
                <div className="cf">
                  <label htmlFor="cOdoStart">Odometer readings</label>
                  <div className="odo-pair">
                    <div className="input-unit">
                      <input id="cOdoStart" type="number" step="0.01" value={odoStart} onChange={(e) => setOdoStart(e.target.value)} aria-label="Start odometer" className="tnum" />
                    </div>
                    <span className="odo-sep">to</span>
                    <div className="input-unit">
                      <input id="cOdoEnd" type="number" step="0.01" value={odoEnd} onChange={(e) => setOdoEnd(e.target.value)} aria-label="End odometer" className="tnum" />
                    </div>
                  </div>
                </div>
              )}

              <div className="cf">
                <label htmlFor="cEmpRate">Company rate</label>
                <div className="input-unit">
                  <input id="cEmpRate" type="number" step="0.0001" min="0" value={companyRate} onChange={(e) => setCompanyRate(e.target.value)} className="tnum" />
                  <span className="unit-suffix">$/mi</span>
                </div>
              </div>

              <div className="cf">
                <label htmlFor="cDate">Trip date</label>
                <div className="input-unit">
                  <input id="cDate" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
                </div>
              </div>

              <div className="cf">
                <label htmlFor="cPurpose">Purpose</label>
                <div className="input-unit">
                  <select id="cPurpose" value={purpose} onChange={(e) => setPurpose(e.target.value as TripPurpose)}>
                    <option value="business">Business</option>
                    <option value="medical">Medical or moving</option>
                    <option value="charity">Charity</option>
                    <option value="commute">Commute (non-deductible)</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="slider-row">
              <span>{inputMode === 'odometer' ? 'Odometer span' : 'Distance slider'}</span>
              <div
                className={`range-wrap ${sliderDragging ? 'is-dragging' : ''}`}
                style={{ '--slider-pct': sliderPct } as React.CSSProperties}
              >
                {inputMode !== 'odometer' && (
                  <span className="range-bubble" aria-hidden="true">
                    {quickCalc.errors.length > 0 ? 'Invalid' : `${formatMiles(quickCalc.effectiveMiles100)} mi`}
                  </span>
                )}
                <input
                  type="range"
                  className="range-craft"
                  style={{ '--slider-pct': sliderPct } as React.CSSProperties}
                  min={0}
                  max={500}
                  step={1}
                  value={sliderVal}
                  disabled={inputMode === 'odometer'}
                  onPointerDown={() => setSliderDragging(true)}
                  onPointerUp={() => setSliderDragging(false)}
                  onPointerCancel={() => setSliderDragging(false)}
                  onBlur={() => setSliderDragging(false)}
                  onChange={(e) => setMiles(e.target.value)}
                  aria-label="Distance slider"
                />
              </div>
              <span className="slider-readout">
                {quickCalc.errors.length > 0 ? 'Invalid' : `${formatMiles(quickCalc.effectiveMiles100)} mi`}
              </span>
            </div>

            {inputMode === 'distance' && (
              <div className="dist-ticks" aria-label="Quick distance presets">
                {[25, 100, 250, 500].map((preset) => {
                  const isCur = Math.abs((Number(miles) || 0) - preset) < 0.001;
                  return (
                    <button
                      key={preset}
                      type="button"
                      className={`dist-tick ${isCur ? 'is-active' : ''}`}
                      onClick={() => {
                        setMiles(String(preset));
                        setPulseKey((k) => k + 1);
                      }}
                    >
                      {preset} mi
                    </button>
                  );
                })}
              </div>
            )}

            <div className="accordion">
              <button type="button" className="acc-btn" aria-expanded={accOpen} onClick={() => setAccOpen((o) => !o)}>
                <div>
                  <strong>Parking, tolls and fuel</strong>{' '}
                  <span style={{ color: 'var(--muted)' }}>
                    · {formatCents(safeParking(parking))} parking · {mpg || 0} MPG
                  </span>
                </div>
                <span className="acc-chevron" aria-hidden="true">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                    <path d="m6 9 6 6 6-6" />
                  </svg>
                </span>
              </button>
              <div className={`acc-collapse ${accOpen ? 'is-open' : ''}`} aria-hidden={!accOpen}>
                <div ref={accInnerRef} className="acc-collapse-inner">
                  <div className="acc-body">
                    <div className="cf">
                      <label htmlFor="cPark">Parking and tolls</label>
                      <div className="input-unit">
                        <input id="cPark" type="number" step="0.01" min="0" tabIndex={accOpen ? undefined : -1} value={parking} onChange={(e) => setParking(e.target.value)} className="tnum" />
                        <span className="unit-suffix">$</span>
                      </div>
                    </div>
                    <div className="cf">
                      <label htmlFor="cMpg">Vehicle MPG</label>
                      <div className="input-unit">
                        <input id="cMpg" type="number" step="0.001" min="0" tabIndex={accOpen ? undefined : -1} value={mpg} onChange={(e) => setMpg(e.target.value)} className="tnum" />
                        <span className="unit-suffix">MPG</span>
                      </div>
                    </div>
                    <div className="cf">
                      <label htmlFor="cGas">Gas price</label>
                      <div className="input-unit">
                        <input id="cGas" type="number" step="0.001" min="0" tabIndex={accOpen ? undefined : -1} value={gasPrice} onChange={(e) => setGasPrice(e.target.value)} className="tnum" />
                        <span className="unit-suffix">$/gal</span>
                      </div>
                    </div>
                    <div className="acc-rt">
                      <label style={{ display: 'inline-flex', gap: '7px', alignItems: 'center', cursor: inputMode === 'odometer' ? 'not-allowed' : 'pointer' }}>
                        <input
                          type="checkbox"
                          tabIndex={accOpen ? undefined : -1}
                          checked={roundTrip}
                          disabled={inputMode === 'odometer'}
                          onChange={(e) => setRoundTrip(e.target.checked)}
                          style={{ width: '16px', height: '16px', accentColor: 'var(--forest)' }}
                        />
                        <span>One-way entry: multiply round trip (×2)</span>
                      </label>
                      <span style={{ color: 'var(--muted)' }}>Locked off in Odometer mode</span>
                    </div>
                    <div className="acc-rt" style={{ paddingTop: '8px', borderTop: '1px dashed var(--border)' }}>
                      <label style={{ display: 'inline-flex', gap: '7px', alignItems: 'center', cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          tabIndex={accOpen ? undefined : -1}
                          checked={employerUsesIrsRate}
                          onChange={(e) => setEmployerUsesIrsRate(e.target.checked)}
                          style={{ width: '16px', height: '16px', accentColor: 'var(--forest)' }}
                        />
                        <span>Employer follows the IRS rate for the trip date</span>
                      </label>
                      {employerUsesIrsRate && (
                        <label style={{ display: 'inline-flex', gap: '6px', alignItems: 'center' }}>
                          <span style={{ color: 'var(--muted)' }}>Paid date:</span>
                          <input
                            type="date"
                            tabIndex={accOpen ? undefined : -1}
                            value={paymentDate}
                            onChange={(e) => setPaymentDate(e.target.value)}
                            aria-label="Reimbursement payment date"
                            style={{ height: '32px', border: '1px solid var(--border-input)', borderRadius: '7px', padding: '0 8px', background: '#FFF' }}
                          />
                        </label>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="answers-head">
              <strong>Three answers</strong>
              <span>Alternatives for one trip. Pick one, never add them.</span>
            </div>
            <div className="answers-grid" role="radiogroup" aria-label="Three calculation modes">
              <button type="button" className={`ans-card ${activeMode === 'employer' ? 'active' : ''}`} role="radio" aria-checked={activeMode === 'employer'} onClick={() => setActiveMode('employer')}>
                <div className="ans-lbl-row">
                  <span className="ans-lbl">Employer</span>
                  {activeMode === 'employer' && <span className="ans-check" aria-hidden="true">✓</span>}
                </div>
                <div key={`e-${pulseKey}`} className={`ans-val val-pulse ${hasDistanceErr || hasNegativeRate || quickCalc.employer.status !== 'ok' ? 'is-err' : ''}`}>
                  {hasDistanceErr ? 'Check input' : hasNegativeRate ? 'Invalid rate' : quickCalc.employer.status !== 'ok' ? 'Unavailable' : formatCents(animEmployerCents)}
                </div>
                <div className="ans-sub">
                  {hasDistanceErr
                    ? 'Fix distance input'
                    : hasNegativeRate
                      ? 'Enter company rate >= $0.00'
                      : purpose !== 'business'
                        ? 'Business trips only'
                        : employerUsesIrsRate
                          ? quickCalc.employer.provisional
                            ? 'Provisional IRS rate (enter paid date)'
                            : quickCalc.employer.rateLabel
                              ? `IRS ref · ${quickCalc.employer.rateLabel}`
                              : 'IRS rate unavailable'
                          : 'Claim from your company'}
                </div>
              </button>

              <button type="button" className={`ans-card ${activeMode === 'irs' ? 'active' : ''}`} role="radio" aria-checked={activeMode === 'irs'} onClick={() => setActiveMode('irs')}>
                <div className="ans-lbl-row">
                  <span className="ans-lbl">IRS estimate</span>
                  {activeMode === 'irs' && <span className="ans-check" aria-hidden="true">✓</span>}
                </div>
                <div key={`i-${pulseKey}`} className={`ans-val val-pulse ${quickCalc.errors.length || quickCalc.irs.status !== 'ok' ? 'is-err' : ''}`}>
                  {quickCalc.errors.length ? 'Check input' : quickCalc.irs.status === 'uncovered' ? 'No rate' : formatCents(animIrsCents)}
                </div>
                <div className="ans-sub">
                  {quickCalc.errors.length > 0
                    ? 'Fix distance input'
                    : quickCalc.irs.rate
                      ? `${quickCalc.irs.rate.label} · ${formatRateCents(quickCalc.irs.rate.rateCents100)}/mi`
                      : isFutureUncoveredDate
                        ? '2028 IRS rate pending'
                        : 'Outside covered dates'}
                </div>
              </button>

              <button type="button" className={`ans-card ${activeMode === 'fuel' ? 'active' : ''}`} role="radio" aria-checked={activeMode === 'fuel'} onClick={() => setActiveMode('fuel')}>
                <div className="ans-lbl-row">
                  <span className="ans-lbl">Fuel cost</span>
                  {activeMode === 'fuel' && <span className="ans-check" aria-hidden="true">✓</span>}
                </div>
                <div key={`f-${pulseKey}`} className={`ans-val val-pulse ${quickCalc.errors.length || quickCalc.fuel.status !== 'ok' ? 'is-err' : ''}`}>
                  {quickCalc.errors.length ? 'Check input' : quickCalc.fuel.status === 'unavailable' ? (isGasPriceInvalid ? 'Invalid gas' : 'MPG req.') : formatCents(animFuelCents)}
                </div>
                <div className="ans-sub">
                  {quickCalc.errors.length > 0
                    ? 'Fix distance input'
                    : quickCalc.fuel.status === 'unavailable'
                      ? (isGasPriceInvalid ? 'Enter gas price >= $0.00' : 'Enter MPG above 0')
                      : `Gasoline only · ${mpg} MPG`}
                </div>
              </button>
            </div>

            {quickCalc.errors.length === 0 && (
              <div className="compare-meter" aria-hidden="true">
                <div className={`cm-row ${activeMode === 'employer' ? 'is-active' : ''}`}>
                  <span className="cm-lbl">Employer</span>
                  <div className="cm-track"><div className="cm-fill is-forest" style={{ width: `${compareBars.empPct}%` }} /></div>
                </div>
                <div className={`cm-row ${activeMode === 'irs' ? 'is-active' : ''}`}>
                  <span className="cm-lbl">IRS</span>
                  <div className="cm-track"><div className="cm-fill is-copper" style={{ width: `${compareBars.irsPct}%` }} /></div>
                </div>
                <div className={`cm-row ${activeMode === 'fuel' ? 'is-active' : ''}`}>
                  <span className="cm-lbl">Fuel</span>
                  <div className="cm-track"><div className="cm-fill is-muted" style={{ width: `${compareBars.fuelPct}%` }} /></div>
                </div>
              </div>
            )}

            {isFutureUncoveredDate && (
              <div className="banner banner-warn" style={{ marginTop: '10px' }} role="status">
                <span>
                  2028 IRS standard mileage rates have not been announced yet (table covers through {latestCoveredDate}). You can still calculate <strong>Employer reimbursement</strong> with a custom company rate or check <a href="/irs-mileage-rate/" style={{ color: 'var(--forest)', fontWeight: 700 }}>IRS rates</a>.
                </span>
              </div>
            )}

            <div
              className={`basis-callout ${hasDistanceErr ? 'is-err' : hasNegativeRate || quickCalc.fuel.status === 'unavailable' ? 'is-warn' : ''}`}
              role="status"
            >
              <div className="basis-callout-main">
                {hasDistanceErr || hasNegativeRate || quickCalc.fuel.status === 'unavailable' ? (
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <circle cx="12" cy="12" r="10" />
                    <line x1="12" y1="8" x2="12" y2="12" />
                    <line x1="12" y1="16" x2="12.01" y2="16" />
                  </svg>
                ) : (
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                )}
                <span>{sameBasisText}</span>
              </div>
              {quickCalc.errors.length === 0 && (
                <button
                  type="button"
                  className={`copy-summary-btn ${copiedSummary ? 'is-copied' : ''}`}
                  onClick={handleCopySummary}
                >
                  {copiedSummary ? '✓ Copied' : 'Copy summary'}
                </button>
              )}
            </div>

            <div className="cc-actions">
              <button type="button" className={`btn-forest ${addedConfirm ? 'is-confirmed' : ''}`} disabled={!workspace || saveState === 'saving'} onClick={handleAddTrip}>
                {addedConfirm ? (
                  <>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <polyline className="check-draw-path" points="20 6 9 17 4 12" />
                    </svg>
                    <span>Added to log</span>
                  </>
                ) : (
                  'Add to mileage log'
                )}
              </button>
              <a className="btn-white" href="/mileage-reimbursement-form/">Create claim form</a>
            </div>
          </div>
        </div>
      </section>

      {/* Ramp-Inspired Live Local Workspace Ribbon */}
      <div className="live-strip" aria-label="Current ledger totals">
        <div className="live-strip-inner">
          <div className="live-strip-items">
            <div className="live-metric">
              <span className="live-metric-lbl">Logged trips</span>
              <span className="live-metric-val">{trips.length}</span>
            </div>
            <div className="live-metric">
              <span className="live-metric-lbl">Business miles</span>
              <span className="live-metric-val">{formatMiles(summary.businessMiles100)} mi</span>
            </div>
            <div className="live-metric">
              <span className="live-metric-lbl">Employer total</span>
              <span className="live-metric-val">{formatCents(animLedgerEmployer)}</span>
            </div>
            <div className="live-metric">
              <span className="live-metric-lbl">IRS estimate</span>
              <span className="live-metric-val">{formatCents(animLedgerIrs)}</span>
            </div>
          </div>
          <div className="live-metric">
            <span className="live-metric-lbl">Workspace</span>
            <span className="live-metric-val">
              {viewingSample ? 'Sample preview' : saveState === 'saving' ? 'Saving locally' : saveState === 'error' ? 'Save failed' : !workspace?.autoSave ? 'Session only' : saveState === 'saved' ? 'Saved on this device' : 'Ready'}
            </span>
          </div>
        </div>
      </div>

      <div className="shell" data-layout-group="page" data-layout-region="main">
        {/* 4 Bespoke 3D Illustrated Tool Cards */}
        <section className="tool-cards" aria-label="Core studio tools">
          <a className="t-card is-current" href="/">
            <div className="t-icon"><img src="/assets/icon-calculator.jpg" alt="Mileage calculator 3D icon" width="68" height="68" /></div>
            <div className="t-body"><h3>Mileage calculator</h3><p>Compare dated IRS rates and fuel costs.</p></div>
            <span className="t-arrow" aria-hidden="true">→</span>
          </a>
          <a className="t-card" href="/irs-mileage-log-template/">
            <div className="t-icon"><img src="/assets/icon-logbook.jpg" alt="Mileage logbook 3D icon" width="68" height="68" /></div>
            <div className="t-body"><h3>Mileage log</h3><p>Paste CSV, edit trips, and check gaps.</p></div>
            <span className="t-arrow" aria-hidden="true">→</span>
          </a>
          <a className="t-card" href="/mileage-reimbursement-form/">
            <div className="t-icon"><img src="/assets/icon-claim.jpg" alt="Claim form clipboard 3D icon" width="68" height="68" /></div>
            <div className="t-body"><h3>Claim form</h3><p>Approvals, payouts, and signed PDF.</p></div>
            <span className="t-arrow" aria-hidden="true">→</span>
          </a>
          <a className="t-card" href="/business-expense-tracker/">
            <div className="t-icon"><img src="/assets/icon-expense.jpg" alt="Expense tracker 3D icon" width="68" height="68" /></div>
            <div className="t-body"><h3>Expense tracker</h3><p>Schedule C labels and live XLSX.</p></div>
            <span className="t-arrow" aria-hidden="true">→</span>
          </a>
        </section>

        {/* V4 §3B 2/3 Trip Ledger + 1/3 Sticky Inspector */}
        <section id="workbench">
          <div className="wb-head">
            <h2>Interactive mileage log and claim preview</h2>
            <div className="wb-tools">
              <select value={sampleKey} onChange={(e) => handleSwitchDataset(e.target.value as 'sales' | 'gig' | 'roundtrip')} aria-label="Load sample dataset">
                <option value="sales">Sample: Weekly sales visits (2026 H1/H2 split)</option>
                <option value="gig">Sample: 1099 gig driver (per-trip rounding)</option>
                <option value="roundtrip">Sample: Client site round trip &amp; odometer</option>
              </select>
              <a className="btn-white btn-sm" href="/private/">Private mode</a>
              <button type="button" className="btn-white btn-sm" onClick={handleQuickExportCsv}>Export CSV</button>
            </div>
          </div>

          <div className="wb-grid">
            <div className="panel">
              <div className="panel-top">
                <strong>Trip ledger</strong>
                <span style={{ color: 'var(--muted)', fontSize: 'var(--t-sm)', display: 'inline-flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  {purposeFilter
                    ? `Showing ${visibleLedgerEvaluated.length} of ${trips.length} ${trips.length === 1 ? 'trip' : 'trips'} (${purposeFilter})`
                    : `${trips.length} ${trips.length === 1 ? 'trip' : 'trips'}`}{' '}
                  · {summary.errorCount} {summary.errorCount === 1 ? 'issue' : 'issues'} ·{' '}
                  {viewingSample ? 'Sample preview' : saveState === 'saving' ? 'Saving...' : saveState === 'saved' ? 'Saved locally' : saveState === 'error' ? 'Save failed' : 'Ready'}
                  {purposeFilter && (
                    <button
                      type="button"
                      onClick={() => setPurposeFilter(null)}
                      style={{ border: 0, background: 'transparent', color: 'var(--copper)', fontWeight: 600, fontSize: 'var(--t-sm)', cursor: 'pointer', padding: 0 }}
                    >
                      Show all
                    </button>
                  )}
                </span>
              </div>
              {tabConflict && (
                <div className="banner banner-warn" style={{ borderRadius: 0, borderLeft: 0, borderRight: 0, borderTop: 0 }} role="alert">
                  <span><strong>Updated in another tab:</strong> Reload latest saved trips before saving.</span>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <button type="button" className="btn-forest btn-sm" onClick={handleReloadFromTab}>Reload latest</button>
                    <button type="button" className="btn-white btn-sm" onClick={() => setTabConflict(null)}>Keep mine</button>
                  </div>
                </div>
              )}
              {viewingSample && (
                <div className="banner banner-warn" style={{ borderRadius: 0, borderLeft: 0, borderRight: 0, borderTop: 0 }}>
                  <span>Viewing a sample copy. Your saved draft is untouched.</span>
                  <button type="button" className="btn-forest btn-sm" onClick={handleRestoreDraft}>Restore draft</button>
                </div>
              )}
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Route and vehicle</th>
                      <th>Purpose</th>
                      <th className="num">Miles</th>
                      <th className="num">Parking</th>
                      <th className="num">{activeMode === 'employer' ? 'Employer' : activeMode === 'irs' ? 'IRS estimate' : 'Fuel cost'}</th>
                      <th>Rate or audit</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {ledgerEvaluated.length === 0 ? (
                      <tr>
                        <td colSpan={8} style={{ textAlign: 'center', padding: '36px 18px', color: 'var(--muted)' }}>
                          Your mileage log is empty. Add a trip from the calculator above,{' '}
                          <a href="/irs-mileage-log-template/" style={{ color: 'var(--copper)', fontWeight: 600 }}>paste CSV rows</a>, or load a sample.
                        </td>
                      </tr>
                    ) : visibleLedgerEvaluated.length === 0 ? (
                      <tr>
                        <td colSpan={8} style={{ textAlign: 'center', padding: '32px 18px', color: 'var(--muted)' }}>
                          No {purposeFilter} trips in the current log.{' '}
                          <button
                            type="button"
                            onClick={() => setPurposeFilter(null)}
                            style={{ border: 0, background: 'transparent', color: 'var(--copper)', fontWeight: 700, cursor: 'pointer', textDecoration: 'underline', padding: 0 }}
                          >
                            Show all trips
                          </button>
                        </td>
                      </tr>
                    ) : (
                      visibleLedgerEvaluated.map(({ trip, result }) => {
                        const isErr = result.errors.length > 0;
                        const isHl = !isErr && purposeFilter === trip.purpose;
                        const amt = isErr
                          ? '-'
                          : activeMode === 'employer'
                            ? formatCents(result.employer.totalCents)
                            : activeMode === 'irs'
                              ? result.irs.status === 'uncovered' ? 'No rate' : formatCents(result.irs.cents)
                              : result.fuel.status === 'unavailable' ? 'MPG req.' : formatCents(result.fuel.cents);

                        return (
                          <tr
                            key={trip.tripId}
                            className={`${isErr ? 'has-err' : ''} ${isHl ? 'is-hl' : ''} ${newestTripId === trip.tripId ? 'row-new' : ''}`}
                          >
                            <td className="tnum" style={{ whiteSpace: 'nowrap' }}>{trip.incurredDate}</td>
                            <td>
                              <strong>{trip.route}</strong>
                              <div className="sub-line">{trip.vehicleId}</div>
                            </td>
                            <td style={{ textTransform: 'capitalize' }}>{trip.purpose}</td>
                            <td className="num">{isErr ? '-' : formatMiles(result.effectiveMiles100)}</td>
                            <td className="num">{trip.parkingTollsCents > 0 ? formatCents(trip.parkingTollsCents) : '-'}</td>
                            <td className="num" style={{ fontWeight: 700 }}>{amt}</td>
                            <td style={{ fontSize: 'var(--t-sm)', whiteSpace: 'nowrap' }}>
                              {isErr ? (
                                <span style={{ color: 'var(--err)', fontWeight: 600 }}>Odometer rollback</span>
                              ) : result.irs.rate ? (
                                <span style={{ color: 'var(--forest)', fontWeight: 600 }}>
                                  {result.irs.rate.label} · {formatRateCents(result.irs.rate.rateCents100)}
                                </span>
                              ) : (
                                <span style={{ color: 'var(--warn)' }}>Uncovered date</span>
                              )}
                            </td>
                            <td>
                              <button
                                type="button"
                                aria-label="Remove trip"
                                onClick={() => handleDeleteTrip(trip.tripId)}
                                style={{ border: 0, background: 'transparent', cursor: 'pointer', color: 'var(--muted)', fontSize: '18px' }}
                              >
                                ×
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

            <aside className="panel wb-sticky" id="claim">
              <div className="panel-top">
                <strong>Summary and claim control</strong>
                <span style={{ color: 'var(--muted)', fontSize: 'var(--t-sm)' }}>Draft</span>
              </div>
              <div className="insp">
                <div className={`insp-row ${activeMode === 'employer' ? 'active' : ''}`}>
                  <div><strong>Employer reimbursement</strong><small>Business plus {formatCents(summary.employerParkingCents)} parking</small></div>
                  <span className="insp-num">{formatCents(summary.employerTotalCents)}</span>
                </div>
                <div className={`insp-row ${activeMode === 'irs' ? 'active' : ''}`}>
                  <div><strong>IRS mileage estimate</strong><small>Grouped by date and use</small></div>
                  <span className="insp-num">{formatCents(summary.irsTotalCents)}</span>
                </div>
                <div className={`insp-row ${activeMode === 'fuel' ? 'active' : ''}`}>
                  <div><strong>Fuel cost estimate</strong><small>All valid miles, excl. parking</small></div>
                  <span className="insp-num">{summary.fuelTotalCents === null ? (isGasPriceInvalid ? 'Invalid gas' : 'MPG req.') : formatCents(summary.fuelTotalCents)}</span>
                </div>
                <div className="note-box">
                  {summary.sameBasisBusinessDeltaCents === null
                    ? (isGasPriceInvalid
                        ? 'Fuel paused because gas price is negative or blank. Employer and IRS totals remain valid.'
                        : 'Fuel paused because MPG is 0. Employer and IRS totals remain valid.')
                    : `Same-basis business miles excluding parking: Employer (${formatCents(summary.employerTotalCents - summary.employerParkingCents)}) minus fuel (${formatCents(summary.businessFuelCents)}) = ${formatCents(summary.sameBasisBusinessDeltaCents)}. Never summed.`}
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginTop: '4px' }}>
                  <span style={{ fontFamily: 'var(--font-serif)', fontWeight: 700, color: 'var(--forest)' }}>By purpose</span>
                  {purposeFilter && (
                    <button type="button" onClick={() => setPurposeFilter(null)} style={{ border: 0, background: 'transparent', color: 'var(--copper)', fontWeight: 600, fontSize: 'var(--t-sm)', cursor: 'pointer' }}>
                      Show all
                    </button>
                  )}
                </div>
                {(['business', 'medical', 'charity', 'commute'] as TripPurpose[]).map((p) => {
                  const mi = p === 'business' ? summary.businessMiles100 : p === 'medical' ? summary.medicalMiles100 : p === 'charity' ? summary.charityMiles100 : summary.commuteMiles100;
                  if (mi === 0) return null;
                  const val = p === 'business' ? summary.irsBusinessCents : p === 'medical' ? summary.irsMedicalCents : p === 'charity' ? summary.irsCharityCents : 0;
                  return (
                    <button
                      key={p}
                      type="button"
                      className={`p-btn ${purposeFilter === p ? 'active' : ''}`}
                      onClick={() => setPurposeFilter((cur) => (cur === p ? null : p))}
                    >
                      <span>
                        {p === 'medical' ? 'Medical or moving' : p === 'business' ? 'Business' : p === 'charity' ? 'Charity' : 'Commute'}{' '}
                        <span className="tnum" style={{ color: 'var(--muted)' }}>({formatMiles(mi)} mi)</span>
                      </span>
                      <strong className="tnum">{formatCents(val)}</strong>
                    </button>
                  );
                })}
                <div className="note-box">
                  {summary.roundingDifferences.length > 0
                    ? `Per-trip rounding: ${summary.roundingDifferences[0].label} sums to ${formatCents(summary.roundingDifferences[0].perTripSumCents)} (vs ${formatCents(summary.roundingDifferences[0].postSumRoundedCents)} rounded after sum).`
                    : 'Per-trip rounding applies half-up to $0.01 before summing.'}
                </div>
                <a className="btn-forest" href="/irs-mileage-log-template/" style={{ width: '100%' }}>Open full log and import CSV</a>
              </div>
            </aside>
          </div>
        </section>
      </div>

      <div className="mobile-save-bar">
        <div>
          <div style={{ fontSize: 'var(--t-sm)', color: 'var(--muted)' }}>Selected estimate</div>
          <strong className="tnum" style={{ fontSize: '1.15rem', color: 'var(--forest)' }}>
            {activeMode === 'employer' ? formatCents(quickCalc.employer.totalCents) : activeMode === 'irs' ? formatCents(quickCalc.irs.cents) : formatCents(quickCalc.fuel.cents)}
          </strong>
        </div>
        <button type="button" className="btn-forest" disabled={!workspace || saveState === 'saving'} onClick={handleAddTrip}>Save and next trip</button>
      </div>

      {toast && (
        <div className="toast" role={toast.tone === 'error' ? 'alert' : 'status'}>
          {toast.tone === 'error' ? (
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#FCA5A5" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="10" />
              <line x1="12" y1="8" x2="12" y2="12" />
              <line x1="12" y1="16" x2="12.01" y2="16" />
            </svg>
          ) : (
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#F2CE8C" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <polyline points="20 6 9 17 4 12" />
            </svg>
          )}
          <span>{toast.text}</span>
        </div>
      )}
    </>
  );
}
