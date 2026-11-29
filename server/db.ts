import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hashPassword } from './security.ts';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Chemin de la base locale. Sur un hébergement serverless (Vercel), seul /tmp
 * est inscriptible : la base y est temporaire, la feuille Google reste la
 * source durable (voir server/mirror.ts).
 */
const DEFAULT_DB_PATH = process.env.VERCEL ? resolve(tmpdir(), 'tadbir.db') : resolve(ROOT, 'data', 'tadbir.db');
export const DB_PATH = process.env.TADBIR_DB ?? DEFAULT_DB_PATH;

mkdirSync(dirname(DB_PATH), { recursive: true });

export const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

export type Row = Record<string, any>;

export const nowIso = () => new Date().toISOString();
export const uid = () => randomUUID();

export function toParam(value: unknown): any {
  if (value === undefined || value === null) return null;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value) || typeof value === 'object') return JSON.stringify(value);
  return value as any;
}

export function q<T = Row>(sql: string, ...params: unknown[]): T[] {
  return db.prepare(sql).all(...params.map(toParam)) as T[];
}

export function one<T = Row>(sql: string, ...params: unknown[]): T | undefined {
  return db.prepare(sql).get(...params.map(toParam)) as T | undefined;
}

export function run(sql: string, ...params: unknown[]) {
  return db.prepare(sql).run(...params.map(toParam));
}

export function insert(table: string, data: Row) {
  const keys = Object.keys(data);
  const sql = `INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`;
  db.prepare(sql).run(...keys.map((k) => toParam(data[k])));
  return data;
}

export function insertMany(table: string, rows: Row[]) {
  for (const row of rows) insert(table, row);
}

export function patch(table: string, id: string, data: Row) {
  const keys = Object.keys(data);
  const sql = `UPDATE ${table} SET ${keys.map((k) => `${k} = ?`).join(', ')}, updatedAt = ?, version = version + 1 WHERE id = ?`;
  db.prepare(sql).run(...keys.map((k) => toParam(data[k])), nowIso(), id);
  return get(table, id);
}

export function get<T = Row>(table: string, id: string): T | undefined {
  return one<T>(`SELECT * FROM ${table} WHERE id = ? AND deletedAt IS NULL`, id);
}

export function softDelete(table: string, id: string) {
  run(`UPDATE ${table} SET deletedAt = ?, updatedAt = ?, version = version + 1 WHERE id = ?`, nowIso(), nowIso(), id);
}

export function live<T = Row>(table: string, extra = '', ...params: unknown[]): T[] {
  const where = `deletedAt IS NULL${extra ? ` AND ${extra}` : ''}`;
  return q<T>(`SELECT * FROM ${table} WHERE ${where}`, ...params);
}

export function setting<T = any>(key: string, fallback: T): T {
  const row = one<{ value: string }>('SELECT value FROM settings WHERE key = ?', key);
  if (!row) return fallback;
  try {
    return JSON.parse(row.value) as T;
  } catch {
    return fallback;
  }
}

export function setSetting(key: string, value: unknown) {
  const serialized = JSON.stringify(value);
  run(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    key,
    serialized,
  );
}

