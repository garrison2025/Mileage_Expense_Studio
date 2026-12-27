import { calculateTrip } from './calculator';
import type { TripRecord } from './ledger';
import { lookupIrsRate } from './rates';

type Defaults = { companyRate?: number; mpg?: number; gasPrice?: number };

// Bind settings to the row once. Older logs only have workspace-level defaults.
export function priceTrip(t: TripRecord, defaults: Defaults = {}): TripRecord {
  if (t.pricing) return t;
  const rate = lookupIrsRate(t.incurredDate, t.purpose);
  return {
    ...t,
    frozenRateCents100: t.frozenRateCents100 ?? rate?.rateCents100 ?? null,
    frozenRateLabel: t.frozenRateLabel ?? rate?.label ?? null,
    pricing: {
      companyRate: defaults.companyRate ?? 0.5,
      mpg: defaults.mpg ?? 25,
      gasPrice: defaults.gasPrice ?? 3.5,
      employerUsesIrsRate: false,
      paidDate: null,
    },
  };
}

export function employerRate(t: TripRecord, fallback = 0.5) {
  if (t.pricing?.employerUsesIrsRate) {
    return t.frozenRateCents100 == null ? null : t.frozenRateCents100 / 10000;
  }
  return t.pricing ? t.pricing.companyRate : fallback;
}

export function evaluateTrip(t: TripRecord, defaults: Defaults = {}) {
  const p = t.pricing;
  return calculateTrip({
    incurredDate: t.incurredDate,
    purpose: t.purpose,
    inputMode: t.inputMode,
    miles: t.miles100 / 100,
    roundTrip: t.roundTrip,
    odometerStart: t.odometerStart100 == null ? undefined : t.odometerStart100 / 100,
    odometerEnd: t.odometerEnd100 == null ? undefined : t.odometerEnd100 / 100,
    parkingTollsCents: t.parkingTollsCents,
    companyRateDollarsPerMile: employerRate(t, defaults.companyRate),
    mpg: p ? p.mpg : defaults.mpg ?? 25,
    gasPriceDollarsPerGallon: p ? p.gasPrice : defaults.gasPrice ?? 3.5,
    frozenRateCents100: t.frozenRateCents100,
    frozenRateLabel: t.frozenRateLabel,
    freezeUncovered: !!p && t.frozenRateCents100 == null,
  });
}
