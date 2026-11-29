import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import {
  ACTIONS,
  MODULES,
  ROLES,
  get,
  insert,
  one,
  patch,
  q,
  run,
  setting,
  setSetting,
  softDelete,
  transaction,
  uid,
  nowIso,
  type ActionKey,
  type ModuleKey,
  type Row,
} from './db.ts';
import {
  audit,
  can,
  changePassword,
  clearSessionCookie,
  createSession,
  initialsOf,
  login,
  param,
  permissionsFor,
  requireAuth,
  requirePerm,
  sameOrigin,
  setSessionCookie,
} from './core.ts';
import {
  DELIVERY_STATUS_LABELS,
  DELIVERY_STATUSES,
  EMPLOYEE_STATUSES,
  ORDER_STATUS_LABELS,
  ORDER_STATUSES,
  QUOTE_STATUSES,
  ROUTE_STATUSES,
  TASK_PRIORITIES,
  TASK_STATUSES,
  applyDeliveryStatus,
  applyOrderStatus,
  applyQuoteStatus,
  computeTotals,
  convertQuoteToOrder,
  createDeliveryForOrder,
  dashboardData,
  deadlineState,
  getLines,
  nextNumber,
  notify,
  quoteExpired,
  recentActivity,
  recalcOrderStatus,
  replaceLines,
  sweepNotifications,
  type LineInput,
} from './domain.ts';
import { maskToken } from './security.ts';
import { exportSheetCsv, importSheetCsv, sheetByKey } from './sync.ts';
import { VEHICLES, activeIncidents, geocodeAddress, geocodeSequential, haversineKm, optimizeRoute, osrmTable } from './geo.ts';
import { mirrorConfigured, mirrorEnabled, pushSnapshot, restoreSnapshot } from './mirror.ts';

export const api = Router();
api.use(sameOrigin);

/* --------------------------------- utils --------------------------------- */

function bad(res: Response, message: string, status = 400, issues?: unknown) {
  return res.status(status).json({ error: message, issues });
}

function body<T>(schema: z.ZodType<T>, req: Request, res: Response): T | null {
  const parsed = schema.safeParse(req.body ?? {});
  if (!parsed.success) {
    bad(res, 'Données invalides.', 422, parsed.error.issues);
    return null;
  }
  return parsed.data;
}

const optionalText = z.string().trim().max(4000).optional().nullable();
const optionalDate = z.string().trim().max(40).optional().nullable();

function str(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  const text = String(value).trim();
  return text === '' ? null : text;
}

function num(value: unknown, fallback = 0): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

/** Coordonnée d'un point de départ : valeur fournie, sinon réglage du dépôt (ou null s'il est vide). */
function routeCoord(value: unknown, fallback: number | null): number | null {
  if (value === undefined || value === null || value === '') return fallback === null ? null : Number(fallback);
  return num(value, Number.NaN);
}

function employeeName(id: string | null | undefined): string | null {
  if (!id) return null;
  const row = one<Row>('SELECT firstName, lastName FROM employees WHERE id = ?', id);
  return row ? `${row.firstName} ${row.lastName}` : null;
}

function employeeMap() {
  const map = new Map<string, Row>();
  for (const row of q<Row>('SELECT * FROM employees WHERE deletedAt IS NULL')) map.set(row.id, row);
  return map;
}

function enrichEmployee(row: Row, map?: Map<string, Row>) {
  const employees = map ?? employeeMap();
  return {
    ...row,
    name: `${row.firstName} ${row.lastName}`,
    initials: initialsOf(`${row.firstName} ${row.lastName}`),
    status: row.status,
    managerName: row.managerId ? `${employees.get(row.managerId)?.firstName ?? ''} ${employees.get(row.managerId)?.lastName ?? ''}`.trim() || null : null,
  };
}

function settingsPayload(forAll: boolean) {
  const keys = [
    'companyName',
    'companyLegalName',
    'companySlogan',
    'companyAddress',
    'companyCity',
    'companyPostalCode',
    'companyCountry',
    'companyPhone',
    'companyEmail',
    'companyWebsite',
    'companyTaxId',
    'companyRc',
    'invoiceFooter',
    'currency',
    'timezone',
    'workStart',
    'workEnd',
    'workDays',
    'defaultVehicle',
    'deliverySlotMinutes',
    'vehicles',
    'taskThresholdYellowDays',
    'taskThresholdOrangeDays',
    'syncAutoEnabled',
    'syncIntervalMinutes',
    'sheetsMirrorEnabled',
    'lastMirrorAt',
    'osrmBaseUrl',
    'geocodeBaseUrl',
    'trafficProfile',
    'trafficPeakFactor',
    'depotAddress',
    'depotLat',
    'depotLng',
  ];
  const out: Row = {};
  for (const key of keys) out[key] = setting(key, null);
  if (forAll) {
    out.sheetsConnectorUrl = setting('sheetsConnectorUrl', '');
    out.sheetsConnectorTokenMasked = maskToken(setting('sheetsConnectorToken', ''));
    out.sheetsConnectorConfigured = Boolean(setting('sheetsConnectorUrl', ''));
    out.lastSyncAt = setting('lastSyncAt', null);
  }
  return out;
}

function orderWithClient(row: Row, clients: Map<string, Row>, employees: Map<string, Row>): Row {
  const client = clients.get(row.clientId);
  const rep = row.salesRepId ? employees.get(row.salesRepId) : undefined;
  return {
    ...row,
    clientName: client?.name ?? '—',
    clientCode: client?.code ?? '',
    city: client?.city ?? '',
    salesRepName: rep ? `${rep.firstName} ${rep.lastName}` : null,
    statusLabel: ORDER_STATUS_LABELS[row.status] ?? row.status,
  };
}

/* ---------------------------------- auth --------------------------------- */

const loginSchema = z.object({ email: z.string().trim().min(3), password: z.string().min(1) });

api.post('/auth/login', (req, res) => {
  const data = body(loginSchema, req, res);
  if (!data) return;
  const user = login(data.email, data.password);
  if (!user) return bad(res, 'Identifiants incorrects.', 401);
  const { token, expiresAt } = createSession(user.id);
  setSessionCookie(res, token, expiresAt);
  audit(user.id, 'login', 'auth', user.id, `Connexion de ${user.email}`);
  res.json({ ok: true });
});

api.post('/auth/logout', (req, res) => {
  if (req.sessionId) run('DELETE FROM sessions WHERE id = ?', req.sessionId);
  if (req.user) audit(req.user.id, 'logout', 'auth', req.user.id, null);
  clearSessionCookie(res);
  res.json({ ok: true });
});

api.get('/auth/me', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Non authentifié.' });
  res.json({
    user: req.user,
    permissions: req.perms,
    settings: settingsPayload(can(req.perms, 'settings', 'read')),
  });
});

api.post('/auth/password', requireAuth, (req, res) => {
  const data = body(z.object({ current: z.string().min(1), next: z.string().min(8, '8 caractères minimum') }), req, res);
  if (!data) return;
  const user = login(req.user!.email, data.current);
  if (!user) return bad(res, 'Mot de passe actuel incorrect.', 400);
  changePassword(req.user!.id, data.next);
  audit(req.user!.id, 'password_change', 'auth', req.user!.id, null);
  res.json({ ok: true });
});

api.get('/meta', requireAuth, (_req, res) => {
  res.json({
    roles: ROLES,
    modules: MODULES,
    actions: ACTIONS,
    orderStatuses: ORDER_STATUSES.map((key) => ({ key, label: ORDER_STATUS_LABELS[key] })),
    quoteStatuses: QUOTE_STATUSES,
    deliveryStatuses: DELIVERY_STATUSES.map((key) => ({ key, label: DELIVERY_STATUS_LABELS[key] })),
    taskStatuses: TASK_STATUSES,
    taskPriorities: TASK_PRIORITIES,
    routeStatuses: ROUTE_STATUSES,
  });
});

/* -------------------------------- lookups -------------------------------- */

api.get('/lookups', requireAuth, (req, res) => {
  const employees = q<Row>('SELECT * FROM employees WHERE deletedAt IS NULL AND status != ? ORDER BY firstName', 'desactive');
  const clients = q<Row>('SELECT * FROM clients WHERE deletedAt IS NULL ORDER BY name');
  const products = q<Row>('SELECT * FROM products WHERE deletedAt IS NULL ORDER BY reference');
  res.json({
    employees: employees.map((e) => ({
      id: e.id,
      name: `${e.firstName} ${e.lastName}`,
      initials: initialsOf(`${e.firstName} ${e.lastName}`),
      role: e.role,
      jobTitle: e.jobTitle,
      status: e.status,
    })),
    clients: clients.map((c) => ({ id: c.id, code: c.code, name: c.name, city: c.city, address: c.address, lat: c.lat, lng: c.lng })),
    products: products.map((p) => ({
      id: p.id,
      reference: p.reference,
      name: p.name,
      unit: p.unit,
      price: p.price,
      vatRate: p.vatRate,
    })),
    vehicles: Array.isArray(setting('vehicles', [])) ? (setting<string[]>('vehicles', []) ?? []).filter(Boolean) : [],
    vehicleProfiles: VEHICLES,
    depots: (() => {
      const address = String(setting('depotAddress', '') ?? '').trim();
      const lat = setting<number | null>('depotLat', null);
      const lng = setting<number | null>('depotLng', null);
      if (!address || lat === null || lng === null) return [];
      return [{ address, lat: Number(lat), lng: Number(lng) }];
    })(),
    currency: setting('currency', 'MAD'),
    currentUser: req.user,
  });
});

/* -------------------------------- employees ------------------------------- */

api.get('/employees', requirePerm('employees', 'read'), (req, res) => {
  const search = str(req.query.search);
  const status = str(req.query.status);
  const role = str(req.query.role);
  const rows = q<Row>(
    `SELECT * FROM employees WHERE deletedAt IS NULL
     ${status ? 'AND status = ?' : ''}
     ${role ? 'AND role = ?' : ''}
     ORDER BY firstName, lastName`,
    ...[status, role].filter(Boolean),
  );
  const map = employeeMap();
  const filtered = search
    ? rows.filter((r) =>
        `${r.firstName} ${r.lastName} ${r.jobTitle ?? ''} ${r.email ?? ''}`.toLowerCase().includes(search.toLowerCase()),
      )
    : rows;
  const taskCounts = new Map<string, number>();
  for (const row of q<Row>(
    "SELECT assigneeId, COUNT(*) AS c FROM tasks WHERE deletedAt IS NULL AND status != 'terminee' AND assigneeId IS NOT NULL GROUP BY assigneeId",
  )) {
    taskCounts.set(row.assigneeId, Number(row.c));
  }
  const deliveryCounts = new Map<string, number>();
  for (const row of q<Row>(
    "SELECT driverId, COUNT(*) AS c FROM deliveries WHERE deletedAt IS NULL AND status IN ('a_planifier','planifiee','en_cours') AND driverId IS NOT NULL GROUP BY driverId",
  )) {
    deliveryCounts.set(row.driverId, Number(row.c));
  }
  res.json(
    filtered.map((row) => ({
      ...enrichEmployee(row, map),
      openTasks: taskCounts.get(row.id) ?? 0,
      openDeliveries: deliveryCounts.get(row.id) ?? 0,
      hasAccount: Boolean(one('SELECT id FROM users WHERE employeeId = ? AND deletedAt IS NULL', row.id)),
    })),
  );
});