export function transaction<T>(fn: () => T): T {
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE,
  passwordHash TEXT NOT NULL, role TEXT NOT NULL, employeeId TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1, deletedAt TEXT
);
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY, userId TEXT NOT NULL, expiresAt TEXT NOT NULL, createdAt TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS employees (
  id TEXT PRIMARY KEY, firstName TEXT NOT NULL, lastName TEXT NOT NULL,
  email TEXT, phone TEXT, jobTitle TEXT, role TEXT NOT NULL DEFAULT 'employe',
  managerId TEXT, status TEXT NOT NULL DEFAULT 'actif', hireDate TEXT, address TEXT,
  createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1, deletedAt TEXT
);
CREATE TABLE IF NOT EXISTS clients (
  id TEXT PRIMARY KEY, code TEXT NOT NULL, name TEXT NOT NULL, address TEXT, city TEXT, area TEXT,
  lat REAL, lng REAL, phone TEXT, email TEXT, contactName TEXT, salesRepId TEXT, notes TEXT,
  createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1, deletedAt TEXT
);
CREATE TABLE IF NOT EXISTS suppliers (
  id TEXT PRIMARY KEY, code TEXT NOT NULL, name TEXT NOT NULL, address TEXT, city TEXT, area TEXT,
  phone TEXT, email TEXT, contactName TEXT, notes TEXT,
  createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1, deletedAt TEXT
);
CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY, reference TEXT NOT NULL, name TEXT NOT NULL, unit TEXT NOT NULL DEFAULT 'unité',
  price REAL NOT NULL DEFAULT 0, vatRate REAL NOT NULL DEFAULT 20, description TEXT,
  createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1, deletedAt TEXT
);
CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY, number TEXT NOT NULL UNIQUE, clientId TEXT NOT NULL, salesRepId TEXT,
  orderDate TEXT, expectedDate TEXT, deliveryAddress TEXT, notes TEXT, status TEXT NOT NULL DEFAULT 'brouillon',
  totalHt REAL NOT NULL DEFAULT 0, totalVat REAL NOT NULL DEFAULT 0, totalTtc REAL NOT NULL DEFAULT 0,
  validatedAt TEXT,
  createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1, deletedAt TEXT
);
CREATE TABLE IF NOT EXISTS order_lines (
  id TEXT PRIMARY KEY, orderId TEXT NOT NULL, position INTEGER NOT NULL DEFAULT 0, productId TEXT,
  reference TEXT, label TEXT NOT NULL, unit TEXT, quantity REAL NOT NULL DEFAULT 1,
  unitPrice REAL NOT NULL DEFAULT 0, discountPct REAL NOT NULL DEFAULT 0, vatRate REAL NOT NULL DEFAULT 20
);
CREATE TABLE IF NOT EXISTS quotes (
  id TEXT PRIMARY KEY, number TEXT NOT NULL UNIQUE, clientId TEXT NOT NULL, salesRepId TEXT,
  quoteDate TEXT, validUntil TEXT, terms TEXT, notes TEXT, status TEXT NOT NULL DEFAULT 'brouillon',
  totalHt REAL NOT NULL DEFAULT 0, totalVat REAL NOT NULL DEFAULT 0, totalTtc REAL NOT NULL DEFAULT 0,
  convertedOrderId TEXT,
  createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1, deletedAt TEXT
);
CREATE TABLE IF NOT EXISTS quote_lines (
  id TEXT PRIMARY KEY, quoteId TEXT NOT NULL, position INTEGER NOT NULL DEFAULT 0, productId TEXT,
  reference TEXT, label TEXT NOT NULL, unit TEXT, quantity REAL NOT NULL DEFAULT 1,
  unitPrice REAL NOT NULL DEFAULT 0, discountPct REAL NOT NULL DEFAULT 0, vatRate REAL NOT NULL DEFAULT 20
);
CREATE TABLE IF NOT EXISTS deliveries (
  id TEXT PRIMARY KEY, number TEXT NOT NULL UNIQUE, orderId TEXT, clientId TEXT,
  address TEXT, contact TEXT, phone TEXT, plannedDate TEXT, slot TEXT, driverId TEXT, vehicle TEXT,
  instructions TEXT, status TEXT NOT NULL DEFAULT 'a_planifier', deliveredAt TEXT, receiverName TEXT,
  comment TEXT, failureReason TEXT, position INTEGER NOT NULL DEFAULT 0,
  createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1, deletedAt TEXT
);
CREATE TABLE IF NOT EXISTS delivery_lines (
  id TEXT PRIMARY KEY, deliveryId TEXT NOT NULL, orderLineId TEXT, label TEXT, unit TEXT,
  quantity REAL NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS routes (
  id TEXT PRIMARY KEY, number TEXT NOT NULL UNIQUE, name TEXT, date TEXT, startAddress TEXT,
  startLat REAL, startLng REAL, vehicle TEXT, driverId TEXT, workStart TEXT, workEnd TEXT,
  status TEXT NOT NULL DEFAULT 'brouillon', distanceKm REAL, durationMin REAL,
  optimizedAt TEXT, optimizationSource TEXT,
  createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1, deletedAt TEXT
);
CREATE TABLE IF NOT EXISTS route_stops (
  id TEXT PRIMARY KEY, routeId TEXT NOT NULL, deliveryId TEXT NOT NULL, position INTEGER NOT NULL DEFAULT 0,
  eta TEXT, distanceKm REAL
);
CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY, title TEXT NOT NULL, description TEXT, assigneeId TEXT, dueDate TEXT,
  priority TEXT NOT NULL DEFAULT 'normale', status TEXT NOT NULL DEFAULT 'a_faire',
  category TEXT, createdBy TEXT, completedAt TEXT, position INTEGER NOT NULL DEFAULT 0,
  createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1, deletedAt TEXT
);
CREATE TABLE IF NOT EXISTS invitations (
  id TEXT PRIMARY KEY, token TEXT NOT NULL UNIQUE, email TEXT NOT NULL, role TEXT NOT NULL,
  employeeId TEXT, expiresAt TEXT NOT NULL, usedAt TEXT, revokedAt TEXT,
  createdBy TEXT, createdAt TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS traffic_incidents (
  id TEXT PRIMARY KEY, label TEXT NOT NULL, lat REAL NOT NULL, lng REAL NOT NULL,
  radiusM INTEGER NOT NULL DEFAULT 400, delayMin INTEGER NOT NULL DEFAULT 10,
  activeFrom TEXT, activeTo TEXT, active INTEGER NOT NULL DEFAULT 1,
  createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS task_collaborators (
  taskId TEXT NOT NULL, employeeId TEXT NOT NULL, PRIMARY KEY (taskId, employeeId)
);
CREATE TABLE IF NOT EXISTS task_comments (
  id TEXT PRIMARY KEY, taskId TEXT NOT NULL, authorId TEXT, body TEXT NOT NULL, createdAt TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS task_history (
  id TEXT PRIMARY KEY, taskId TEXT NOT NULL, actorId TEXT, field TEXT NOT NULL,
  oldValue TEXT, newValue TEXT, createdAt TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY, userId TEXT NOT NULL, type TEXT NOT NULL, title TEXT NOT NULL, body TEXT,
  link TEXT, readAt TEXT, dedupeKey TEXT UNIQUE, createdAt TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS automation_log (
  id TEXT PRIMARY KEY, dedupeKey TEXT NOT NULL UNIQUE, kind TEXT NOT NULL, detail TEXT, createdAt TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sync_journal (
  id TEXT PRIMARY KEY, at TEXT NOT NULL, direction TEXT NOT NULL, entity TEXT NOT NULL, mode TEXT NOT NULL,
  status TEXT NOT NULL, readCount INTEGER NOT NULL DEFAULT 0, writtenCount INTEGER NOT NULL DEFAULT 0,
  conflictCount INTEGER NOT NULL DEFAULT 0, errorCount INTEGER NOT NULL DEFAULT 0, message TEXT
);
CREATE TABLE IF NOT EXISTS audit_log (
  id TEXT PRIMARY KEY, at TEXT NOT NULL, actorId TEXT, action TEXT NOT NULL, entity TEXT NOT NULL,
  entityId TEXT, detail TEXT
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY, value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS permissions (
  role TEXT NOT NULL, module TEXT NOT NULL, action TEXT NOT NULL, allowed INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (role, module, action)
);
CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
CREATE INDEX IF NOT EXISTS idx_deliveries_status ON deliveries(status);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(userId);
CREATE INDEX IF NOT EXISTS idx_lines_order ON order_lines(orderId);
CREATE INDEX IF NOT EXISTS idx_lines_quote ON quote_lines(quoteId);
`;

export const MODULES = [
  'dashboard',
  'tasks',
  'employees',
  'clients',
  'suppliers',
  'products',
  'orders',
  'quotes',
  'deliveries',
  'routes',
  'settings',
  'sync',
] as const;

export const ACTIONS = ['read', 'create', 'update', 'delete', 'validate'] as const;

export const ROLES = [
  { key: 'admin', label: 'Administrateur' },
  { key: 'gerant', label: 'Gérant' },
  { key: 'commercial', label: 'Commercial' },
  { key: 'livreur', label: 'Responsable des livraisons' },
  { key: 'employe', label: 'Employé' },
] as const;

export type RoleKey = (typeof ROLES)[number]['key'];
export type ModuleKey = (typeof MODULES)[number];
export type ActionKey = (typeof ACTIONS)[number];

function defaultMatrix(): Record<string, Record<string, boolean[]>> {
  const full = [true, true, true, true, true];
  const readOnly = [true, false, false, false, false];
  const none = [false, false, false, false, false];
  const crud = [true, true, true, true, false];
  const crudValidate = [true, true, true, true, true];
  return {
    admin: Object.fromEntries(MODULES.map((m) => [m, full])),
    gerant: {
      dashboard: full,
      tasks: crudValidate,
      employees: [true, true, true, false, false],
      clients: crudValidate,
      suppliers: crudValidate,
      products: [true, true, true, true, false],
      orders: crudValidate,
      quotes: crudValidate,
      deliveries: crudValidate,
      routes: crudValidate,
      settings: [true, false, true, false, false],
      sync: [true, true, true, false, false],
    },
    commercial: {
      dashboard: readOnly,
      tasks: crud,
      employees: readOnly,
      clients: crud,
      suppliers: crud,
      products: readOnly,
      orders: crud,
      quotes: crudValidate,
      deliveries: readOnly,
      routes: readOnly,
      settings: readOnly,
      sync: readOnly,
    },
    livreur: {
      dashboard: readOnly,
      tasks: [true, true, true, false, false],
      employees: readOnly,
      clients: readOnly,
      suppliers: none,
      products: readOnly,
      orders: readOnly,
      quotes: none,
      deliveries: crudValidate,
      routes: crudValidate,
      settings: none,
      sync: none,
    },
    employe: {
      dashboard: readOnly,
      tasks: [true, true, true, false, false],
      employees: readOnly,
      clients: readOnly,
      suppliers: none,
      products: readOnly,
      orders: readOnly,
      quotes: none,
      deliveries: readOnly,
      routes: none,
      settings: none,
      sync: none,
    },
  };
}

export function ensuredPermissions() {
  const count = one<{ c: number }>('SELECT COUNT(*) AS c FROM permissions')?.c ?? 0;
  if (count > 0) return;
  const matrix = defaultMatrix();
  for (const [role, modules] of Object.entries(matrix)) {
    for (const [mod, flags] of Object.entries(modules)) {
      ACTIONS.forEach((action, index) => {
        insert('permissions', { role, module: mod, action, allowed: flags[index] ? 1 : 0 });
      });
    }
  }
}

export const DEFAULT_SETTINGS: Record<string, unknown> = {
  companyName: '',
  companyLegalName: '',
  companySlogan: '',
  companyAddress: '',
  companyCity: '',
  companyPostalCode: '',
  companyCountry: '',
  companyPhone: '',
  companyEmail: '',
  companyWebsite: '',
  companyTaxId: '',
  companyRc: '',
  invoiceFooter: '',
  currency: 'MAD',
  timezone: 'Africa/Casablanca',
  workStart: '08:30',
  workEnd: '17:30',
  workDays: [1, 2, 3, 4, 5, 6],
  defaultVehicle: 'voiture',
  deliverySlotMinutes: 30,
  vehicles: [],
  taskThresholdYellowDays: 7,
  taskThresholdOrangeDays: 3,
  orderValidationNeedsManager: false,
  syncAutoEnabled: false,
  syncIntervalMinutes: 30,
  sheetsMirrorEnabled: false,
  osrmBaseUrl: 'https://router.project-osrm.org',
  geocodeBaseUrl: 'https://nominatim.openstreetmap.org',
  trafficProfile: 'mixte',
  trafficPeakFactor: 1.4,
  depotAddress: '',
  depotLat: null,
  depotLng: null,
};

export function ensureSettings() {
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    if (!one('SELECT key FROM settings WHERE key = ?', key)) setSetting(key, value);
  }
}

/** Migrations légères : ajoute les colonnes récentes aux bases déjà existantes. */
function migrate() {
  const columns = new Set(
    q<{ name: string }>('SELECT name FROM pragma_table_info(?)', 'tasks').map((row) => String(row.name)),
  );
  if (!columns.has('position')) {
    db.exec('ALTER TABLE tasks ADD COLUMN position INTEGER NOT NULL DEFAULT 0');
    db.exec('UPDATE tasks SET position = rowid WHERE position = 0');
  }
}

export function initSchema() {
  db.exec(SCHEMA);
  migrate();
  ensureSettings();
  ensuredPermissions();
}

/* ------------------------------------------------------------------ */
/* Comptes de connexion — base volontairement vierge                  */
/* ------------------------------------------------------------------ */

export const DEFAULT_PASSWORD = process.env.TADBIR_SEED_PASSWORD ?? 'tadbir123';

export const ACCOUNTS = [
  { name: 'Administrateur', email: 'admin@tadbir.ma', role: 'admin' },
  { name: 'Gérant', email: 'gerant@tadbir.ma', role: 'gerant' },
  { name: 'Commercial', email: 'commercial@tadbir.ma', role: 'commercial' },
  { name: 'Responsable livraisons', email: 'livreur@tadbir.ma', role: 'livreur' },
  { name: 'Employé', email: 'employe@tadbir.ma', role: 'employe' },
] as const;

/**
 * Ne crée que les comptes de connexion. Aucune donnée métier n'est inventée :
 * les fiches arrivent par la saisie ou par la synchronisation Google Sheets.
 */
export function seedBaseData() {
  const existing = one<{ c: number }>('SELECT COUNT(*) AS c FROM users')?.c ?? 0;
  if (existing > 0) return { seeded: false, accounts: 0 };

  const t = nowIso();
  const passwordHash = hashPassword(DEFAULT_PASSWORD);
  for (const account of ACCOUNTS) {
    insert('users', {
      id: uid(),
      name: account.name,
      email: account.email,
      passwordHash,
      role: account.role,
      employeeId: null,
      active: 1,
      createdAt: t,
      updatedAt: t,
      version: 1,
      deletedAt: null,
    });
  }
  return { seeded: true, accounts: ACCOUNTS.length };
}

/** Vrai quand aucune donnée métier n'existe encore (hors comptes, réglages, journal). */
export function isEmptyBusinessData() {
  const tables = ['employees', 'clients', 'suppliers', 'products', 'orders', 'quotes', 'deliveries', 'routes', 'tasks'];
  return tables.every((table) => {
    const count = one<{ c: number }>(`SELECT COUNT(*) AS c FROM ${table} WHERE deletedAt IS NULL`)?.c ?? 0;
    return count === 0;
  });
}

export function round2(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}
