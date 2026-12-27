import { getRemainingSourceQuota, type ClaimRecord, type ReimbursementEvent } from './claims';
import type { IncomeExpenseCsvRow } from './exporters/csv';
import type { ExpenseTransferRecord, TripRecord } from './ledger';
import type { Cents } from './money';
import type { PettyCashEntry } from './petty-cash';

export const PRODUCT_ID = 'mileage-expense-studio';
export const SCHEMA_VERSION = 1;

export const STORE_NAMES = [
  'profiles',
  'vehicles',
  'routes',
  'trips',
  'expenses',
  'claims',
  'claim_items',
  'reimbursements',
  'snapshots',
] as const;

export interface BackupVehicle {
  vehicleId: string;
  alias: string;
  defaultMpg: number;
  companyRate: number;
  lastOdometer100?: number;
}

export interface BackupRoute {
  routeId: string;
  name: string;
  origin: string;
  destination: string;
  oneWayMiles100: number;
  client?: string;
  purpose: TripRecord['purpose'];
}

export interface BackupSettings {
  autoSave: boolean;
  companyRate: number;
  mpg: number;
  gasPrice: number;
}

export interface WorkspaceBackup {
  productId: string;
  schemaVersion: number;
  exportedAt: string;
  trips: TripRecord[];
  expenses: ExpenseTransferRecord[];
  claims: ClaimRecord[];
  reimbursements: ReimbursementEvent[];
  vehicles?: BackupVehicle[];
  routes?: BackupRoute[];
  bookEntries?: IncomeExpenseCsvRow[];
  pettyCashFundCents?: Cents;
  pettyCashEntries?: PettyCashEntry[];
  settings?: BackupSettings;
  /** Optional explicit references from claims to expenses for integrity verification (M21). */
  claimExpenseRefs?: Array<{ claimId: string; expenseId: string }>;
}

export interface BackupValidationResult {
  valid: boolean;
  errors: string[];
  brokenRefs: string[];
}

