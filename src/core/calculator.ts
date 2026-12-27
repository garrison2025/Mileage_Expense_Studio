import {
  HALF_UP_SCALE,
  milesToHundredths,
  rateDollarsToTenThousandths,
  roundHalfUpDiv,
  type Cents,
  type Miles100,
  type RateCents100,
} from './money';
import {
  lookupIrsRate,
  type RateLookupResult,
  type RateTable,
  type TripPurpose,
} from './rates';

export type DistanceInputMode = 'oneway' | 'total' | 'odometer';

export interface TripCalculationInput {
  incurredDate: string;
  purpose: TripPurpose;
  inputMode: DistanceInputMode;
  miles?: number | string;
  roundTrip?: boolean;
  odometerStart?: number | string;
  odometerEnd?: number | string;
  companyRateDollarsPerMile?: number | string | null;
  parkingTollsCents?: Cents;
  allowParkingInEmployer?: boolean;
  mpg?: number | string | null;
  gasPriceDollarsPerGallon?: number | string | null;
  isEmployeeReimbursement?: boolean;
  /** When true, Employer Reimbursement calculates using the IRS rate (subject to the 2026 mid-year paidDate rule). */
  employerUsesIrsRate?: boolean;
  paidDate?: string | null;
  /** Optional frozen rate snapshot (preserves historical trip amounts when rate table changes, M09). */
  freezeUncovered?: boolean;
  frozenRateCents100?: RateCents100 | null;
  frozenRateLabel?: string | null;
  rateTable?: RateTable;
}

export interface FuelEstimateResult {
  status: 'ok' | 'unavailable';
  reason?: 'mpg_required' | 'gas_price_required' | 'invalid_distance';
  cents: Cents | null;
  cashTripWithParkingCents: Cents | null;
}

export interface IrsEstimateResult {
  status: 'ok' | 'uncovered' | 'invalid_distance';
  cents: Cents | null;
  rate: RateLookupResult | null;
}

export interface EmployerEstimateResult {
  status: 'ok' | 'unavailable' | 'invalid_distance';
  reason?: 'invalid_distance' | 'negative_rate' | 'missing_rate' | 'uncovered_irs_rate';
  mileageCents: Cents | null;
  parkingAllowedCents: Cents;
  totalCents: Cents | null;
  provisional?: boolean;
  rateLabel?: string | null;
}

export interface TripCalculationResult {
  effectiveMiles100: Miles100;
  roundTripApplied: boolean;
  errors: string[];
  /** Three strictly independent modes: never sum these together. */
  employer: EmployerEstimateResult;
  irs: IrsEstimateResult;
  fuel: FuelEstimateResult;
  /** Same-basis comparison excluding parking/tolls: employer mileage - fuel cost. */
  sameBasisDeltaExclParkingCents: Cents | null;
}

