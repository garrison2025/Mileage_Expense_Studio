import { priceTrip } from './trip-pricing';
import type { TripRecord, ExpenseTransferRecord } from './ledger';
import type { ClaimRecord, ReimbursementEvent } from './claims';
import type { IncomeExpenseCsvRow } from './exporters/csv';
import type { PettyCashEntry } from './petty-cash';
import { openWorkspaceDb, PRODUCT_ID, SCHEMA_VERSION, type WorkspaceBackup } from './storage';

export interface VehicleProfile {
  vehicleId: string;
  alias: string;
  defaultMpg: number;
  companyRate: number;
  lastOdometer100?: number;
}

export interface SavedRoute {
  routeId: string;
  name: string;
  origin: string;
  destination: string;
  oneWayMiles100: number;
  client?: string;
  purpose: TripRecord['purpose'];
}

export interface WorkspaceState {
  // Shared only by successive edits from the same loaded view, never exported.
  cursor?: { version: string };
  claimExpenseRefs?: WorkspaceBackup['claimExpenseRefs'];
  trips: TripRecord[];
  expenses: ExpenseTransferRecord[];
  claims: ClaimRecord[];
  reimbursements: ReimbursementEvent[];
  vehicles: VehicleProfile[];
  routes: SavedRoute[];
  autoSave: boolean;
  companyRate: number;
  mpg: number;
  gasPrice: number;
  bookEntries?: IncomeExpenseCsvRow[];
  pettyCashFundCents?: number;
  pettyCashEntries?: PettyCashEntry[];
}

export const DEFAULT_VEHICLES: VehicleProfile[] = [
  { vehicleId: 'Camry Hybrid', alias: 'Camry Hybrid', defaultMpg: 42, companyRate: 0.5 },
  { vehicleId: 'Outback Work', alias: 'Outback Work', defaultMpg: 25, companyRate: 0.5 },
];

export const DEFAULT_ROUTES: SavedRoute[] = [
  { routeId: 'rt-1', name: 'Office to Regional Client A', origin: 'Downtown Office', destination: 'Regional Client A', oneWayMiles100: 1250, client: 'Client A', purpose: 'business' },
  { routeId: 'rt-2', name: 'Airport Terminal Loop', origin: 'Office', destination: 'Regional Airport', oneWayMiles100: 2150, client: 'General', purpose: 'business' },
];

export const SAMPLE_DATASETS: Record<'sales' | 'gig' | 'roundtrip', TripRecord[]> = {
  sales: [
    { tripId: 'smp-s1', vehicleId: 'Camry Hybrid', incurredDate: '2026-06-30', route: 'Downtown office to Regional Client A', client: 'Client A', project: 'Q2 Audit', purpose: 'business', inputMode: 'total', miles100: 10000, parkingTollsCents: 600, revision: 1 },
    { tripId: 'smp-s2', vehicleId: 'Camry Hybrid', incurredDate: '2026-07-01', route: 'Regional Client A to Warehouse B', client: 'Client B', project: 'Q3 Rollout', purpose: 'business', inputMode: 'total', miles100: 10000, parkingTollsCents: 0, revision: 1 },
    { tripId: 'smp-s3', vehicleId: 'Outback Work', incurredDate: '2026-07-02', route: 'Medical clinic follow-up', purpose: 'medical', inputMode: 'total', miles100: 10000, parkingTollsCents: 450, revision: 1 },
    { tripId: 'smp-s4', vehicleId: 'Outback Work', incurredDate: '2026-07-03', route: 'Food bank supply delivery', purpose: 'charity', inputMode: 'total', miles100: 10000, parkingTollsCents: 0, revision: 1 },
    { tripId: 'smp-s5', vehicleId: 'Camry Hybrid', incurredDate: '2026-07-05', route: 'Odometer rollback example (120 to 110)', client: 'Client A', project: 'Q3 Rollout', purpose: 'business', inputMode: 'odometer', miles100: 0, odometerStart100: 12000, odometerEnd100: 11000, parkingTollsCents: 0, revision: 1 },
  ],
  gig: [
    { tripId: 'smp-g1', vehicleId: 'Camry Hybrid', incurredDate: '2026-06-12', route: 'Short delivery 1 (per-trip rounding)', purpose: 'business', inputMode: 'total', miles100: 100, parkingTollsCents: 0, revision: 1 },
    { tripId: 'smp-g2', vehicleId: 'Camry Hybrid', incurredDate: '2026-06-12', route: 'Short delivery 2 (per-trip rounding)', purpose: 'business', inputMode: 'total', miles100: 100, parkingTollsCents: 0, revision: 1 },
    { tripId: 'smp-g3', vehicleId: 'Camry Hybrid', incurredDate: '2026-07-08', route: 'Evening airport shift', purpose: 'business', inputMode: 'total', miles100: 8450, parkingTollsCents: 500, revision: 1 },
    { tripId: 'smp-g4', vehicleId: 'Camry Hybrid', incurredDate: '2026-07-09', route: 'Home to staging lot (commute)', purpose: 'commute', inputMode: 'total', miles100: 1200, parkingTollsCents: 0, revision: 1 },
  ],
  roundtrip: [
    { tripId: 'smp-r1', vehicleId: 'Outback Work', incurredDate: '2026-07-10', route: 'Client site round trip (12.5 x 2)', purpose: 'business', inputMode: 'oneway', miles100: 1250, roundTrip: true, parkingTollsCents: 600, revision: 1 },
    { tripId: 'smp-r2', vehicleId: 'Outback Work', incurredDate: '2026-07-11', route: 'Odometer log (100 to 125)', purpose: 'business', inputMode: 'odometer', miles100: 2500, odometerStart100: 10000, odometerEnd100: 12500, parkingTollsCents: 0, revision: 1 },
  ],
};