const employeeSchema = z.object({
  firstName: z.string().trim().min(1, 'Prénom requis'),
  lastName: z.string().trim().min(1, 'Nom requis'),
  email: optionalText,
  phone: optionalText,
  jobTitle: optionalText,
  role: z.enum(['admin', 'gerant', 'commercial', 'livreur', 'employe']),
  managerId: z.string().optional().nullable(),
  status: z.enum(EMPLOYEE_STATUSES),
  hireDate: optionalDate,
  address: optionalText,
});

api.post('/employees', requirePerm('employees', 'create'), (req, res) => {
  const data = body(employeeSchema, req, res);
  if (!data) return;
  const id = uid();
  insert('employees', {
    id,
    ...data,
    createdAt: nowIso(),
    updatedAt: nowIso(),
    version: 1,
    deletedAt: null,
  });
  audit(req.user!.id, 'create', 'employees', id, `${data.firstName} ${data.lastName}`);
  res.status(201).json(enrichEmployee(get('employees', id)!));
});

api.patch('/employees/:id', requirePerm('employees', 'update'), (req, res) => {
  const existing = get('employees', param(req, 'id'));
  if (!existing) return bad(res, 'Employé introuvable.', 404);
  const data = body(employeeSchema.partial(), req, res);
  if (!data) return;
  patch('employees', param(req, 'id'), data);
  if (data.role) {
    run('UPDATE users SET role = ?, updatedAt = ? WHERE employeeId = ?', data.role, nowIso(), param(req, 'id'));
  }
  audit(req.user!.id, 'update', 'employees', param(req, 'id'), Object.keys(data).join(', '));
  res.json(enrichEmployee(get('employees', param(req, 'id'))!));
});

api.delete('/employees/:id', requirePerm('employees', 'delete'), (req, res) => {
  const existing = get('employees', param(req, 'id'));
  if (!existing) return bad(res, 'Employé introuvable.', 404);
  softDelete('employees', param(req, 'id'));
  run('UPDATE users SET active = 0, updatedAt = ? WHERE employeeId = ?', nowIso(), param(req, 'id'));
  audit(req.user!.id, 'delete', 'employees', param(req, 'id'), `${existing.firstName} ${existing.lastName}`);
  res.json({ ok: true });
});

api.get('/employees/:id', requirePerm('employees', 'read'), (req, res) => {
  const employee = get('employees', param(req, 'id'));
  if (!employee) return bad(res, 'Employé introuvable.', 404);
  res.json({
    ...enrichEmployee(employee),
    account: one<Row>('SELECT id, email, role, active FROM users WHERE employeeId = ? AND deletedAt IS NULL', employee.id) ?? null,
    tasks: q<Row>(
      `SELECT * FROM tasks WHERE deletedAt IS NULL AND assigneeId = ? ORDER BY dueDate LIMIT 25`,
      employee.id,
    ),
    deliveries: q<Row>(
      `SELECT d.*, c.name AS clientName FROM deliveries d LEFT JOIN clients c ON c.id = d.clientId
       WHERE d.deletedAt IS NULL AND d.driverId = ? ORDER BY d.plannedDate DESC LIMIT 25`,
      employee.id,
    ),
    subordinates: q<Row>('SELECT * FROM employees WHERE deletedAt IS NULL AND managerId = ?', employee.id).map((row) =>
      enrichEmployee(row),
    ),
  });
});

/* --------------------------------- clients -------------------------------- */

const clientSchema = z.object({
  code: z.string().trim().min(1, 'Code client requis'),
  name: z.string().trim().min(1, 'Nom requis'),
  address: optionalText,
  city: optionalText,
  area: optionalText,
  lat: z.union([z.number(), z.string(), z.null()]).optional(),
  lng: z.union([z.number(), z.string(), z.null()]).optional(),
  phone: optionalText,
  email: optionalText,
  contactName: optionalText,
  salesRepId: z.string().optional().nullable(),
  notes: optionalText,
});

function clientPayload(data: z.infer<typeof clientSchema>) {
  return {
    ...data,
    lat: data.lat === null || data.lat === undefined || data.lat === '' ? null : num(data.lat),
    lng: data.lng === null || data.lng === undefined || data.lng === '' ? null : num(data.lng),
  };
}

api.get('/clients', requirePerm('clients', 'read'), (req, res) => {
  const search = str(req.query.search);
  const city = str(req.query.city);
  const rep = str(req.query.salesRepId);
  const rows = q<Row>(
    `SELECT * FROM clients WHERE deletedAt IS NULL
     ${city ? 'AND city = ?' : ''} ${rep ? 'AND salesRepId = ?' : ''}
     ORDER BY name`,
    ...[city, rep].filter(Boolean),
  );
  const employees = employeeMap();
  const filtered = search
    ? rows.filter((r) =>
        `${r.code} ${r.name} ${r.city ?? ''} ${r.area ?? ''} ${r.contactName ?? ''} ${r.email ?? ''}`
          .toLowerCase()
          .includes(search.toLowerCase()),
      )
    : rows;
  const orderCounts = new Map<string, number>();
  for (const row of q<Row>('SELECT clientId, COUNT(*) AS c FROM orders WHERE deletedAt IS NULL GROUP BY clientId')) {
    orderCounts.set(row.clientId, Number(row.c));
  }
  res.json(
    filtered.map((row) => ({
      ...row,
      salesRepName: row.salesRepId ? `${employees.get(row.salesRepId)?.firstName ?? ''} ${employees.get(row.salesRepId)?.lastName ?? ''}`.trim() : null,
      ordersCount: orderCounts.get(row.id) ?? 0,
    })),
  );
});

api.post('/clients', requirePerm('clients', 'create'), (req, res) => {
  const data = body(clientSchema, req, res);
  if (!data) return;
  if (one('SELECT id FROM clients WHERE code = ? AND deletedAt IS NULL', data.code)) {
    return bad(res, 'Ce code client est déjà utilisé.', 409);
  }
  const id = uid();
  insert('clients', { id, ...clientPayload(data), createdAt: nowIso(), updatedAt: nowIso(), version: 1, deletedAt: null });
  audit(req.user!.id, 'create', 'clients', id, data.name);
  res.status(201).json(get('clients', id));
});

api.patch('/clients/:id', requirePerm('clients', 'update'), (req, res) => {
  const existing = get('clients', param(req, 'id'));
  if (!existing) return bad(res, 'Client introuvable.', 404);
  const data = body(clientSchema.partial(), req, res);
  if (!data) return;
  if (data.code) {
    const clash = one<Row>('SELECT id FROM clients WHERE code = ? AND id != ? AND deletedAt IS NULL', data.code, param(req, 'id'));
    if (clash) return bad(res, 'Ce code client est déjà utilisé.', 409);
  }
  patch('clients', param(req, 'id'), clientPayload(data as any));
  audit(req.user!.id, 'update', 'clients', param(req, 'id'), Object.keys(data).join(', '));
  res.json(get('clients', param(req, 'id')));
});

api.delete('/clients/:id', requirePerm('clients', 'delete'), (req, res) => {
  const existing = get('clients', param(req, 'id'));
  if (!existing) return bad(res, 'Client introuvable.', 404);
  softDelete('clients', param(req, 'id'));
  audit(req.user!.id, 'delete', 'clients', param(req, 'id'), existing.name);
  res.json({ ok: true });
});

api.get('/clients/:id', requirePerm('clients', 'read'), (req, res) => {
  const client = get('clients', param(req, 'id'));
  if (!client) return bad(res, 'Client introuvable.', 404);
  const employees = employeeMap();
  res.json({
    ...client,
    salesRepName: client.salesRepId ? `${employees.get(client.salesRepId)?.firstName ?? ''} ${employees.get(client.salesRepId)?.lastName ?? ''}`.trim() : null,
    orders: q<Row>('SELECT * FROM orders WHERE clientId = ? AND deletedAt IS NULL ORDER BY orderDate DESC', client.id),
    quotes: q<Row>('SELECT * FROM quotes WHERE clientId = ? AND deletedAt IS NULL ORDER BY quoteDate DESC', client.id),
    deliveries: q<Row>('SELECT * FROM deliveries WHERE clientId = ? AND deletedAt IS NULL ORDER BY plannedDate DESC', client.id),
  });
});

/* -------------------------------- suppliers ------------------------------- */

const supplierSchema = z.object({
  code: z.string().trim().min(1, 'Code fournisseur requis'),
  name: z.string().trim().min(1, 'Nom requis'),
  address: optionalText,
  city: optionalText,
  area: optionalText,
  phone: optionalText,
  email: optionalText,
  contactName: optionalText,
  notes: optionalText,
});

api.get('/suppliers', requirePerm('suppliers', 'read'), (req, res) => {
  const search = str(req.query.search);
  const rows = q<Row>('SELECT * FROM suppliers WHERE deletedAt IS NULL ORDER BY name');
  const filtered = search
    ? rows.filter((r) => `${r.code} ${r.name} ${r.city ?? ''} ${r.contactName ?? ''}`.toLowerCase().includes(search.toLowerCase()))
    : rows;
  res.json(filtered);
});

api.post('/suppliers', requirePerm('suppliers', 'create'), (req, res) => {
  const data = body(supplierSchema, req, res);
  if (!data) return;
  if (one('SELECT id FROM suppliers WHERE code = ? AND deletedAt IS NULL', data.code)) {
    return bad(res, 'Ce code fournisseur est déjà utilisé.', 409);
  }
  const id = uid();
  insert('suppliers', { id, ...data, createdAt: nowIso(), updatedAt: nowIso(), version: 1, deletedAt: null });
  audit(req.user!.id, 'create', 'suppliers', id, data.name);
  res.status(201).json(get('suppliers', id));
});

api.patch('/suppliers/:id', requirePerm('suppliers', 'update'), (req, res) => {
  const existing = get('suppliers', param(req, 'id'));
  if (!existing) return bad(res, 'Fournisseur introuvable.', 404);
  const data = body(supplierSchema.partial(), req, res);
  if (!data) return;
  patch('suppliers', param(req, 'id'), data);
  audit(req.user!.id, 'update', 'suppliers', param(req, 'id'), Object.keys(data).join(', '));
  res.json(get('suppliers', param(req, 'id')));
});

api.delete('/suppliers/:id', requirePerm('suppliers', 'delete'), (req, res) => {
  const existing = get('suppliers', param(req, 'id'));
  if (!existing) return bad(res, 'Fournisseur introuvable.', 404);
  softDelete('suppliers', param(req, 'id'));
  audit(req.user!.id, 'delete', 'suppliers', param(req, 'id'), existing.name);
  res.json({ ok: true });
});

/* --------------------------------- products ------------------------------- */

const productSchema = z.object({
  reference: z.string().trim().min(1, 'Référence requise'),
  name: z.string().trim().min(1, 'Désignation requise'),
  unit: z.string().trim().min(1),
  price: z.union([z.number(), z.string()]),
  vatRate: z.union([z.number(), z.string()]),
  description: optionalText,
});

api.get('/products', requirePerm('products', 'read'), (req, res) => {
  const search = str(req.query.search);
  const rows = q<Row>('SELECT * FROM products WHERE deletedAt IS NULL ORDER BY reference');
  const filtered = search
    ? rows.filter((r) => `${r.reference} ${r.name} ${r.description ?? ''}`.toLowerCase().includes(search.toLowerCase()))
    : rows;
  res.json(filtered);
});