export function validateBackup(data: unknown): BackupValidationResult {
  const errors: string[] = [];
  const brokenRefs: string[] = [];

  if (!data || typeof data !== 'object') {
    return { valid: false, errors: ['Backup payload is not an object.'], brokenRefs };
  }
  const b = data as Partial<WorkspaceBackup>;
  if (b.productId !== PRODUCT_ID) {
    errors.push(`Invalid productId: expected ${PRODUCT_ID}.`);
  }
  if (b.schemaVersion !== SCHEMA_VERSION) {
    errors.push(`Unsupported schemaVersion: ${String(b.schemaVersion)}.`);
  }
  if (!Array.isArray(b.trips) || !Array.isArray(b.expenses) || !Array.isArray(b.claims) || !Array.isArray(b.reimbursements)) {
    errors.push('Missing required arrays (trips, expenses, claims, reimbursements).');
    return { valid: false, errors, brokenRefs };
  }

  for (const [rows, key] of [
    [b.trips, 'tripId'], [b.claims, 'claimId'], [b.expenses, 'expenseId'],
    [b.reimbursements, 'eventId'], [b.vehicles, 'vehicleId'], [b.routes, 'routeId'],
    [b.pettyCashEntries, 'entryId'], [b.bookEntries, ''], [b.claimExpenseRefs, ''],
  ] as const) {
    if (rows === undefined) continue;
    const seen = new Set<string>();
    if (!Array.isArray(rows) || rows.some(row => {
      if (!row || typeof row !== 'object') return true;
      if (!key) return false;
      const id = (row as unknown as Record<string, unknown>)[key];
      if (typeof id !== 'string' || !id.trim() || seen.has(id)) return true;
      seen.add(id);
      return false;
    })) return { valid: false, errors: ['Invalid or duplicate backup record: ' + key], brokenRefs };
  }
  if (b.bookEntries?.some(e => typeof e.description !== 'string' || typeof e.category !== 'string'
    || !['income', 'expense'].includes(e.type) || !Number.isSafeInteger(e.amountCents) || typeof e.date !== 'string')
    || b.pettyCashEntries?.some(e => typeof e.voucherNo !== 'string' || !Number.isSafeInteger(e.amountCents))
    || b.claims.some(c => !Number.isSafeInteger(c.claimedCents) || (c.approvedCents !== null && !Number.isSafeInteger(c.approvedCents)))
    || b.expenses.some(e => !Number.isSafeInteger(e.actualCents))
    || b.vehicles?.some(v => typeof v.alias !== 'string' || !Number.isFinite(v.defaultMpg) || !Number.isFinite(v.companyRate))
    || b.routes?.some(r => typeof r.name !== 'string' || !Number.isSafeInteger(r.oneWayMiles100))) {
    errors.push('Malformed financial or vehicle record.');
  }
  const tripIds = new Set(b.trips.map(t => t.tripId));
  const expenseIds = new Set(b.expenses.map((e) => e.expenseId));
  const claimIds = new Set(b.claims.map((c) => c.claimId));

  const linked = new Set(b.trips.map(t => t.linkedClaimId));
  for (const t of b.trips) {
    if (t.linkedClaimId && !claimIds.has(t.linkedClaimId)) brokenRefs.push('Missing claim ' + t.linkedClaimId);
    if (![t.miles100, t.parkingTollsCents, t.revision].every(Number.isSafeInteger)
      || typeof t.incurredDate !== 'string' || typeof t.route !== 'string' || typeof t.vehicleId !== 'string'
      || !['business','medical','charity','commute','personal'].includes(t.purpose)
      || !['total','oneway','odometer'].includes(t.inputMode)
      || [t.odometerStart100,t.odometerEnd100,t.frozenRateCents100].some(v => v != null && !Number.isSafeInteger(v))
      || (t.pricing != null && (typeof t.pricing.employerUsesIrsRate !== 'boolean' ||
        [t.pricing.companyRate,t.pricing.mpg,t.pricing.gasPrice].some(v => v !== null && !Number.isFinite(v))))) {
      errors.push('Invalid trip ' + t.tripId);
    }
  }
  for (const c of b.claims) {
    if (c.sourceId === 'workspace-trips') {
      if (['submitted','approved'].includes(c.status) && !linked.has(c.claimId)) brokenRefs.push('Missing trips for claim ' + c.claimId);
    } else if (!tripIds.has(c.sourceId) && !expenseIds.has(c.sourceId)) {
      brokenRefs.push('Missing source ' + c.sourceId + ' for claim ' + c.claimId);
    }
  }
  if (b.settings && (typeof b.settings.autoSave !== 'boolean' ||
      ![b.settings.companyRate,b.settings.mpg,b.settings.gasPrice].every(Number.isFinite))) errors.push('Invalid settings');
  const eventKeys = new Set<string>();
  for (const ev of b.reimbursements) {
    if (!ev.idempotencyKey || eventKeys.has(ev.idempotencyKey) || !Number.isSafeInteger(ev.amountCents) || ev.amountCents <= 0)
      errors.push('Invalid or duplicate payment ' + ev.eventId);
    eventKeys.add(ev.idempotencyKey);
  }
  // M21: Detect broken claim -> expense references
  for (const ref of b.claimExpenseRefs ?? []) {
    if (!expenseIds.has(ref.expenseId)) {
      brokenRefs.unshift(`Claim ${ref.claimId} references missing expense ${ref.expenseId}`);
    }
    if (!claimIds.has(ref.claimId)) {
      brokenRefs.push(`Reference points to missing claim ${ref.claimId}`);
    }
  }

  const payments = new Map(b.reimbursements.filter(e => e.type === 'payment').map(e => [e.eventId, e]));
  const refunded = new Map<string, number>();
  for (const ev of b.reimbursements) {
    if (ev.type === 'refund') {
      const payment = payments.get(ev.reversesEventId ?? '');
      if (!payment || payment.claimId !== ev.claimId) brokenRefs.push('Invalid original payment for ' + ev.eventId);
      else {
        const amount = (refunded.get(payment.eventId) ?? 0) + ev.amountCents;
        if (amount > payment.amountCents) errors.push('Excess refund for ' + payment.eventId);
        refunded.set(payment.eventId, amount);
      }
    } else if (ev.type !== 'payment') errors.push('Invalid event type');
    if (!claimIds.has(ev.claimId)) {
      brokenRefs.push(`Reimbursement event ${ev.eventId} references missing claim ${ev.claimId}`);
    }
  }

  if (brokenRefs.length > 0) {
    errors.push(`Backup failed referential integrity check (${brokenRefs.length} broken reference(s)).`);
  }

  return { valid: errors.length === 0, errors, brokenRefs };
}

/**
 * Memory-only Private Mode store (M20).
 * Never touches IndexedDB, localStorage, sessionStorage, URL params, or network.
 */
export class PrivateMemoryStore {
  private trips: TripRecord[] = [];
  private expenses: ExpenseTransferRecord[] = [];
  private claims: ClaimRecord[] = [];
  private reimbursements: ReimbursementEvent[] = [];

  public getSnapshot() {
    return {
      trips: [...this.trips],
      expenses: [...this.expenses],
      claims: [...this.claims],
      reimbursements: [...this.reimbursements],
    };
  }

  public addTrip(trip: TripRecord): void {
    this.trips.push({ ...trip });
  }