function readAll<T>(store: IDBObjectStore): Promise<T[]> {
  return new Promise((resolve, reject) => {
    const req = store.getAll();
    req.onsuccess = () => resolve(req.result as T[]);
    req.onerror = () => reject(req.error);
  });
}

export async function loadBrowserWorkspace(): Promise<WorkspaceState> {
  if (typeof indexedDB === 'undefined') {
    return {
      trips: [],
      expenses: [],
      claims: [],
      reimbursements: [],
      vehicles: DEFAULT_VEHICLES,
      routes: DEFAULT_ROUTES,
      autoSave: true,
      companyRate: 0.5,
      mpg: 25,
      gasPrice: 3.5,
    };
  }
  const db = await openWorkspaceDb();
  const tx = db.transaction(['trips', 'expenses', 'claims', 'reimbursements', 'vehicles', 'routes', 'profiles'], 'readonly');
  try { return await readWorkspace(tx); } finally { db.close(); }
}

async function readWorkspace(tx: IDBTransaction): Promise<WorkspaceState> {
  const [trips, expenses, claims, reimbursements, vehicles, routes, profiles] = await Promise.all([
    readAll<TripRecord>(tx.objectStore('trips')),
    readAll<ExpenseTransferRecord>(tx.objectStore('expenses')),
    readAll<ClaimRecord>(tx.objectStore('claims')),
    readAll<ReimbursementEvent>(tx.objectStore('reimbursements')),
    readAll<VehicleProfile>(tx.objectStore('vehicles')),
    readAll<SavedRoute>(tx.objectStore('routes')),
    readAll<{ profileId: string; version?: string; claimExpenseRefs?: WorkspaceBackup['claimExpenseRefs']; autoSave?: boolean; companyRate?: number; mpg?: number; gasPrice?: number; bookEntries?: IncomeExpenseCsvRow[]; pettyCashFundCents?: number; pettyCashEntries?: PettyCashEntry[] }>(tx.objectStore('profiles')),
  ]);
  const settings = profiles.find((p) => p.profileId === 'default');
  return {
    cursor: { version: settings?.version ?? '' },
    claimExpenseRefs: settings?.claimExpenseRefs,
    trips: trips.map(t => priceTrip(t, settings)),
    expenses,
    claims,
    reimbursements,
    vehicles: vehicles.length ? vehicles : DEFAULT_VEHICLES,
    routes: routes.length ? routes : DEFAULT_ROUTES,
    autoSave: settings?.autoSave ?? true,
    companyRate: settings?.companyRate ?? 0.5,
    mpg: settings?.mpg ?? 25,
    gasPrice: settings?.gasPrice ?? 3.5,
    bookEntries: settings?.bookEntries,
    pettyCashFundCents: settings?.pettyCashFundCents,
    pettyCashEntries: settings?.pettyCashEntries,
  };
}

export const TAB_INSTANCE_ID = `tab-${Math.random().toString(36).slice(2, 10)}`;
const WORKSPACE_SYNC_CHANNEL = 'mileage_expense_studio_sync';

export function broadcastWorkspaceUpdate(revisionTimestamp: string): void {
  if (typeof window === 'undefined') return;
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel(WORKSPACE_SYNC_CHANNEL);
      ch.postMessage({ sender: TAB_INSTANCE_ID, updatedAt: revisionTimestamp });
      ch.close();
    }
  } catch {
    // ignore channel errors in restricted browsing contexts
  }
}

export function subscribeWorkspaceUpdates(onOtherTabUpdate: (updatedAt: string) => void): () => void {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return () => {};
  try {
    const ch = new BroadcastChannel(WORKSPACE_SYNC_CHANNEL);
    ch.onmessage = (ev: MessageEvent<{ sender?: string; updatedAt?: string }>) => {
      if (ev.data?.sender && ev.data.sender !== TAB_INSTANCE_ID && ev.data.updatedAt) {
        onOtherTabUpdate(ev.data.updatedAt);
      }
    };
    return () => ch.close();
  } catch {
    return () => {};
  }
}