api.post('/products', requirePerm('products', 'create'), (req, res) => {
  const data = body(productSchema, req, res);
  if (!data) return;
  if (one('SELECT id FROM products WHERE reference = ? AND deletedAt IS NULL', data.reference)) {
    return bad(res, 'Cette référence existe déjà.', 409);
  }
  const id = uid();
  insert('products', {
    id,
    reference: data.reference,
    name: data.name,
    unit: data.unit,
    price: num(data.price),
    vatRate: num(data.vatRate),
    description: data.description ?? null,
    createdAt: nowIso(),
    updatedAt: nowIso(),
    version: 1,
    deletedAt: null,
  });
  audit(req.user!.id, 'create', 'products', id, data.reference);
  res.status(201).json(get('products', id));
});

api.patch('/products/:id', requirePerm('products', 'update'), (req, res) => {
  const existing = get('products', param(req, 'id'));
  if (!existing) return bad(res, 'Produit introuvable.', 404);
  const data = body(productSchema.partial(), req, res);
  if (!data) return;
  patch('products', param(req, 'id'), {
    ...data,
    ...(data.price !== undefined ? { price: num(data.price) } : {}),
    ...(data.vatRate !== undefined ? { vatRate: num(data.vatRate) } : {}),
  });
  audit(req.user!.id, 'update', 'products', param(req, 'id'), Object.keys(data).join(', '));
  res.json(get('products', param(req, 'id')));
});

api.delete('/products/:id', requirePerm('products', 'delete'), (req, res) => {
  const existing = get('products', param(req, 'id'));
  if (!existing) return bad(res, 'Produit introuvable.', 404);
  softDelete('products', param(req, 'id'));
  audit(req.user!.id, 'delete', 'products', param(req, 'id'), existing.reference);
  res.json({ ok: true });
});

api.get('/products/export', requirePerm('products', 'read'), (req, res) => {
  const sheet = sheetByKey('products');
  if (!sheet) return bad(res, 'Feuille produits indisponible.', 500);
  const { csv } = exportSheetCsv(sheet);
  audit(req.user!.id, 'export', 'products', null, 'Export CSV du catalogue');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="tadbir-produits.csv"');
  res.send(csv);
});

api.post('/products/import', requirePerm('products', 'update'), (req, res) => {
  const csv = typeof req.body?.csv === 'string' ? req.body.csv : '';
  if (!csv.trim()) return bad(res, 'Aucun contenu CSV fourni.');
  const sheet = sheetByKey('products');
  if (!sheet) return bad(res, 'Feuille produits indisponible.', 500);
  const result = importSheetCsv(sheet, csv);
  audit(req.user!.id, 'import', 'products', null, `${result.writtenCount} écrit(s), ${result.conflicts.length} conflit(s)`);
  res.json(result);
});

/* --------------------------------- orders --------------------------------- */

const lineSchema = z.object({
  id: z.string().optional(),
  productId: z.string().optional().nullable(),
  reference: z.string().optional().nullable(),
  label: z.string().trim().min(1, 'Désignation requise'),
  unit: z.string().optional().nullable(),
  quantity: z.union([z.number(), z.string()]),
  unitPrice: z.union([z.number(), z.string()]),
  discountPct: z.union([z.number(), z.string()]).optional().nullable(),
  vatRate: z.union([z.number(), z.string()]).optional().nullable(),
});

function normalizeLines(lines: z.infer<typeof lineSchema>[]): LineInput[] {
  return lines
    .filter((line) => line.label && line.label.trim() !== '')
    .map((line) => ({
      productId: line.productId ?? null,
      reference: line.reference ?? null,
      label: line.label,
      unit: line.unit ?? 'unité',
      quantity: num(line.quantity),
      unitPrice: num(line.unitPrice),
      discountPct: num(line.discountPct, 0),
      vatRate: num(line.vatRate, 20),
    }));
}

const orderSchema = z.object({
  clientId: z.string().min(1, 'Client requis'),
  salesRepId: z.string().optional().nullable(),
  orderDate: optionalDate,
  expectedDate: optionalDate,
  deliveryAddress: optionalText,
  notes: optionalText,
  status: z.enum(ORDER_STATUSES).optional(),
  lines: z.array(lineSchema).optional(),
});

api.get('/orders', requirePerm('orders', 'read'), (req, res) => {
  const search = str(req.query.search);
  const status = str(req.query.status);
  const clientId = str(req.query.clientId);
  const from = str(req.query.from);
  const to = str(req.query.to);
  const rows = q<Row>(
    `SELECT * FROM orders WHERE deletedAt IS NULL
      ${status ? 'AND status = ?' : ''}
      ${clientId ? 'AND clientId = ?' : ''}
      ${from ? 'AND orderDate >= ?' : ''}
      ${to ? 'AND orderDate <= ?' : ''}
     ORDER BY orderDate DESC, createdAt DESC`,
    ...[status, clientId, from, to].filter(Boolean),
  );
  const clients = new Map(q<Row>('SELECT * FROM clients').map((c) => [c.id as string, c]));
  const employees = employeeMap();
  const enriched = rows.map((row) => orderWithClient(row, clients, employees));
  const filtered = search
    ? enriched.filter((row) =>
        `${row.number} ${row.clientName} ${row.salesRepName ?? ''}`.toLowerCase().includes(search.toLowerCase()),
      )
    : enriched;
  res.json(filtered);
});

api.post('/orders', requirePerm('orders', 'create'), (req, res) => {
  const data = body(orderSchema, req, res);
  if (!data) return;
  if (!get('clients', data.clientId)) return bad(res, 'Client introuvable.', 404);
  const lines = normalizeLines(data.lines ?? []);
  const totals = computeTotals(lines);
  const id = uid();
  const status = data.status ?? 'brouillon';
  if (['validee', 'annulee'].includes(status) && !can(req.perms, 'orders', 'validate')) {
    return bad(res, 'Votre rôle ne permet pas de valider une commande.', 403);
  }
  transaction(() => {
    insert('orders', {
      id,
      number: nextNumber('CMD', 'orders', 'number'),
      clientId: data.clientId,
      salesRepId: data.salesRepId ?? req.user!.employeeId,
      orderDate: data.orderDate ?? new Date().toISOString().slice(0, 10),
      expectedDate: data.expectedDate ?? null,
      deliveryAddress: data.deliveryAddress ?? null,
      notes: data.notes ?? null,
      status,
      ...totals,
      validatedAt: null,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      version: 1,
      deletedAt: null,
    });
    replaceLines('order_lines', 'orderId', id, lines);
  });
  audit(req.user!.id, 'create', 'orders', id, `Commande créée (${lines.length} ligne(s))`);
  if (status === 'validee') applyOrderStatus(id, 'validee', req.user!.id);
  res.status(201).json(apiOrder(id));
});

function apiOrder(id: string) {
  const order = get('orders', id);
  if (!order) return null;
  const client = one<Row>('SELECT * FROM clients WHERE id = ?', order.clientId);
  const employees = employeeMap();
  const rep = order.salesRepId ? employees.get(order.salesRepId) : undefined;
  return {
    ...order,
    statusLabel: ORDER_STATUS_LABELS[order.status] ?? order.status,
    client,
    clientName: client?.name ?? '—',
    salesRepName: rep ? `${rep.firstName} ${rep.lastName}` : null,
    lines: getLines('order_lines', 'orderId', id),
    deliveries: q<Row>(
      `SELECT d.*, e.firstName AS driverFirstName, e.lastName AS driverLastName,
        (SELECT COALESCE(SUM(dl.quantity),0) FROM delivery_lines dl WHERE dl.deliveryId = d.id) AS deliveredQuantity
       FROM deliveries d LEFT JOIN employees e ON e.id = d.driverId
       WHERE d.orderId = ? AND d.deletedAt IS NULL ORDER BY d.position, d.createdAt`,
      id,
    ),
  };
}

api.get('/orders/:id', requirePerm('orders', 'read'), (req, res) => {
  const order = apiOrder(param(req, 'id'));
  if (!order) return bad(res, 'Commande introuvable.', 404);
  res.json(order);
});

api.patch('/orders/:id', requirePerm('orders', 'update'), (req, res) => {
  const existing = get('orders', param(req, 'id'));
  if (!existing) return bad(res, 'Commande introuvable.', 404);
  const data = body(orderSchema.partial(), req, res);
  if (!data) return;
  transaction(() => {
    const fields: Row = {
      clientId: data.clientId ?? existing.clientId,
      salesRepId: data.salesRepId ?? existing.salesRepId,
      orderDate: data.orderDate ?? existing.orderDate,
      expectedDate: data.expectedDate ?? existing.expectedDate,
      deliveryAddress: data.deliveryAddress ?? existing.deliveryAddress,
      notes: data.notes ?? existing.notes,
    };
    if (data.lines) {
      const lines = normalizeLines(data.lines);
      Object.assign(fields, computeTotals(lines));
      replaceLines('order_lines', 'orderId', param(req, 'id'), lines);
    }
    patch('orders', param(req, 'id'), fields);
  });
  audit(req.user!.id, 'update', 'orders', param(req, 'id'), data.lines ? 'mise à jour des lignes' : Object.keys(data).join(', '));
  res.json(apiOrder(param(req, 'id')));
});

api.delete('/orders/:id', requirePerm('orders', 'delete'), (req, res) => {
  const existing = get('orders', param(req, 'id'));
  if (!existing) return bad(res, 'Commande introuvable.', 404);
  softDelete('orders', param(req, 'id'));
  audit(req.user!.id, 'delete', 'orders', param(req, 'id'), existing.number);
  res.json({ ok: true });
});

const ORDER_TRANSITIONS: Record<string, string[]> = {
  brouillon: ['a_valider', 'validee', 'annulee'],
  a_valider: ['brouillon', 'validee', 'annulee'],
  validee: ['en_preparation', 'a_livrer', 'annulee'],
  en_preparation: ['a_livrer', 'annulee'],
  a_livrer: ['partiellement_livree', 'livree', 'en_preparation', 'annulee'],
  partiellement_livree: ['livree', 'annulee'],
  livree: [],
  annulee: ['brouillon'],
};

api.post('/orders/:id/status', (req, res) => {
  const order = get('orders', param(req, 'id'));
  if (!order) return bad(res, 'Commande introuvable.', 404);
  const data = body(z.object({ status: z.enum(ORDER_STATUSES) }), req, res);
  if (!data) return;
  const needsValidate = ['validee', 'annulee'].includes(data.status);
  if (!can(req.perms, 'orders', needsValidate ? 'validate' : 'update')) {
    return bad(res, `Votre rôle ne permet pas de passer cette commande à « ${ORDER_STATUS_LABELS[data.status]} ».`, 403);
  }
  const allowed = ORDER_TRANSITIONS[order.status] ?? [];
  if (!allowed.includes(data.status) && order.status !== data.status) {
    return bad(
      res,
      `Transition non autorisée : ${ORDER_STATUS_LABELS[order.status]} → ${ORDER_STATUS_LABELS[data.status]}.`,
    );
  }
  applyOrderStatus(param(req, 'id'), data.status, req.user!.id);
  audit(req.user!.id, 'status', 'orders', param(req, 'id'), `${order.status} → ${data.status}`);
  res.json(apiOrder(param(req, 'id')));
});