  public setTrips(trips: TripRecord[]): void {
    this.trips = trips.map((t) => ({ ...t }));
  }

  public wipe(): void {
    this.trips = [];
    this.expenses = [];
    this.claims = [];
    this.reimbursements = [];
  }
}

const DB_NAME = 'mileage_expense_studio_v1';

/**
 * Open IndexedDB with all V4 §3A object stores.
 */
export function openWorkspaceDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, SCHEMA_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('profiles')) db.createObjectStore('profiles', { keyPath: 'profileId' });
      if (!db.objectStoreNames.contains('vehicles')) db.createObjectStore('vehicles', { keyPath: 'vehicleId' });
      if (!db.objectStoreNames.contains('routes')) db.createObjectStore('routes', { keyPath: 'routeId' });
      if (!db.objectStoreNames.contains('trips')) db.createObjectStore('trips', { keyPath: 'tripId' });
      if (!db.objectStoreNames.contains('expenses')) db.createObjectStore('expenses', { keyPath: 'expenseId' });
      if (!db.objectStoreNames.contains('claims')) db.createObjectStore('claims', { keyPath: 'claimId' });
      if (!db.objectStoreNames.contains('claim_items')) db.createObjectStore('claim_items', { keyPath: 'itemId' });
      if (!db.objectStoreNames.contains('reimbursements')) db.createObjectStore('reimbursements', { keyPath: 'eventId' });
      if (!db.objectStoreNames.contains('snapshots')) db.createObjectStore('snapshots', { keyPath: 'snapshotId' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function getAllFromStore<T>(store: IDBObjectStore): Promise<T[]> {
  return new Promise((resolve, reject) => {
    const req = store.getAll();
    req.onsuccess = () => resolve(req.result as T[]);
    req.onerror = () => reject(req.error);
  });
}

/**
 * Transactional claim submission enforcing quota atomically across concurrent tabs/calls (M16).
 */
export async function submitClaimTransactional(
  db: IDBDatabase,
  sourceTotalQuotaCents: Cents,
  newClaim: ClaimRecord
): Promise<{ ok: boolean; remainingQuotaCents: Cents; error?: string }> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['claims'], 'readwrite');
    const store = tx.objectStore('claims');
    let result: { ok: boolean; remainingQuotaCents: Cents; error?: string } = {
      ok: false,
      remainingQuotaCents: 0,
    };

    const getAllReq = store.getAll();
    getAllReq.onsuccess = () => {
      const existing = getAllReq.result as ClaimRecord[];
      const remaining = getRemainingSourceQuota(newClaim.sourceId, sourceTotalQuotaCents, existing);
      if (newClaim.claimedCents > remaining) {
        result = {
          ok: false,
          remainingQuotaCents: remaining,
          error: `Requested ${newClaim.claimedCents} cents exceeds remaining quota (${remaining} cents).`,
        };
        return;
      }
      store.put({ ...newClaim, status: 'submitted' });
      result = { ok: true, remainingQuotaCents: remaining - newClaim.claimedCents };
    };
    getAllReq.onerror = () => reject(getAllReq.error);
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(tx.error);
  });
}

/**
 * Atomic backup restore (M21): if validation fails, existing database rows remain completely untouched.
 */
export async function restoreBackupTransactional(
  db: IDBDatabase,
  backup: unknown
): Promise<{ ok: boolean; validation: BackupValidationResult }> {
  const validation = validateBackup(backup);
  if (!validation.valid) {
    return { ok: false, validation };
  }
  const data = backup as WorkspaceBackup;
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(['trips', 'expenses', 'claims', 'reimbursements'], 'readwrite');
    for (const t of data.trips) tx.objectStore('trips').put(t);
    for (const e of data.expenses) tx.objectStore('expenses').put(e);
    for (const c of data.claims) tx.objectStore('claims').put(c);
    for (const r of data.reimbursements) tx.objectStore('reimbursements').put(r);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  return { ok: true, validation };
}

export async function exportWorkspaceBackup(db: IDBDatabase): Promise<WorkspaceBackup> {
  const tx = db.transaction(['trips', 'expenses', 'claims', 'reimbursements'], 'readonly');
  const [trips, expenses, claims, reimbursements] = await Promise.all([
    getAllFromStore<TripRecord>(tx.objectStore('trips')),
    getAllFromStore<ExpenseTransferRecord>(tx.objectStore('expenses')),
    getAllFromStore<ClaimRecord>(tx.objectStore('claims')),
    getAllFromStore<ReimbursementEvent>(tx.objectStore('reimbursements')),
  ]);
  return {
    productId: PRODUCT_ID,
    schemaVersion: SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    trips,
    expenses,
    claims,
    reimbursements,
  };
}