export async function saveBrowserWorkspace(state: WorkspaceState): Promise<void> {
  const saved = await updateBrowserWorkspace(() => state, state);
  Object.assign(state, saved);
}

// IndexedDB serializes overlapping readwrite transactions across tabs.
// Read, compare the editor version, and commit all affected stores atomically.
export async function updateBrowserWorkspace(
  updater: (current: WorkspaceState) => WorkspaceState,
  editor?: WorkspaceState
): Promise<WorkspaceState> {
  const db = await openWorkspaceDb();
  const updatedAt = new Date().toISOString();
  const version = crypto.randomUUID();
  const tx = db.transaction(['trips','expenses','claims','reimbursements','vehicles','routes','profiles','snapshots'], 'readwrite');
  const done = new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new Error('Save aborted'));
  });
  try {
    const current = await readWorkspace(tx);
    if (editor && (editor.cursor?.version ?? '') !== current.cursor?.version) {
      throw new Error('Workspace changed. Reload the latest data before editing.');
    }
    const cursor = editor?.cursor ?? current.cursor!;
    const next = updater(current);
    const state = { ...next, cursor, trips: next.trips.map(t => priceTrip(t, next)) };
    const ids = new Set(state.trips.map(t => t.tripId));
    if (ids.size !== state.trips.length) throw new Error('Duplicate trip ID');
    if (current.trips.some(t => !ids.has(t.tripId))) {
      tx.objectStore('snapshots').put({ snapshotId: 'before-removal', backup: buildBackupJson(current) });
    }
    const clearAndPut = <T>(name: string, items: T[]) => {
      const st = tx.objectStore(name);
      st.clear();
      for (const item of items) st.put(item);
    };
    clearAndPut('trips', state.trips);
    clearAndPut('expenses', state.expenses);
    clearAndPut('claims', state.claims);
    clearAndPut('reimbursements', state.reimbursements);
    clearAndPut('vehicles', state.vehicles);
    clearAndPut('routes', state.routes);
    tx.objectStore('profiles').put({
      profileId: 'default',
      version,
      claimExpenseRefs: state.claimExpenseRefs,
      autoSave: state.autoSave,
      companyRate: state.companyRate,
      mpg: state.mpg,
      gasPrice: state.gasPrice,
      bookEntries: state.bookEntries,
      pettyCashFundCents: state.pettyCashFundCents,
      pettyCashEntries: state.pettyCashEntries,
      updatedAt,
    });
    await done;
    cursor.version = version;
    broadcastWorkspaceUpdate(updatedAt);
    return state;
  } catch (err) {
    try { tx.abort(); } catch { /* already aborted */ }
    await done.catch(() => {});
    throw err;
  } finally { db.close(); }
}

export async function previousBackup(): Promise<WorkspaceBackup | undefined> {
  const db = await openWorkspaceDb();
  try {
    const store = db.transaction('snapshots').objectStore('snapshots');
    return await new Promise<WorkspaceBackup | undefined>((resolve, reject) => {
      const req = store.get('before-removal');
      req.onsuccess = () => resolve(req.result?.backup);
      req.onerror = () => reject(req.error);
    });
  } finally { db.close(); }
}

export function buildBackupJson(state: WorkspaceState): WorkspaceBackup {
  return {
    productId: PRODUCT_ID,
    schemaVersion: SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    claimExpenseRefs: state.claimExpenseRefs,
    trips: state.trips,
    expenses: state.expenses,
    claims: state.claims,
    reimbursements: state.reimbursements,
    vehicles: state.vehicles,
    routes: state.routes,
    bookEntries: state.bookEntries ?? [],
    pettyCashFundCents: state.pettyCashFundCents,
    pettyCashEntries: state.pettyCashEntries ?? [],
    settings: {
      autoSave: state.autoSave,
      companyRate: state.companyRate,
      mpg: state.mpg,
      gasPrice: state.gasPrice,
    },
  };
}

export async function wipeBrowserWorkspace(): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  const db = await openWorkspaceDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(['trips', 'expenses', 'claims', 'reimbursements', 'vehicles', 'routes', 'profiles', 'snapshots', 'claim_items'], 'readwrite');
    for (const s of ['trips', 'expenses', 'claims', 'reimbursements', 'vehicles', 'routes', 'profiles', 'snapshots', 'claim_items']) {
      tx.objectStore(s).clear();
    }
    tx.objectStore('profiles').put({ profileId: 'default', version: crypto.randomUUID() });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
  broadcastWorkspaceUpdate(new Date().toISOString());
}