api.post('/orders/:id/deliveries', requirePerm('deliveries', 'create'), (req, res) => {
  const order = get('orders', param(req, 'id'));
  if (!order) return bad(res, 'Commande introuvable.', 404);
  const data = body(
    z.object({
      plannedDate: optionalDate,
      slot: optionalText,
      driverId: z.string().optional().nullable(),
      vehicle: optionalText,
      lines: z.array(lineSchema).optional(),
    }),
    req,
    res,
  );
  if (!data) return;
  const deliveryId = createDeliveryForOrder(param(req, 'id'), {
    plannedDate: data.plannedDate ?? undefined,
    slot: data.slot ?? undefined,
    lines: data.lines ? normalizeLines(data.lines) : undefined,
  });
  if (!deliveryId) return bad(res, 'Création impossible.', 400);
  if (data.driverId || data.vehicle) {
    patch('deliveries', deliveryId, { driverId: data.driverId ?? null, vehicle: data.vehicle ?? null });
  }
  audit(req.user!.id, 'create', 'deliveries', deliveryId, `Fractionnement de ${order.number}`);
  recalcOrderStatus(param(req, 'id'));
  res.status(201).json({ id: deliveryId });
});

/* --------------------------------- quotes --------------------------------- */

const quoteSchema = z.object({
  clientId: z.string().min(1, 'Client requis'),
  salesRepId: z.string().optional().nullable(),
  quoteDate: optionalDate,
  validUntil: optionalDate,
  terms: optionalText,
  notes: optionalText,
  status: z.enum(QUOTE_STATUSES).optional(),
  lines: z.array(lineSchema).optional(),
});

function apiQuote(id: string) {
  const quote = get('quotes', id);
  if (!quote) return null;
  const client = one<Row>('SELECT * FROM clients WHERE id = ?', quote.clientId);
  const employees = employeeMap();
  const rep = quote.salesRepId ? employees.get(quote.salesRepId) : undefined;
  return {
    ...quote,
    client,
    clientName: client?.name ?? '—',
    salesRepName: rep ? `${rep.firstName} ${rep.lastName}` : null,
    expired: quoteExpired(quote),
    lines: getLines('quote_lines', 'quoteId', id),
    order: quote.convertedOrderId ? one<Row>('SELECT id, number, status FROM orders WHERE id = ?', quote.convertedOrderId) : null,
  };
}

api.get('/quotes', requirePerm('quotes', 'read'), (req, res) => {
  const search = str(req.query.search);
  const status = str(req.query.status);
  const rows = q<Row>(
    `SELECT * FROM quotes WHERE deletedAt IS NULL ${status ? 'AND status = ?' : ''} ORDER BY quoteDate DESC, createdAt DESC`,
    ...[status].filter(Boolean),
  );
  const clients = new Map(q<Row>('SELECT * FROM clients').map((c) => [c.id as string, c]));
  const employees = employeeMap();
  const enriched: Row[] = rows.map((row) => ({
    ...row,
    clientName: clients.get(row.clientId)?.name ?? '—',
    city: clients.get(row.clientId)?.city ?? '',
    salesRepName: row.salesRepId
      ? `${employees.get(row.salesRepId)?.firstName ?? ''} ${employees.get(row.salesRepId)?.lastName ?? ''}`.trim()
      : null,
    expired: quoteExpired(row),
  }));
  const filtered = search
    ? enriched.filter((row) => `${row.number} ${row.clientName}`.toLowerCase().includes(search.toLowerCase()))
    : enriched;
  res.json(filtered);
});

api.post('/quotes', requirePerm('quotes', 'create'), (req, res) => {
  const data = body(quoteSchema, req, res);
  if (!data) return;
  if (!get('clients', data.clientId)) return bad(res, 'Client introuvable.', 404);
  const lines = normalizeLines(data.lines ?? []);
  const totals = computeTotals(lines);
  const id = uid();
  transaction(() => {
    insert('quotes', {
      id,
      number: nextNumber('DEV', 'quotes', 'number'),
      clientId: data.clientId,
      salesRepId: data.salesRepId ?? req.user!.employeeId,
      quoteDate: data.quoteDate ?? new Date().toISOString().slice(0, 10),
      validUntil: data.validUntil ?? new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
      terms: data.terms ?? null,
      notes: data.notes ?? null,
      status: data.status ?? 'brouillon',
      convertedOrderId: null,
      ...totals,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      version: 1,
      deletedAt: null,
    });
    replaceLines('quote_lines', 'quoteId', id, lines);
  });
  audit(req.user!.id, 'create', 'quotes', id, 'Devis créé');
  res.status(201).json(apiQuote(id));
});

api.get('/quotes/:id', requirePerm('quotes', 'read'), (req, res) => {
  const quote = apiQuote(param(req, 'id'));
  if (!quote) return bad(res, 'Devis introuvable.', 404);
  res.json(quote);
});

api.patch('/quotes/:id', requirePerm('quotes', 'update'), (req, res) => {
  const existing = get('quotes', param(req, 'id'));
  if (!existing) return bad(res, 'Devis introuvable.', 404);
  const data = body(quoteSchema.partial(), req, res);
  if (!data) return;
  transaction(() => {
    const fields: Row = {
      clientId: data.clientId ?? existing.clientId,
      salesRepId: data.salesRepId ?? existing.salesRepId,
      quoteDate: data.quoteDate ?? existing.quoteDate,
      validUntil: data.validUntil ?? existing.validUntil,
      terms: data.terms ?? existing.terms,
      notes: data.notes ?? existing.notes,
    };
    if (data.lines) {
      const lines = normalizeLines(data.lines);
      Object.assign(fields, computeTotals(lines));
      replaceLines('quote_lines', 'quoteId', param(req, 'id'), lines);
    }
    patch('quotes', param(req, 'id'), fields);
  });
  audit(req.user!.id, 'update', 'quotes', param(req, 'id'), data.lines ? 'mise à jour des lignes' : Object.keys(data).join(', '));
  res.json(apiQuote(param(req, 'id')));
});

api.delete('/quotes/:id', requirePerm('quotes', 'delete'), (req, res) => {
  const existing = get('quotes', param(req, 'id'));
  if (!existing) return bad(res, 'Devis introuvable.', 404);
  softDelete('quotes', param(req, 'id'));
  audit(req.user!.id, 'delete', 'quotes', param(req, 'id'), existing.number);
  res.json({ ok: true });
});

api.post('/quotes/:id/status', (req, res) => {
  const quote = get('quotes', param(req, 'id'));
  if (!quote) return bad(res, 'Devis introuvable.', 404);
  const data = body(z.object({ status: z.enum(QUOTE_STATUSES) }), req, res);
  if (!data) return;
  const needsValidate = ['accepte', 'refuse'].includes(data.status);
  if (!can(req.perms, 'quotes', needsValidate ? 'validate' : 'update')) {
    return bad(res, 'Votre rôle ne permet pas ce changement de statut.', 403);
  }
  if (quote.convertedOrderId) return bad(res, 'Ce devis est déjà converti en commande.', 409);
  applyQuoteStatus(param(req, 'id'), data.status);
  audit(req.user!.id, 'status', 'quotes', param(req, 'id'), `${quote.status} → ${data.status}`);
  res.json(apiQuote(param(req, 'id')));
});

api.post('/quotes/:id/convert', requirePerm('orders', 'create'), (req, res) => {
  const result = convertQuoteToOrder(param(req, 'id'), req.user!.id);
  if ('error' in result) return bad(res, result.error, 409);
  audit(req.user!.id, 'convert', 'quotes', param(req, 'id'), `→ commande ${result.number}`);
  res.status(201).json({ ...result, order: apiOrder(result.orderId) });
});

/* ------------------------------- deliveries ------------------------------- */

const deliverySchema = z.object({
  orderId: z.string().optional().nullable(),
  clientId: z.string().optional().nullable(),
  address: optionalText,
  contact: optionalText,
  phone: optionalText,
  plannedDate: optionalDate,
  slot: optionalText,
  driverId: z.string().optional().nullable(),
  vehicle: optionalText,
  instructions: optionalText,
  status: z.enum(DELIVERY_STATUSES).optional(),
  lines: z.array(lineSchema).optional(),
});

function apiDelivery(id: string) {
  const delivery = get('deliveries', id);
  if (!delivery) return null;
  const client = delivery.clientId ? one<Row>('SELECT * FROM clients WHERE id = ?', delivery.clientId) : undefined;
  const order = delivery.orderId ? one<Row>('SELECT * FROM orders WHERE id = ?', delivery.orderId) : undefined;
  const driver = delivery.driverId ? one<Row>('SELECT * FROM employees WHERE id = ?', delivery.driverId) : undefined;
  return {
    ...delivery,
    statusLabel: DELIVERY_STATUS_LABELS[delivery.status] ?? delivery.status,
    client,
    clientName: client?.name ?? '—',
    orderNumber: order?.number ?? null,
    orderStatus: order?.status ?? null,
    driverName: driver ? `${driver.firstName} ${driver.lastName}` : null,
    driverPhone: driver?.phone ?? null,
    lines: q<Row>('SELECT * FROM delivery_lines WHERE deliveryId = ? ORDER BY rowid', id),
  };
}

api.get('/deliveries', requirePerm('deliveries', 'read'), (req, res) => {
  const status = str(req.query.status);
  const driverId = str(req.query.driverId);
  const date = str(req.query.date);
  const orderId = str(req.query.orderId);
  const mine = req.query.mine === '1';
  const rows = q<Row>(
    `SELECT * FROM deliveries WHERE deletedAt IS NULL
      ${status ? 'AND status = ?' : ''}
      ${driverId ? 'AND driverId = ?' : ''}
      ${date ? 'AND plannedDate = ?' : ''}
      ${orderId ? 'AND orderId = ?' : ''}
      ${mine ? 'AND driverId = ?' : ''}
     ORDER BY COALESCE(plannedDate, '9999-12-31'), slot, position`,
    ...[status, driverId, date, orderId, mine ? req.user!.employeeId : null].filter(Boolean),
  );
  const clients = new Map(q<Row>('SELECT * FROM clients').map((c) => [c.id as string, c]));
  const orders = new Map(q<Row>('SELECT * FROM orders').map((o) => [o.id as string, o]));
  const employees = employeeMap();
  res.json(
    rows.map((row) => ({
      ...row,
      statusLabel: DELIVERY_STATUS_LABELS[row.status] ?? row.status,
      clientName: clients.get(row.clientId)?.name ?? '—',
      city: clients.get(row.clientId)?.city ?? '',
      orderNumber: orders.get(row.orderId)?.number ?? null,
      driverName: row.driverId
        ? `${employees.get(row.driverId)?.firstName ?? ''} ${employees.get(row.driverId)?.lastName ?? ''}`.trim()
        : null,
    })),
  );
});