export function calculateTrip(input: TripCalculationInput): TripCalculationResult {
  const errors: string[] = [];
  let effectiveMiles100 = 0;
  let roundTripApplied = false;

  const validNumber = (v: unknown) => /^-?\d+(?:\.\d+)?$/.test(String(v)) && Math.abs(Number(v)) <= 1e9;
  if (input.inputMode === 'odometer') {
    // M03: Round-trip x2 is strictly disabled for odometer inputs
    const startRaw = input.odometerStart;
    const endRaw = input.odometerEnd;
    if (startRaw == null || endRaw == null || !validNumber(startRaw) || !validNumber(endRaw) || Number(startRaw) < 0 || Number(endRaw) < 0) {
      errors.push('Odometer start and end readings are required.');
    } else {
      const start100 = milesToHundredths(startRaw);
      const end100 = milesToHundredths(endRaw);
      if (end100 < start100) {
        errors.push(`Odometer rollback: end reading (${end100 / 100}) is less than start reading (${start100 / 100}).`);
      } else {
        effectiveMiles100 = end100 - start100;
      }
    }
  } else {
    const rawMiles = input.miles;
    if (rawMiles == null || !validNumber(rawMiles)) {
      errors.push('Distance is required.');
    } else {
      const m100 = milesToHundredths(rawMiles);
      if (m100 < 0) {
        errors.push('Distance cannot be negative.');
      } else if (input.inputMode === 'oneway' && input.roundTrip) {
        // M03: Only one-way mode permits roundTrip doubling
        effectiveMiles100 = m100 * 2;
        roundTripApplied = true;
      } else {
        effectiveMiles100 = m100;
      }
    }
  }

  const parkingCents = Math.max(0, Math.trunc(input.parkingTollsCents ?? 0));
  const allowParking = input.allowParkingInEmployer ?? true;
  const parkingAllowedCents = allowParking && input.purpose === 'business' ? parkingCents : 0;

  if (errors.length > 0) {
    return {
      effectiveMiles100: 0,
      roundTripApplied: false,
      errors,
      employer: { status: 'invalid_distance', reason: 'invalid_distance', mileageCents: null, parkingAllowedCents: 0, totalCents: null },
      irs: { status: 'invalid_distance', cents: null, rate: null },
      fuel: { status: 'unavailable', reason: 'invalid_distance', cents: null, cashTripWithParkingCents: null },
      sameBasisDeltaExclParkingCents: null,
    };
  }

  // 1. Employer Reimbursement (independent)
  let employer: EmployerEstimateResult;
  if (input.employerUsesIrsRate) {
    if (input.purpose !== 'business') {
      employer = { status: 'ok', mileageCents: 0, parkingAllowedCents: 0, totalCents: 0, provisional: false, rateLabel: null };
    } else {
      const empIrs = lookupIrsRate(input.incurredDate, 'business', {
        isEmployeeReimbursement: true,
        paidDate: input.paidDate,
        table: input.rateTable,
      });
      if (!empIrs) {
        employer = { status: 'unavailable', reason: 'uncovered_irs_rate', mileageCents: null, parkingAllowedCents, totalCents: null, provisional: false, rateLabel: null };
      } else {
        const mileageCents = roundHalfUpDiv(BigInt(effectiveMiles100) * BigInt(empIrs.rateCents100), BigInt(HALF_UP_SCALE));
        employer = {
          status: 'ok',
          mileageCents,
          parkingAllowedCents,
          totalCents: mileageCents + parkingAllowedCents,
          provisional: empIrs.provisional,
          rateLabel: empIrs.label,
        };
      }
    }
  } else if (input.companyRateDollarsPerMile === null || input.companyRateDollarsPerMile === undefined || !validNumber(input.companyRateDollarsPerMile)) {
    employer = { status: 'unavailable', reason: 'missing_rate', mileageCents: null, parkingAllowedCents, totalCents: null };
  } else {
    const rateD10000 = rateDollarsToTenThousandths(input.companyRateDollarsPerMile);
    if (rateD10000 < 0) {
      employer = { status: 'unavailable', reason: 'negative_rate', mileageCents: null, parkingAllowedCents, totalCents: null };
    } else {
      const mileageCents =
        input.purpose === 'business'
          ? roundHalfUpDiv(BigInt(effectiveMiles100) * BigInt(rateD10000), BigInt(HALF_UP_SCALE))
          : 0;
      employer = {
        status: 'ok',
        mileageCents,
        parkingAllowedCents,
        totalCents: mileageCents + parkingAllowedCents,
      };
    }
  }

  // 2. IRS Mileage Estimate (independent; honors frozen snapshot for historical trips M09)
  let irs: IrsEstimateResult;
  if (input.frozenRateCents100 !== undefined && input.frozenRateCents100 !== null) {
    const cents = roundHalfUpDiv(BigInt(effectiveMiles100) * BigInt(input.frozenRateCents100), BigInt(HALF_UP_SCALE));
    const snapLabel = input.frozenRateLabel ?? 'Snapshot';
    irs = {
      status: 'ok',
      cents,
      rate: {
        bandId: `frozen:${input.frozenRateCents100}:${snapLabel}`,
        label: snapLabel,
        rateCentsPerMile: input.frozenRateCents100 / 100,
        rateCents100: input.frozenRateCents100,
        tableVersion: 'snapshot',
        provisional: false,
      },
    };
  } else {
    const lookedUp = input.freezeUncovered ? null : lookupIrsRate(input.incurredDate, input.purpose, {
      isEmployeeReimbursement: input.isEmployeeReimbursement,
      paidDate: input.paidDate,
      table: input.rateTable,
    });
    if (!lookedUp) {
      irs = { status: 'uncovered', cents: null, rate: null };
    } else {
      const cents = roundHalfUpDiv(BigInt(effectiveMiles100) * BigInt(lookedUp.rateCents100), BigInt(HALF_UP_SCALE));
      irs = { status: 'ok', cents, rate: lookedUp };
    }
  }

  // 3. Fuel Cost Estimate (independent; M06: MPG <= 0 returns unavailable, never fake $0)
  let fuel: FuelEstimateResult;
  const mpgNum = input.mpg === null || input.mpg === undefined || input.mpg === '' ? 0 : Number(input.mpg);
  const gasNum =
    input.gasPriceDollarsPerGallon === null || input.gasPriceDollarsPerGallon === undefined || input.gasPriceDollarsPerGallon === ''
      ? null
      : Number(input.gasPriceDollarsPerGallon);

  if (!Number.isSafeInteger(Math.round(mpgNum * 1000)) || mpgNum < 0.001) {
    fuel = { status: 'unavailable', reason: 'mpg_required', cents: null, cashTripWithParkingCents: null };
  } else if (gasNum === null || !Number.isSafeInteger(Math.round(gasNum * 1000)) || gasNum < 0) {
    fuel = { status: 'unavailable', reason: 'gas_price_required', cents: null, cashTripWithParkingCents: null };
  } else {
    // Exact scaled computation: (effectiveMiles100 / 100) / mpg * (gasPrice * 100) cents
    // Avoid float drift: scale mpg by 1000 and gasPrice by 1000 (supports 3 decimal gas prices)
    const mpg1000 = Math.round(mpgNum * 1000);
    const gas1000 = Math.round(gasNum * 1000);
    // miles * gas_cents = (effectiveMiles100 / 100) * (gas1000 / 10) = (effectiveMiles100 * gas1000) / 1000
    // divided by (mpg1000 / 1000) => (effectiveMiles100 * gas1000) / mpg1000 cents
    const fuelCents = roundHalfUpDiv(BigInt(effectiveMiles100) * BigInt(gas1000), BigInt(mpg1000));
    fuel = {
      status: 'ok',
      cents: fuelCents,
      cashTripWithParkingCents: fuelCents + parkingCents,
    };
  }

  const sameBasisDeltaExclParkingCents =
    employer.status === 'ok' && employer.mileageCents !== null && fuel.status === 'ok' && fuel.cents !== null
      ? employer.mileageCents - fuel.cents
      : null;

  return {
    effectiveMiles100,
    roundTripApplied,
    errors,
    employer,
    irs,
    fuel,
    sameBasisDeltaExclParkingCents,
  };
}