api.post('/deliveries', requirePerm('deliveries', 'create'), (req, res) => {
  const data = body(deliverySchema, req, res);
  if (!data) return;
  const order = data.orderId ? get('orders', data.orderId) : undefined;
  const clientId = data.clientId ?? order?.clientId ?? null;
  const client = clientId ? get('clients', clientId) : undefined;
  const id = uid();
  transaction(() => {
    insert('deliveries', {
      id,
      number: nextNumber('LIV', 'deliveries', 'number'),
      orderId: data.orderId ?? null,
      clientId,
      address: data.address ?? (client ? `${client.address ?? ''}, ${client.city ?? ''}` : null),
      contact: data.contact ?? client?.contactName ?? null,
      phone: data.phone ?? client?.phone ?? null,
      plannedDate: data.plannedDate ?? null,
      slot: data.slot ?? null,
      driverId: data.driverId ?? null,
      vehicle: data.vehicle ?? null,
      instructions: data.instructions ?? null,
      status: data.status ?? 'a_planifier',
      deliveredAt: null,
      receiverName: null,
      comment: null,
      failureReason: null,
      position: q<Row>('SELECT COUNT(*) AS c FROM deliveries WHERE orderId IS ?', data.orderId ?? null)[0]?.c ?? 0,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      version: 1,
      deletedAt: null,
    });
    const lines = data.lines ? normalizeLines(data.lines) : order ? getLines('order_lines', 'orderId', order.id) : [];
    for (const line of lines) {
      insert('delivery_lines', {
        id: uid(),
        deliveryId: id,
        orderLineId: null,
        label: line.label,
        unit: line.unit ?? 'unité',
        quantity: line.quantity,
      });
    }
  });
  audit(req.user!.id, 'create', 'deliveries', id, 'Livraison créée');
  if (data.status && data.status !== 'a_planifier') applyDeliveryStatus(id, data.status, {});
  if (order) recalcOrderStatus(order.id);
  res.status(201).json(apiDelivery(id));
});

api.patch('/deliveries/:id', requirePerm('deliveries', 'update'), (req, res) => {
  const existing = get('deliveries', param(req, 'id'));
  if (!existing) return bad(res, 'Livraison introuvable.', 404);
  const data = body(deliverySchema.partial(), req, res);
  if (!data) return;
  patch('deliveries', param(req, 'id'), {
    address: data.address ?? existing.address,
    contact: data.contact ?? existing.contact,
    phone: data.phone ?? existing.phone,
    plannedDate: data.plannedDate ?? existing.plannedDate,
    slot: data.slot ?? existing.slot,
    driverId: data.driverId ?? existing.driverId,
    vehicle: data.vehicle ?? existing.vehicle,
    instructions: data.instructions ?? existing.instructions,
  });
  audit(req.user!.id, 'update', 'deliveries', param(req, 'id'), Object.keys(data).join(', '));
  res.json(apiDelivery(param(req, 'id')));
});

api.delete('/deliveries/:id', requirePerm('deliveries', 'delete'), (req, res) => {
  const existing = get('deliveries', param(req, 'id'));
  if (!existing) return bad(res, 'Livraison introuvable.', 404);
  softDelete('deliveries', param(req, 'id'));
  audit(req.user!.id, 'delete', 'deliveries', param(req, 'id'), existing.number);
  res.json({ ok: true });
});

api.get('/deliveries/:id', requirePerm('deliveries', 'read'), (req, res) => {
  const delivery = apiDelivery(param(req, 'id'));
  if (!delivery) return bad(res, 'Livraison introuvable.', 404);
  res.json(delivery);
});

const DELIVERY_TRANSITIONS: Record<string, string[]> = {
  a_planifier: ['planifiee', 'en_cours', 'annulee'],
  planifiee: ['en_cours', 'livree', 'echec', 'reportee', 'annulee'],
  en_cours: ['livree', 'echec', 'reportee'],
  reportee: ['planifiee', 'en_cours', 'annulee'],
  echec: ['planifiee', 'reportee', 'annulee'],
  livree: [],
  annulee: ['a_planifier'],
};

api.post('/deliveries/:id/status', (req, res) => {
  const delivery = get('deliveries', param(req, 'id'));
  if (!delivery) return bad(res, 'Livraison introuvable.', 404);
  const data = body(
    z.object({
      status: z.enum(DELIVERY_STATUSES),
      receiverName: optionalText,
      comment: optionalText,
      failureReason: optionalText,
      deliveredAt: optionalDate,
      slot: optionalText,
      plannedDate: optionalDate,
      driverId: z.string().optional().nullable(),
    }),
    req,
    res,
  );
  if (!data) return;
  if (!can(req.perms, 'deliveries', 'validate') && !can(req.perms, 'deliveries', 'update')) {
    return bad(res, 'Votre rôle ne permet pas de modifier le statut d\'une livraison.', 403);
  }
  const allowed = DELIVERY_TRANSITIONS[delivery.status] ?? [];
  if (!allowed.includes(data.status) && delivery.status !== data.status) {
    return bad(res, `Transition non autorisée : ${DELIVERY_STATUS_LABELS[delivery.status]} → ${DELIVERY_STATUS_LABELS[data.status]}.`);
  }
  if (data.status === 'echec' && !data.failureReason) {
    return bad(res, 'Un motif d\'échec est obligatoire.');
  }
  const updated = applyDeliveryStatus(param(req, 'id'), data.status, {
    receiverName: data.receiverName ?? delivery.receiverName,
    comment: data.comment ?? delivery.comment,
    failureReason: data.failureReason ?? delivery.failureReason,
    ...(data.deliveredAt ? { deliveredAt: data.deliveredAt } : {}),
    ...(data.slot ? { slot: data.slot } : {}),
    ...(data.plannedDate ? { plannedDate: data.plannedDate } : {}),
    ...(data.driverId !== undefined ? { driverId: data.driverId } : {}),
  });
  audit(req.user!.id, 'status', 'deliveries', param(req, 'id'), `${delivery.status} → ${data.status}`);
  res.json(updated ? apiDelivery(param(req, 'id')) : null);
});

/* --------------------------------- routes --------------------------------- */

function apiRoute(id: string) {
  const route = get('routes', id);
  if (!route) return null;
  const driver = route.driverId ? one<Row>('SELECT * FROM employees WHERE id = ?', route.driverId) : undefined;
  const stops = q<Row>(
    `SELECT rs.*, d.number AS deliveryNumber, d.status AS deliveryStatus, d.address, d.slot, d.plannedDate,
            d.contact, d.phone, cos.name AS clientName, cos.city, cos.lat, cos.lng
     FROM route_stops rs
     JOIN deliveries d ON d.id = rs.deliveryId
     LEFT JOIN clients cos ON cos.id = d.clientId
     WHERE rs.routeId = ? ORDER BY rs.position`,
    id,
  );
  return {
    ...route,
    driverName: driver ? `${driver.firstName} ${driver.lastName}` : null,
    stops,
  };
}

api.get('/routes', requirePerm('routes', 'read'), (req, res) => {
  const date = str(req.query.date);
  const rows = q<Row>(
    `SELECT * FROM routes WHERE deletedAt IS NULL ${date ? 'AND date = ?' : ''} ORDER BY date DESC, createdAt DESC`,
    ...[date].filter(Boolean),
  );
  const employees = employeeMap();
  res.json(
    rows.map((row) => ({
      ...row,
      driverName: row.driverId
        ? `${employees.get(row.driverId)?.firstName ?? ''} ${employees.get(row.driverId)?.lastName ?? ''}`.trim()
        : null,
      stopsCount: q<Row>('SELECT COUNT(*) AS c FROM route_stops WHERE routeId = ?', row.id)[0]?.c ?? 0,
    })),
  );
});

api.post('/routes', requirePerm('routes', 'create'), (req, res) => {
  const data = body(
    z.object({
      name: optionalText,
      date: optionalDate,
      startAddress: optionalText,
      startLat: z.union([z.number(), z.string(), z.null()]).optional(),
      startLng: z.union([z.number(), z.string(), z.null()]).optional(),
      vehicle: optionalText,
      driverId: z.string().optional().nullable(),
      workStart: optionalText,
      workEnd: optionalText,
      status: z.enum(ROUTE_STATUSES).optional(),
      deliveryIds: z.array(z.string()).optional(),
    }),
    req,
    res,
  );
  if (!data) return;
  const id = uid();
  transaction(() => {
    insert('routes', {
      id,
      number: nextNumber('TRN', 'routes', 'number'),
      name: data.name ?? 'Nouvelle tournée',
      date: data.date ?? new Date().toISOString().slice(0, 10),
      startAddress: data.startAddress ?? setting('depotAddress', ''),
      startLat: routeCoord(data.startLat, setting<number | null>('depotLat', null)),
      startLng: routeCoord(data.startLng, setting<number | null>('depotLng', null)),
      vehicle: data.vehicle ?? null,
      driverId: data.driverId ?? null,
      workStart: data.workStart ?? '08:30',
      workEnd: data.workEnd ?? '17:30',
      status: data.status ?? 'brouillon',
      distanceKm: null,
      durationMin: null,
      optimizedAt: null,
      optimizationSource: null,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      version: 1,
      deletedAt: null,
    });
    (data.deliveryIds ?? []).forEach((deliveryId, index) => {
      insert('route_stops', { id: uid(), routeId: id, deliveryId, position: index, eta: null, distanceKm: null });
    });
  });
  audit(req.user!.id, 'create', 'routes', id, data.name ?? '');
  res.status(201).json(apiRoute(id));
});

api.get('/routes/:id', requirePerm('routes', 'read'), (req, res) => {
  const route = apiRoute(param(req, 'id'));
  if (!route) return bad(res, 'Tournée introuvable.', 404);
  res.json(route);
});

api.patch('/routes/:id', requirePerm('routes', 'update'), (req, res) => {
  const existing = get('routes', param(req, 'id'));
  if (!existing) return bad(res, 'Tournée introuvable.', 404);
  const data = body(
    z.object({
      name: optionalText,
      date: optionalDate,
      startAddress: optionalText,
      startLat: z.union([z.number(), z.string(), z.null()]).optional(),
      startLng: z.union([z.number(), z.string(), z.null()]).optional(),
      vehicle: optionalText,
      driverId: z.string().optional().nullable(),
      workStart: optionalText,
      workEnd: optionalText,
      status: z.enum(ROUTE_STATUSES).optional(),
    }),
    req,
    res,
  );
  if (!data) return;
  patch('routes', param(req, 'id'), {
    ...data,
    ...(data.startLat !== undefined && data.startLat !== null ? { startLat: num(data.startLat) } : {}),
    ...(data.startLng !== undefined && data.startLng !== null ? { startLng: num(data.startLng) } : {}),
  });
  audit(req.user!.id, 'update', 'routes', param(req, 'id'), Object.keys(data).join(', '));
  res.json(apiRoute(param(req, 'id')));
});

api.delete('/routes/:id', requirePerm('routes', 'delete'), (req, res) => {
  const existing = get('routes', param(req, 'id'));
  if (!existing) return bad(res, 'Tournée introuvable.', 404);
  softDelete('routes', param(req, 'id'));
  audit(req.user!.id, 'delete', 'routes', param(req, 'id'), existing.number);
  res.json({ ok: true });
});

api.post('/routes/:id/stops', requirePerm('routes', 'update'), (req, res) => {
  const route = get('routes', param(req, 'id'));
  if (!route) return bad(res, 'Tournée introuvable.', 404);
  const data = body(z.object({ deliveryId: z.string().min(1) }), req, res);
  if (!data) return;
  const delivery = get('deliveries', data.deliveryId);
  if (!delivery) return bad(res, 'Livraison introuvable.', 404);
  const count = q<Row>('SELECT COUNT(*) AS c FROM route_stops WHERE routeId = ?', param(req, 'id'))[0]?.c ?? 0;
  insert('route_stops', { id: uid(), routeId: param(req, 'id'), deliveryId: data.deliveryId, position: count, eta: null, distanceKm: null });
  res.json(apiRoute(param(req, 'id')));
});

api.patch('/routes/:id/stops', requirePerm('routes', 'update'), (req, res) => {
  const route = get('routes', param(req, 'id'));
  if (!route) return bad(res, 'Tournée introuvable.', 404);
  const data = body(z.object({ stopIds: z.array(z.string()) }), req, res);
  if (!data) return;
  transaction(() => {
    data.stopIds.forEach((stopId, index) => {
      run('UPDATE route_stops SET position = ? WHERE id = ? AND routeId = ?', index, stopId, param(req, 'id'));
    });
  });
  audit(req.user!.id, 'reorder', 'routes', param(req, 'id'), `Nouvel ordre : ${data.stopIds.length} arrêt(s)`);
  res.json(apiRoute(param(req, 'id')));
});

api.delete('/routes/:id/stops/:stopId', requirePerm('routes', 'update'), (req, res) => {
  run('DELETE FROM route_stops WHERE id = ? AND routeId = ?', param(req, 'stopId'), param(req, 'id'));
  res.json(apiRoute(param(req, 'id')));
});

/** Optimisation réelle via OSRM + modèle de trafic horaire (gratuit). */
api.post('/routes/:id/optimize', requirePerm('routes', 'update'), async (req, res) => {
  const route = get('routes', param(req, 'id'));
  if (!route) return bad(res, 'Tournée introuvable.', 404);
  const stops = q<Row>(
    `SELECT rs.*, c.lat, c.lng, d.number FROM route_stops rs
     JOIN deliveries d ON d.id = rs.deliveryId
     LEFT JOIN clients c ON c.id = d.clientId
     WHERE rs.routeId = ? ORDER BY rs.position`,
    param(req, 'id'),
  );
  if (stops.length === 0) return bad(res, 'Ajoutez au moins un arrêt avant d\'optimiser.');
  const missing = stops.filter((s) => s.lat === null || s.lng === null);
  if (missing.length > 0) {
    return bad(
      res,
      `Coordonnées GPS manquantes pour : ${missing.map((s) => s.number ?? s.deliveryId).join(', ')}. Utilisez « Géocoder les adresses » dans Clients, ou saisissez latitude et longitude.`,
      422,
    );
  }
  const depotLat = setting<number | null>('depotLat', null);
  const depotLng = setting<number | null>('depotLng', null);
  const startLat =
    route.startLat === null || route.startLat === undefined ? (depotLat === null ? null : Number(depotLat)) : Number(route.startLat);
  const startLng =
    route.startLng === null || route.startLng === undefined ? (depotLng === null ? null : Number(depotLng)) : Number(route.startLng);
  if (startLat === null || startLng === null || !Number.isFinite(startLat) || !Number.isFinite(startLng)) {
    return bad(
      res,
      "Point de départ introuvable : renseignez le dépôt (adresse, latitude, longitude) dans les paramètres, ou l'adresse de départ de la tournée.",
      422,
    );
  }

  try {
    const result = await optimizeRoute({
      start: { lat: startLat, lng: startLng },
      stops: stops.map((stop) => ({ lat: Number(stop.lat), lng: Number(stop.lng) })),
      vehicle: route.vehicle ?? String(setting('defaultVehicle', 'voiture')),
      profile: String(setting('trafficProfile', 'mixte')),
      peak: Number(setting('trafficPeakFactor', 1.4)),
      workStart: route.workStart ?? String(setting('workStart', '08:30')),
      serviceMinutes: Number(setting('deliverySlotMinutes', 30)),
    });
    const ordered = result.order.map((index) => stops[index]);
    transaction(() => {
      ordered.forEach((stop, index) => {
        const leg = result.legs[index];
        run(
          'UPDATE route_stops SET position = ?, eta = ?, distanceKm = ? WHERE id = ?',
          index,
          leg?.eta ?? null,
          leg?.distanceKm ?? null,
          stop.id,
        );
      });
      patch('routes', param(req, 'id'), {
        distanceKm: result.distanceKm,
        durationMin: result.durationMin,
        optimizedAt: nowIso(),
        optimizationSource: result.source,
      });
    });
    audit(
      req.user!.id,
      'optimize',
      'routes',
      param(req, 'id'),
      `${result.distanceKm} km / ${result.durationMin} min — ${result.source}`,
    );
    res.json({
      route: apiRoute(param(req, 'id')),
      service: result.source,
      distanceKm: result.distanceKm,
      durationMin: result.durationMin,
      vehicle: result.vehicle,
      traffic: { profile: result.trafficProfile, peak: result.peak, incidents: result.incidents },
      legs: result.legs,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Erreur inconnue';
    return bad(
      res,
      `Impossible d'optimiser la tournée : ${message} Aucune optimisation n'a été appliquée — vous pouvez réordonner les arrêts manuellement.`,
      502,
    );
  }
});

/* ---------------------------------- tasks --------------------------------- */

function apiTask(row: Row, employees?: Map<string, Row>): Row {
  const map = employees ?? employeeMap();
  const assignee = row.assigneeId ? map.get(row.assigneeId) : undefined;
  const collaborators = q<Row>('SELECT employeeId FROM task_collaborators WHERE taskId = ?', row.id).map((c) => {
    const emp = map.get(c.employeeId);
    return {
      id: c.employeeId,
      name: emp ? `${emp.firstName} ${emp.lastName}` : '—',
      initials: emp ? initialsOf(`${emp.firstName} ${emp.lastName}`) : '—',
    };
  });
  return {
    ...row,
    assigneeName: assignee ? `${assignee.firstName} ${assignee.lastName}` : null,
    assigneeInitials: assignee ? initialsOf(`${assignee.firstName} ${assignee.lastName}`) : null,
    collaborators,
  };
}

api.get('/tasks', requirePerm('tasks', 'read'), (req, res) => {
  const view = str(req.query.view) ?? 'all';
  const search = str(req.query.search);
  const status = str(req.query.status);
  const assigneeId = str(req.query.assigneeId);
  const category = str(req.query.category);
  const from = str(req.query.from);
  const to = str(req.query.to);

  let rows = q<Row>(
    `SELECT * FROM tasks WHERE deletedAt IS NULL
      ${status ? 'AND status = ?' : ''}
      ${assigneeId ? 'AND assigneeId = ?' : ''}
      ${category ? 'AND category = ?' : ''}
      ${from ? 'AND dueDate >= ?' : ''}
      ${to ? 'AND dueDate <= ?' : ''}
     ORDER BY position, dueDate IS NULL, dueDate, createdAt DESC`,
    ...[status, assigneeId, category, from, to].filter(Boolean),
  );

  if (view === 'mine') {
    rows = rows.filter((row) => row.assigneeId === req.user!.employeeId);
  }

  const employees = employeeMap();
  const enriched = rows.map((row) => apiTask(row, employees));
  const filtered = search
    ? enriched.filter((row) =>
        `${row.title} ${row.description ?? ''} ${row.category ?? ''} ${row.assigneeName ?? ''}`
          .toLowerCase()
          .includes(search.toLowerCase()),
      )
    : enriched;
  const thresholds = {
    yellow: Number(setting('taskThresholdYellowDays', 7)),
    orange: Number(setting('taskThresholdOrangeDays', 3)),
  };
  res.json(
    filtered.map((row) => ({
      ...row,
      deadlineState: deadlineState(row.dueDate, row.status, thresholds.yellow, thresholds.orange),
    })),
  );
});

const taskSchema = z.object({
  title: z.string().trim().min(1, 'Titre requis'),
  description: optionalText,
  assigneeId: z.string().optional().nullable(),
  collaboratorIds: z.array(z.string()).optional(),
  dueDate: optionalDate,
  priority: z.enum(TASK_PRIORITIES).optional(),
  status: z.enum(TASK_STATUSES).optional(),
  category: optionalText,
});

function writeCollaborators(taskId: string, ids: string[] | undefined) {
  if (!ids) return;
  run('DELETE FROM task_collaborators WHERE taskId = ?', taskId);
  for (const employeeId of ids) insert('task_collaborators', { taskId, employeeId });
}

function logTaskChange(taskId: string, actorId: string, field: string, oldValue: unknown, newValue: unknown) {
  if (String(oldValue ?? '') === String(newValue ?? '')) return;
  insert('task_history', {
    id: uid(),
    taskId,
    actorId,
    field,
    oldValue: oldValue === null || oldValue === undefined ? null : String(oldValue),
    newValue: newValue === null || newValue === undefined ? null : String(newValue),
    createdAt: nowIso(),
  });
}

api.post('/tasks', requirePerm('tasks', 'create'), (req, res) => {
  const data = body(taskSchema, req, res);
  if (!data) return;
  const id = uid();
  const lastPosition = Number(
    q<Row>('SELECT COALESCE(MAX(position), 0) AS p FROM tasks WHERE deletedAt IS NULL')[0]?.p ?? 0,
  );
  transaction(() => {
    insert('tasks', {
      id,
      title: data.title,
      description: data.description ?? null,
      assigneeId: data.assigneeId ?? null,
      dueDate: data.dueDate ?? null,
      priority: data.priority ?? 'normale',
      status: data.status ?? 'a_faire',
      category: data.category ?? null,
      createdBy: req.user!.id,
      completedAt: null,
      position: lastPosition + 1,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      version: 1,
      deletedAt: null,
    });
    writeCollaborators(id, data.collaboratorIds ?? []);
  });
  audit(req.user!.id, 'create', 'tasks', id, data.title);
  if (data.assigneeId) {
    const owner = one<Row>('SELECT id FROM users WHERE employeeId = ? AND deletedAt IS NULL', data.assigneeId);
    if (owner) {
      notify({
        userId: owner.id,
        type: 'task_assigned',
        title: 'Nouvelle tâche assignée',
        body: data.title,
        link: `/taches?task=${id}`,
        dedupeKey: `task-assigned:${id}`,
      });
    }
  }
  res.status(201).json(apiTask(get('tasks', id)!));
});

/** Réordonnancement manuel des tâches (glisser-déposer). */
api.patch('/tasks/reorder', requirePerm('tasks', 'update'), (req, res) => {
  const data = body(z.object({ ids: z.array(z.string().min(1)).min(1) }), req, res);
  if (!data) return;
  transaction(() => {
    data.ids.forEach((id, index) => {
      run('UPDATE tasks SET position = ?, updatedAt = ?, version = version + 1 WHERE id = ?', index + 1, nowIso(), id);
    });
  });
  audit(req.user!.id, 'reorder', 'tasks', null, `${data.ids.length} tâche(s) réordonnée(s)`);
  res.json({ ok: true, count: data.ids.length });
});

api.get('/tasks/meta', requireAuth, (_req, res) => {
  res.json({
    categories: q<Row>('SELECT DISTINCT category FROM tasks WHERE deletedAt IS NULL AND category IS NOT NULL ORDER BY category').map((r) => r.category),
    thresholds: {
      yellow: Number(setting('taskThresholdYellowDays', 7)),
      orange: Number(setting('taskThresholdOrangeDays', 3)),
    },
  });
});

api.get('/tasks/:id', requirePerm('tasks', 'read'), (req, res) => {
  const task = get('tasks', param(req, 'id'));
  if (!task) return bad(res, 'Tâche introuvable.', 404);
  const employees = employeeMap();
  res.json({
    ...apiTask(task, employees),
    comments: q<Row>('SELECT * FROM task_comments WHERE taskId = ? ORDER BY createdAt', param(req, 'id')).map((comment) => {
      const author = comment.authorId ? one<Row>('SELECT name FROM users WHERE id = ?', comment.authorId) : undefined;
      return { ...comment, authorName: author?.name ?? 'Système', authorInitials: author ? initialsOf(author.name) : 'SY' };
    }),
    history: q<Row>('SELECT * FROM task_history WHERE taskId = ? ORDER BY createdAt DESC', param(req, 'id')).map((entry) => {
      const actor = entry.actorId ? one<Row>('SELECT name FROM users WHERE id = ?', entry.actorId) : undefined;
      return { ...entry, actorName: actor?.name ?? 'Système' };
    }),
  });
});

api.patch('/tasks/:id', requirePerm('tasks', 'update'), (req, res) => {
  const existing = get('tasks', param(req, 'id'));
  if (!existing) return bad(res, 'Tâche introuvable.', 404);
  const data = body(taskSchema.partial(), req, res);
  if (!data) return;
  transaction(() => {
    const fields: Row = {};
    for (const key of ['title', 'description', 'assigneeId', 'dueDate', 'priority', 'status', 'category'] as const) {
      if (data[key] !== undefined) fields[key] = data[key];
    }
    if (data.status) fields.completedAt = data.status === 'terminee' ? nowIso() : null;
    patch('tasks', param(req, 'id'), fields);
    writeCollaborators(param(req, 'id'), data.collaboratorIds);
    for (const [key, value] of Object.entries(fields)) logTaskChange(param(req, 'id'), req.user!.id, key, existing[key], value);
  });
  audit(req.user!.id, 'update', 'tasks', param(req, 'id'), Object.keys(data).join(', '));
  res.json(apiTask(get('tasks', param(req, 'id'))!));
});

api.post('/tasks/:id/status', requirePerm('tasks', 'update'), (req, res) => {
  const existing = get('tasks', param(req, 'id'));
  if (!existing) return bad(res, 'Tâche introuvable.', 404);
  const data = body(z.object({ status: z.enum(TASK_STATUSES) }), req, res);
  if (!data) return;
  patch('tasks', param(req, 'id'), {
    status: data.status,
    completedAt: data.status === 'terminee' ? nowIso() : null,
  });
  logTaskChange(param(req, 'id'), req.user!.id, 'status', existing.status, data.status);
  audit(req.user!.id, 'status', 'tasks', param(req, 'id'), `${existing.status} → ${data.status}`);
  res.json(apiTask(get('tasks', param(req, 'id'))!));
});

api.delete('/tasks/:id', requirePerm('tasks', 'delete'), (req, res) => {
  const existing = get('tasks', param(req, 'id'));
  if (!existing) return bad(res, 'Tâche introuvable.', 404);
  softDelete('tasks', param(req, 'id'));
  audit(req.user!.id, 'delete', 'tasks', param(req, 'id'), existing.title);
  res.json({ ok: true });
});

api.post('/tasks/:id/comments', requirePerm('tasks', 'read'), (req, res) => {
  const task = get('tasks', param(req, 'id'));
  if (!task) return bad(res, 'Tâche introuvable.', 404);
  const data = body(z.object({ body: z.string().trim().min(1, 'Commentaire vide') }), req, res);
  if (!data) return;
  insert('task_comments', { id: uid(), taskId: param(req, 'id'), authorId: req.user!.id, body: data.body, createdAt: nowIso() });
  audit(req.user!.id, 'comment', 'tasks', param(req, 'id'), null);
  res.status(201).json(apiTask(get('tasks', param(req, 'id'))!));
});

/* -------------------------------- dashboard ------------------------------- */

api.get('/dashboard', requirePerm('dashboard', 'read'), (req, res) => {
  sweepNotifications();
  res.json(dashboardData(req.user!.id));
});

api.get('/automations', requirePerm('dashboard', 'read'), (_req, res) => {
  res.json(q<Row>('SELECT * FROM automation_log ORDER BY createdAt DESC LIMIT 60'));
});

api.get('/activity', requireAuth, (_req, res) => {
  res.json(recentActivity(30));
});

/* ------------------------------ notifications ----------------------------- */

api.get('/notifications', requireAuth, (req, res) => {
  sweepNotifications();
  const rows = q<Row>('SELECT * FROM notifications WHERE userId = ? ORDER BY createdAt DESC LIMIT 60', req.user!.id);
  res.json({
    unread: rows.filter((row) => !row.readAt).length,
    items: rows,
  });
});

api.post('/notifications/read-all', requireAuth, (req, res) => {
  run('UPDATE notifications SET readAt = ? WHERE userId = ? AND readAt IS NULL', nowIso(), req.user!.id);
  res.json({ ok: true });
});

api.post('/notifications/:id/read', requireAuth, (req, res) => {
  run('UPDATE notifications SET readAt = ? WHERE id = ? AND userId = ?', nowIso(), param(req, 'id'), req.user!.id);
  res.json({ ok: true });
});

api.delete('/notifications/:id', requireAuth, (req, res) => {
  run('DELETE FROM notifications WHERE id = ? AND userId = ?', param(req, 'id'), req.user!.id);
  res.json({ ok: true });
});

/* --------------------------------- search --------------------------------- */

api.get('/search', requireAuth, (req, res) => {
  const term = str(req.query.q);
  if (!term || term.length < 2) return res.json({ groups: [] });
  const like = `%${term.toLowerCase()}%`;
  const groups: { label: string; link: string; items: { id: string; title: string; subtitle: string; link: string }[] }[] = [];

  if (can(req.perms, 'clients', 'read')) {
    const rows = q<Row>(
      `SELECT * FROM clients WHERE deletedAt IS NULL AND (lower(name) LIKE ? OR lower(code) LIKE ? OR lower(city) LIKE ?) LIMIT 5`,
      like,
      like,
      like,
    );
    if (rows.length) {
      groups.push({
        label: 'Clients',
        link: '/clients',
        items: rows.map((row) => ({ id: row.id, title: row.name, subtitle: `${row.code} · ${row.city ?? ''}`, link: `/clients?id=${row.id}` })),
      });
    }
  }
  if (can(req.perms, 'orders', 'read')) {
    const rows = q<Row>(
      `SELECT o.*, c.name AS clientName FROM orders o LEFT JOIN clients c ON c.id = o.clientId
       WHERE o.deletedAt IS NULL AND (lower(o.number) LIKE ? OR lower(c.name) LIKE ?) LIMIT 5`,
      like,
      like,
    );
    if (rows.length) {
      groups.push({
        label: 'Commandes',
        link: '/commandes',
        items: rows.map((row) => ({
          id: row.id,
          title: `${row.number} — ${row.clientName ?? ''}`,
          subtitle: `${ORDER_STATUS_LABELS[row.status] ?? row.status} · ${row.totalTtc} TTC`,
          link: `/commandes?order=${row.id}`,
        })),
      });
    }
  }
  if (can(req.perms, 'quotes', 'read')) {
    const rows = q<Row>(
      `SELECT qt.*, c.name AS clientName FROM quotes qt LEFT JOIN clients c ON c.id = qt.clientId
       WHERE qt.deletedAt IS NULL AND (lower(qt.number) LIKE ? OR lower(c.name) LIKE ?) LIMIT 5`,
      like,
      like,
    );
    if (rows.length) {
      groups.push({
        label: 'Devis',
        link: '/devis',
        items: rows.map((row) => ({ id: row.id, title: `${row.number} — ${row.clientName ?? ''}`, subtitle: row.status, link: `/devis?quote=${row.id}` })),
      });
    }
  }
  if (can(req.perms, 'deliveries', 'read')) {
    const rows = q<Row>(
      `SELECT d.*, c.name AS clientName FROM deliveries d LEFT JOIN clients c ON c.id = d.clientId
       WHERE d.deletedAt IS NULL AND (lower(d.number) LIKE ? OR lower(c.name) LIKE ?) LIMIT 5`,
      like,
      like,
    );
    if (rows.length) {
      groups.push({
        label: 'Livraisons',
        link: '/livraisons',
        items: rows.map((row) => ({ id: row.id, title: `${row.number} — ${row.clientName ?? ''}`, subtitle: DELIVERY_STATUS_LABELS[row.status] ?? row.status, link: `/livraisons?delivery=${row.id}` })),
      });
    }
  }
  if (can(req.perms, 'tasks', 'read')) {
    const rows = q<Row>('SELECT * FROM tasks WHERE deletedAt IS NULL AND (lower(title) LIKE ? OR lower(description) LIKE ?) LIMIT 5', like, like);
    if (rows.length) {
      groups.push({
        label: 'Tâches',
        link: '/taches',
        items: rows.map((row) => ({ id: row.id, title: row.title, subtitle: row.category ?? '', link: `/taches?task=${row.id}` })),
      });
    }
  }
  if (can(req.perms, 'employees', 'read')) {
    const rows = q<Row>(
      `SELECT * FROM employees WHERE deletedAt IS NULL AND (lower(firstName) LIKE ? OR lower(lastName) LIKE ? OR lower(jobTitle) LIKE ?) LIMIT 5`,
      like,
      like,
      like,
    );
    if (rows.length) {
      groups.push({
        label: 'Personnel',
        link: '/personnel',
        items: rows.map((row) => ({ id: row.id, title: `${row.firstName} ${row.lastName}`, subtitle: row.jobTitle ?? '', link: `/personnel?id=${row.id}` })),
      });
    }
  }
  if (can(req.perms, 'products', 'read')) {
    const rows = q<Row>('SELECT * FROM products WHERE deletedAt IS NULL AND (lower(reference) LIKE ? OR lower(name) LIKE ?) LIMIT 5', like, like);
    if (rows.length) {
      groups.push({
        label: 'Produits',
        link: '/produits',
        items: rows.map((row) => ({ id: row.id, title: `${row.reference} — ${row.name}`, subtitle: `${row.price} ${setting('currency', 'MAD')} / ${row.unit}`, link: `/produits?product=${row.id}` })),
      });
    }
  }
  res.json({ groups });
});

/* ------------------------------- géographie ------------------------------- */

/** Géocodage d'une adresse libre (Nominatim / OpenStreetMap, sans clé). */
api.post('/geo/geocode', requireAuth, async (req, res) => {
  const data = body(z.object({ address: z.string().trim().min(4) }), req, res);
  if (!data) return;
  try {
    res.json(await geocodeAddress(data.address));
  } catch (error) {
    return bad(res, error instanceof Error ? error.message : 'Géocodage impossible.', 502);
  }
});

/** Détecte les coordonnées des clients qui ont une adresse mais pas encore de GPS. */
api.post('/clients/geocode', requirePerm('clients', 'update'), async (req, res) => {
  const limit = Math.min(30, Math.max(1, num((req.body ?? {}).limit, 12)));
  const rows = q<Row>(
    `SELECT id, name, address, city FROM clients
     WHERE deletedAt IS NULL AND (lat IS NULL OR lng IS NULL)
       AND ((address IS NOT NULL AND trim(address) != '') OR (city IS NOT NULL AND trim(city) != ''))
     ORDER BY name LIMIT ?`,
    limit,
  );
  if (rows.length === 0) return res.json({ results: [], failures: [], remaining: 0 });
  const queries = rows.map((row) => ({
    id: String(row.id),
    address: [row.address, row.city]
      .filter((value) => value && String(value).trim() !== '')
      .join(', '),
  }));
  const { results, failures } = await geocodeSequential(queries);
  for (const found of results) patch('clients', found.id, { lat: found.lat, lng: found.lng });
  const remaining = Number(
    one<Row>(
      `SELECT COUNT(*) AS c FROM clients WHERE deletedAt IS NULL AND (lat IS NULL OR lng IS NULL)
         AND ((address IS NOT NULL AND trim(address) != '') OR (city IS NOT NULL AND trim(city) != ''))`,
    )?.c ?? 0,
  );
  audit(req.user!.id, 'geocode', 'clients', null, `${results.length} adresse(s) géocodée(s), ${failures.length} échec(s)`);
  res.json({ results, failures, remaining });
});

/** Matrice des distances entre clients géolocalisés (OSRM réel, sinon vol d'oiseau annoncé). */
api.get('/geo/distances', requirePerm('clients', 'read'), async (_req, res) => {
  const rows = q<Row>(
    'SELECT id, code, name, city, lat, lng FROM clients WHERE deletedAt IS NULL AND lat IS NOT NULL AND lng IS NOT NULL ORDER BY name LIMIT 40',
  );
  if (rows.length < 2) {
    return bad(res, 'Au moins deux clients géolocalisés sont nécessaires. Lancez « Géocoder les adresses ».', 422);
  }
  const points = rows.map((row) => ({
    id: String(row.id),
    code: String(row.code),
    name: String(row.name),
    city: row.city ?? null,
    lat: Number(row.lat),
    lng: Number(row.lng),
  }));
  const haversine = points.map((a) => points.map((b) => Math.round(haversineKm(a, b) * 100) / 100));
  try {
    const table = await osrmTable(points.map((point) => ({ lat: point.lat, lng: point.lng })));
    res.json({
      points,
      haversineKm: haversine,
      distanceKm: table.distances.map((row) => row.map((value) => Math.round((value / 1000) * 100) / 100)),
      durationMin: table.durations.map((row) => row.map((value) => Math.round(value / 60))),
      source: `OSRM (${table.base})`,
    });
  } catch (error) {
    res.json({
      points,
      haversineKm: haversine,
      distanceKm: haversine,
      durationMin: null,
      source: `Distances à vol d'oiseau — OSRM indisponible (${error instanceof Error ? error.message : 'erreur'})`,
    });
  }
});

/* ---------------------------- imprévus / trafic ---------------------------- */

api.get('/traffic/incidents', requirePerm('routes', 'read'), (_req, res) => {
  res.json(q<Row>('SELECT * FROM traffic_incidents ORDER BY active DESC, createdAt DESC'));
});

api.get('/traffic/meta', requireAuth, (_req, res) => {
  res.json({
    vehicles: VEHICLES,
    profile: setting('trafficProfile', 'mixte'),
    peak: Number(setting('trafficPeakFactor', 1.4)),
  });
});

api.post('/traffic/incidents', requirePerm('routes', 'update'), (req, res) => {
  const data = body(
    z.object({
      label: z.string().trim().min(2, 'Libellé requis'),
      lat: z.union([z.number(), z.string()]),
      lng: z.union([z.number(), z.string()]),
      radiusM: z.union([z.number(), z.string()]).optional(),
      delayMin: z.union([z.number(), z.string()]).optional(),
      activeFrom: optionalText,
      activeTo: optionalText,
      active: z.boolean().optional(),
    }),
    req,
    res,
  );
  if (!data) return;
  const id = uid();
  insert('traffic_incidents', {
    id,
    label: data.label,
    lat: num(data.lat),
    lng: num(data.lng),
    radiusM: Math.max(50, num(data.radiusM, 400)),
    delayMin: Math.max(0, num(data.delayMin, 10)),
    activeFrom: data.activeFrom ?? null,
    activeTo: data.activeTo ?? null,
    active: data.active === false ? 0 : 1,
    createdAt: nowIso(),
    updatedAt: nowIso(),
  });
  audit(req.user!.id, 'create', 'traffic', id, data.label);
  res.status(201).json(one<Row>('SELECT * FROM traffic_incidents WHERE id = ?', id));
});

api.delete('/traffic/incidents/:id', requirePerm('routes', 'update'), (req, res) => {
  const existing = one<Row>('SELECT id FROM traffic_incidents WHERE id = ?', param(req, 'id'));
  if (!existing) return bad(res, 'Imprévu introuvable.', 404);
  run('DELETE FROM traffic_incidents WHERE id = ?', param(req, 'id'));
  audit(req.user!.id, 'delete', 'traffic', param(req, 'id'), null);
  res.json({ ok: true });
});

/* --------------------- Google Sheets comme base de données ------------------ */

api.get('/mirror/status', requireAuth, (_req, res) => {
  res.json({
    configured: mirrorConfigured(),
    enabled: mirrorEnabled(),
    lastMirrorAt: setting('lastMirrorAt', null),
  });
});

api.post('/mirror/push', requirePerm('sync', 'update'), async (req, res) => {
  try {
    const counts = await pushSnapshot();
    audit(req.user!.id, 'push', 'mirror', null, 'Miroir complet vers Google Sheets');
    res.json({ ok: true, counts });
  } catch (error) {
    return bad(res, `Envoi vers Google Sheets impossible : ${error instanceof Error ? error.message : 'erreur'}`, 502);
  }
});

api.post('/mirror/restore', requirePerm('sync', 'update'), async (req, res) => {
  if (req.body?.confirm !== true) {
    return bad(res, 'Restauration annulée : envoyez { "confirm": true } pour remplacer la base locale par la feuille.', 428);
  }
  try {
    const result = await restoreSnapshot();
    audit(req.user!.id, 'restore', 'mirror', null, `${result.total} enregistrement(s) restauré(s)`);
    res.json({ ok: true, ...result });
  } catch (error) {
    return bad(res, `Restauration depuis Google Sheets impossible : ${error instanceof Error ? error.message : 'erreur'}`, 502);
  }
});

/* -------------------------------- settings -------------------------------- */

api.get('/settings', requireAuth, (req, res) => {
  res.json(settingsPayload(can(req.perms, 'settings', 'read')));
});

api.patch('/settings', requirePerm('settings', 'update'), (req, res) => {
  const data = body(
    z.object({
      companyName: z.string().trim().min(1).optional(),
      companyLegalName: optionalText,
      companySlogan: optionalText,
      companyAddress: optionalText,
      companyCity: optionalText,
      companyPostalCode: optionalText,
      companyCountry: optionalText,
      companyPhone: optionalText,
      companyEmail: optionalText,
      companyWebsite: optionalText,
      companyTaxId: optionalText,
      companyRc: optionalText,
      invoiceFooter: optionalText,
      currency: z.string().trim().min(1).optional(),
      timezone: z.string().trim().optional(),
      workStart: z.string().trim().optional(),
      workEnd: z.string().trim().optional(),
      workDays: z.array(z.number().int().min(0).max(6)).optional(),
      defaultVehicle: z.string().trim().optional(),
      deliverySlotMinutes: z.union([z.number(), z.string()]).optional(),
      vehicles: z.array(z.string().trim().min(1)).optional(),
      taskThresholdYellowDays: z.union([z.number(), z.string()]).optional(),
      taskThresholdOrangeDays: z.union([z.number(), z.string()]).optional(),
      osrmBaseUrl: z.string().trim().optional(),
      geocodeBaseUrl: z.string().trim().optional(),
      trafficProfile: z.enum(['urbain', 'mixte', 'route']).optional(),
      trafficPeakFactor: z.union([z.number(), z.string()]).optional(),
      depotAddress: optionalText,
      depotLat: z.union([z.number(), z.string(), z.null()]).optional(),
      depotLng: z.union([z.number(), z.string(), z.null()]).optional(),
      syncAutoEnabled: z.boolean().optional(),
      syncIntervalMinutes: z.union([z.number(), z.string()]).optional(),
      sheetsMirrorEnabled: z.boolean().optional(),
    }),
    req,
    res,
  );
  if (!data) return;
  for (const [key, value] of Object.entries(data)) {
    if (value === undefined) continue;
    if (key === 'depotLat' || key === 'depotLng') {
      setSetting(key, value === null || value === '' ? null : num(value));
      continue;
    }
    if (
      ['taskThresholdYellowDays', 'taskThresholdOrangeDays', 'syncIntervalMinutes', 'deliverySlotMinutes', 'trafficPeakFactor'].includes(key)
    ) {
      setSetting(key, num(value));
    } else {
      setSetting(key, value);
    }
  }
  const yellow = Number(setting('taskThresholdYellowDays', 7));
  const orange = Number(setting('taskThresholdOrangeDays', 3));
  if (orange > yellow) setSetting('taskThresholdOrangeDays', yellow);
  audit(req.user!.id, 'update', 'settings', null, Object.keys(data).join(', '));
  res.json(settingsPayload(true));
});

api.get('/permissions', requireAuth, (req, res) => {
  if (!can(req.perms, 'settings', 'read')) return bad(res, 'Accès refusé.', 403);
  res.json({ roles: ROLES, modules: MODULES, actions: ACTIONS, matrix: allPermissions() });
});

function allPermissions() {
  const rows = q<Row>('SELECT * FROM permissions');
  const matrix: Record<string, Record<string, Record<string, boolean>>> = {};
  for (const row of rows) {
    matrix[row.role] ??= {};
    matrix[row.role][row.module] ??= {};
    matrix[row.role][row.module][row.action] = row.allowed === 1;
  }
  return matrix;
}

api.put('/permissions', requirePerm('settings', 'update'), (req, res) => {
  const data = body(
    z.object({
      role: z.string().min(1),
      module: z.string().min(1),
      action: z.string().min(1),
      allowed: z.boolean(),
    }),
    req,
    res,
  );
  if (!data) return;
  if (data.role === 'admin') return bad(res, 'Le rôle Administrateur conserve tous les droits.');
  if (!MODULES.includes(data.module as ModuleKey) || !ACTIONS.includes(data.action as ActionKey)) {
    return bad(res, 'Module ou action inconnue.');
  }
  run(
    'INSERT INTO permissions (role, module, action, allowed) VALUES (?, ?, ?, ?) ON CONFLICT(role, module, action) DO UPDATE SET allowed = excluded.allowed',
    data.role,
    data.module,
    data.action,
    data.allowed ? 1 : 0,
  );
  audit(req.user!.id, 'update', 'permissions', null, `${data.role}/${data.module}/${data.action} = ${data.allowed}`);
  res.json({ matrix: allPermissions() });
});

api.get('/prefs', requireAuth, (req, res) => {
  res.json(setting(`prefs:${req.user!.id}`, { moduleOrder: [], widgets: [], sidebarCollapsed: false }));
});

api.put('/prefs', requireAuth, (req, res) => {
  const data = body(
    z.object({
      moduleOrder: z.array(z.string()).optional(),
      widgets: z.array(z.any()).optional(),
      sidebarCollapsed: z.boolean().optional(),
    }),
    req,
    res,
  );
  if (!data) return;
  const current = setting<Row>(`prefs:${req.user!.id}`, { moduleOrder: [], widgets: [], sidebarCollapsed: false });
  setSetting(`prefs:${req.user!.id}`, { ...current, ...data });
  res.json(setting(`prefs:${req.user!.id}`, {}));
});

api.use((_req, res) => bad(res, 'Route API inconnue.', 404));