export interface TripBatchSummary {
  totalMiles100: Miles100;
  businessMiles100: Miles100;
  medicalMiles100: Miles100;
  charityMiles100: Miles100;
  commuteMiles100: Miles100;
  personalMiles100: Miles100;
  employerTotalCents: Cents;
  employerParkingCents: Cents;
  irsTotalCents: Cents;
  irsBusinessCents: Cents;
  irsMedicalCents: Cents;
  irsCharityCents: Cents;
  fuelTotalCents: Cents | null;
  businessFuelCents: Cents | null;
  sameBasisBusinessDeltaCents: Cents | null;
  /** Discloses rounding difference between per-trip rounded sum and post-sum rounding (M04). */
  roundingDifferences: Array<{
    bandId: string;
    label: string;
    perTripSumCents: Cents;
    postSumRoundedCents: Cents;
    diffCents: Cents;
  }>;
  errorCount: number;
}

export function summarizeTripCalculations(
  items: Array<{ purpose: TripPurpose; result: TripCalculationResult }>
): TripBatchSummary {
  let totalMiles100 = 0;
  let businessMiles100 = 0;
  let medicalMiles100 = 0;
  let charityMiles100 = 0;
  let commuteMiles100 = 0;
  let personalMiles100 = 0;

  let employerTotalCents = 0;
  let employerParkingCents = 0;
  let employerMileageOnlyCents = 0;
  let irsTotalCents = 0;
  let irsBusinessCents = 0;
  let irsMedicalCents = 0;
  let irsCharityCents = 0;

  let fuelSum = 0;
  let bizFuelSum = 0;
  let fuelUnavailable = false;
  let errorCount = 0;

  const bandAgg = new Map<string, { label: string; rateCents100: RateCents100; miles100: Miles100; perTripSumCents: Cents }>();

  for (const { purpose, result } of items) {
    if (result.errors.length > 0) {
      errorCount++;
      continue;
    }
    totalMiles100 += result.effectiveMiles100;
    if (purpose === 'business') businessMiles100 += result.effectiveMiles100;
    else if (purpose === 'medical') medicalMiles100 += result.effectiveMiles100;
    else if (purpose === 'charity') charityMiles100 += result.effectiveMiles100;
    else if (purpose === 'commute') commuteMiles100 += result.effectiveMiles100;
    else personalMiles100 += result.effectiveMiles100;

    if (result.employer.status === 'ok' && result.employer.totalCents !== null) {
      employerTotalCents += result.employer.totalCents;
      employerParkingCents += result.employer.parkingAllowedCents;
      employerMileageOnlyCents += result.employer.mileageCents ?? 0;
    }

    if (result.irs.status === 'ok' && result.irs.cents !== null && result.irs.rate) {
      irsTotalCents += result.irs.cents;
      if (purpose === 'business') irsBusinessCents += result.irs.cents;
      else if (purpose === 'medical') irsMedicalCents += result.irs.cents;
      else if (purpose === 'charity') irsCharityCents += result.irs.cents;

      if (result.irs.rate.rateCents100 > 0) {
        const key = `${result.irs.rate.bandId}:${result.irs.rate.rateCents100}:${purpose}`;
        const prev = bandAgg.get(key) ?? {
          label: `${result.irs.rate.label} ${purpose}`,
          rateCents100: result.irs.rate.rateCents100,
          miles100: 0,
          perTripSumCents: 0,
        };
        prev.miles100 += result.effectiveMiles100;
        prev.perTripSumCents += result.irs.cents;
        bandAgg.set(key, prev);
      }
    }

    if (result.fuel.status === 'unavailable' || result.fuel.cents === null) {
      fuelUnavailable = true;
    } else {
      fuelSum += result.fuel.cents;
      if (purpose === 'business') bizFuelSum += result.fuel.cents;
    }
  }

  const roundingDifferences: TripBatchSummary['roundingDifferences'] = [];
  for (const [bandId, agg] of bandAgg.entries()) {
    const postSumRoundedCents = roundHalfUpDiv(BigInt(agg.miles100) * BigInt(agg.rateCents100), BigInt(HALF_UP_SCALE));
    if (postSumRoundedCents !== agg.perTripSumCents) {
      roundingDifferences.push({
        bandId,
        label: agg.label,
        perTripSumCents: agg.perTripSumCents,
        postSumRoundedCents,
        diffCents: agg.perTripSumCents - postSumRoundedCents,
      });
    }
  }

  return {
    totalMiles100,
    businessMiles100,
    medicalMiles100,
    charityMiles100,
    commuteMiles100,
    personalMiles100,
    employerTotalCents,
    employerParkingCents,
    irsTotalCents,
    irsBusinessCents,
    irsMedicalCents,
    irsCharityCents,
    fuelTotalCents: fuelUnavailable ? null : fuelSum,
    businessFuelCents: fuelUnavailable ? null : bizFuelSum,
    sameBasisBusinessDeltaCents: fuelUnavailable ? null : employerMileageOnlyCents - bizFuelSum,
    roundingDifferences,
    errorCount,
  };
}
