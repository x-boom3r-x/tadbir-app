import { Router } from 'express';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  ROOT,
  get,
  insert,
  one,
  patch,
  q,
  run,
  setting,
  setSetting,
  transaction,
  uid,
  nowIso,
  type Row,
} from './db.ts';
import { audit, can, param, requireAuth, requirePerm } from './core.ts';
import { notifyRoles } from './domain.ts';
import { parseDelimited, toCsv } from './csv.ts';

type FieldType = 'text' | 'number' | 'version';

type SheetDef = {
  key: string;
  label: string;
  table: string;
  naturalKey?: string;
  fields: { key: string; type?: FieldType }[];
  afterImport?: (ids: string[]) => void;
};

const NUMERIC = new Set([
  'lat',
  'lng',
  'price',
  'vatRate',
  'quantity',
  'unitPrice',
  'discountPct',
  'totalHt',
  'totalVat',
  'totalTtc',
  'position',
  'distanceKm',
  'durationMin',
  'startLat',
  'startLng',
]);

const META_FIELDS = ['id', 'createdAt', 'updatedAt', 'version', 'deletedAt'] as const;

export const SHEETS: SheetDef[] = [
  {
    key: 'clients',
    label: 'Clients',
    table: 'clients',
    naturalKey: 'code',
    fields: [
      { key: 'code' },
      { key: 'name' },
      { key: 'address' },
      { key: 'city' },
      { key: 'area' },
      { key: 'lat' },
      { key: 'lng' },
      { key: 'phone' },
      { key: 'email' },
      { key: 'contactName' },
      { key: 'salesRepId' },
      { key: 'notes' },
    ],
  },
  {
    key: 'suppliers',
    label: 'Fournisseurs',
    table: 'suppliers',
    naturalKey: 'code',
    fields: [
      { key: 'code' },
      { key: 'name' },
      { key: 'address' },
      { key: 'city' },
      { key: 'area' },
      { key: 'phone' },
      { key: 'email' },
      { key: 'contactName' },
      { key: 'notes' },
    ],
  },
  {
    key: 'employees',
    label: 'Employés',
    table: 'employees',
    naturalKey: 'email',
    fields: [
      { key: 'firstName' },
      { key: 'lastName' },
      { key: 'email' },
      { key: 'phone' },
      { key: 'jobTitle' },
      { key: 'role' },
      { key: 'managerId' },
      { key: 'status' },
      { key: 'hireDate' },
      { key: 'address' },
    ],
  },
  {
    key: 'products',
    label: 'Produits',
    table: 'products',
    naturalKey: 'reference',
    fields: [
      { key: 'reference' },
      { key: 'name' },
      { key: 'unit' },
      { key: 'price' },
      { key: 'vatRate' },
      { key: 'description' },
    ],
  },
  {
    key: 'orders',
    label: 'Commandes',
    table: 'orders',
    naturalKey: 'number',
    fields: [
      { key: 'number' },
      { key: 'clientId' },
      { key: 'salesRepId' },
      { key: 'orderDate' },
      { key: 'expectedDate' },
      { key: 'deliveryAddress' },
      { key: 'notes' },
      { key: 'status' },
      { key: 'totalHt' },
      { key: 'totalVat' },
      { key: 'totalTtc' },
      { key: 'validatedAt' },
    ],
  },
  {
    key: 'order_lines',
    label: 'Lignes de commandes',
    table: 'order_lines',
    fields: [
      { key: 'orderId' },
      { key: 'position' },
      { key: 'productId' },
      { key: 'reference' },
      { key: 'label' },
      { key: 'unit' },
      { key: 'quantity' },
      { key: 'unitPrice' },
      { key: 'discountPct' },
      { key: 'vatRate' },
    ],
    afterImport: (ids) => {
      for (const id of ids) recomputeTotals('order_lines', 'orderId', 'orders', id);
    },
  },
  {
    key: 'quotes',
    label: 'Devis',
    table: 'quotes',
    naturalKey: 'number',
    fields: [
      { key: 'number' },
      { key: 'clientId' },
      { key: 'salesRepId' },
      { key: 'quoteDate' },
      { key: 'validUntil' },
      { key: 'terms' },
      { key: 'notes' },
      { key: 'status' },
      { key: 'totalHt' },
      { key: 'totalVat' },
      { key: 'totalTtc' },
      { key: 'convertedOrderId' },
    ],
  },
  {
    key: 'quote_lines',
    label: 'Lignes de devis',
    table: 'quote_lines',
    fields: [
      { key: 'quoteId' },
      { key: 'position' },
      { key: 'productId' },
      { key: 'reference' },
      { key: 'label' },
      { key: 'unit' },
      { key: 'quantity' },
      { key: 'unitPrice' },
      { key: 'discountPct' },
      { key: 'vatRate' },
    ],
    afterImport: (ids) => {
      for (const id of ids) recomputeTotals('quote_lines', 'quoteId', 'quotes', id);
    },
  },
  {
    key: 'deliveries',
    label: 'Livraisons',
    table: 'deliveries',
    naturalKey: 'number',
    fields: [
      { key: 'number' },
      { key: 'orderId' },
      { key: 'clientId' },
      { key: 'address' },
      { key: 'contact' },
      { key: 'phone' },
      { key: 'plannedDate' },
      { key: 'slot' },
      { key: 'driverId' },
      { key: 'vehicle' },
      { key: 'instructions' },
      { key: 'status' },
      { key: 'deliveredAt' },
      { key: 'receiverName' },
      { key: 'comment' },
      { key: 'failureReason' },
      { key: 'position' },
    ],
  },
  {
    key: 'routes',
    label: 'Tournées',
    table: 'routes',
    naturalKey: 'number',
    fields: [
      { key: 'number' },
      { key: 'name' },
      { key: 'date' },
      { key: 'startAddress' },
      { key: 'startLat' },
      { key: 'startLng' },
      { key: 'vehicle' },
      { key: 'driverId' },
      { key: 'workStart' },
      { key: 'workEnd' },
      { key: 'status' },
      { key: 'distanceKm' },
      { key: 'durationMin' },
      { key: 'optimizedAt' },
      { key: 'optimizationSource' },
    ],
  },
  {
    key: 'tasks',
    label: 'Tâches',
    table: 'tasks',
    naturalKey: 'title',
    fields: [
      { key: 'title' },
      { key: 'description' },
      { key: 'assigneeId' },
      { key: 'dueDate' },
      { key: 'priority' },
      { key: 'status' },
      { key: 'category' },
      { key: 'createdBy' },
      { key: 'completedAt' },
      { key: 'position' },
    ],
  },
  {
    key: 'route_stops',
    label: 'Arrêts de tournées',
    table: 'route_stops',
    fields: [
      { key: 'routeId' },
      { key: 'deliveryId' },
      { key: 'position' },
      { key: 'eta' },
      { key: 'distanceKm' },
    ],
  },
  {
    key: 'delivery_lines',
    label: 'Lignes de livraisons',
    table: 'delivery_lines',
    fields: [
      { key: 'deliveryId' },
      { key: 'orderLineId' },
      { key: 'label' },
      { key: 'unit' },
      { key: 'quantity' },
    ],
  },
];

export function sheetByKey(key: string) {
  return SHEETS.find((sheet) => sheet.key === key);
}

export function sheetColumns(sheet: SheetDef) {
  return [...META_FIELDS, ...sheet.fields.map((field) => field.key)];
}

/** Colonnes réellement présentes en base (les tables de lignes n'ont pas de méta-données). */
function tableColumnsOf(table: string): Set<string> {
  const rows = q<{ name: string }>('SELECT name FROM pragma_table_info(?)', table);
  return new Set(rows.map((row) => String(row.name)));
}

function liveWhere(table: string): string {
  return tableColumnsOf(table).has('deletedAt') ? 'WHERE deletedAt IS NULL' : '';
}

function orderClause(table: string): string {
  const columns = tableColumnsOf(table);
  return columns.has('createdAt') ? 'ORDER BY createdAt, rowid' : 'ORDER BY rowid';
}

function recomputeTotals(lineTable: string, parentKey: string, parentTable: string, parentId: string) {
  const lines = q<Row>(`SELECT * FROM ${lineTable} WHERE ${parentKey} = ?`, parentId);
  let ht = 0;
  let vat = 0;
  for (const line of lines) {
    const net = Number(line.quantity) * Number(line.unitPrice) * (1 - Number(line.discountPct) / 100);
    ht += net;
    vat += net * (Number(line.vatRate) / 100);
  }
  const round = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;
  run(
    `UPDATE ${parentTable} SET totalHt = ?, totalVat = ?, totalTtc = ?, updatedAt = ? WHERE id = ?`,
    round(ht),
    round(vat),
    round(ht + vat),
    nowIso(),
    parentId,
  );
}

export function exportSheetCsv(sheet: SheetDef, includeDeleted = true) {
  const columns = sheetColumns(sheet);
  const present = tableColumnsOf(sheet.table);
  const where = includeDeleted || !present.has('deletedAt') ? '' : 'WHERE deletedAt IS NULL';
  const rows = q<Row>(`SELECT * FROM ${sheet.table} ${where} ${orderClause(sheet.table)}`);
  const serialized = rows.map((row) => {
    const out: Record<string, unknown> = {};
    for (const column of columns) out[column] = row[column] ?? '';
    return out;
  });
  return { csv: toCsv(columns as unknown as string[], serialized), count: rows.length };
}

export type ImportResult = {
  entity: string;
  readCount: number;
  writtenCount: number;
  skippedCount: number;
  conflicts: { id: string; reason: string; row: number }[];
  errors: string[];
};

function coerce(field: string, raw: string) {
  if (raw === undefined) return undefined;
  if (raw === '') return null;
  if (field === 'version') {
    const value = Number(raw);
    return Number.isFinite(value) ? value : 1;
  }
  if (NUMERIC.has(field)) {
    const value = Number(String(raw).replace(',', '.'));
    return Number.isFinite(value) ? value : null;
  }
  return raw;
}

/** Import par enregistrement : correspondance par id (ou clé naturelle) et contrôle de version. */
export function importSheetCsv(sheet: SheetDef, csvText: string): ImportResult {
  const { rows } = parseDelimited(csvText);
  const present = tableColumnsOf(sheet.table);
  const meta: Row = {};
  for (const column of ['createdAt', 'updatedAt', 'version', 'deletedAt']) {
    if (present.has(column)) meta[column] = true;
  }
  const result: ImportResult = {
    entity: sheet.key,
    readCount: rows.length,
    writtenCount: 0,
    skippedCount: 0,
    conflicts: [],
    errors: [],
  };
  const touched: string[] = [];

  transaction(() => {
    rows.forEach((row, index) => {
      try {
        const incomingId = (row.id ?? '').trim();
        const versionRaw = (row.version ?? '').trim();
        let existing: Row | undefined;
        if (incomingId) existing = one<Row>(`SELECT * FROM ${sheet.table} WHERE id = ?`, incomingId);
        if (!existing && sheet.naturalKey) {
          const natural = (row[sheet.naturalKey] ?? '').trim();
          if (natural) {
            existing = one<Row>(
              `SELECT * FROM ${sheet.table} WHERE ${sheet.naturalKey} = ? AND deletedAt IS NULL`,
              natural,
            );
          }
        }

        const data: Row = {};
        for (const field of sheet.fields) {
          const value = coerce(field.key, row[field.key]);
          if (value !== undefined) data[field.key] = value;
        }

        if (!existing) {
          const natural = sheet.naturalKey ? (row[sheet.naturalKey] ?? '').trim() : '';
          if (!natural && !incomingId && sheet.fields.length > 0) {
            // Pas d'identifiant ni de clé naturelle : on refuse pour éviter les doublons.
            const hasContent = Object.values(data).some((value) => value !== null && value !== '');
            if (!hasContent) {
              result.skippedCount++;
              return;
            }
          }
          const id = incomingId || uid();
          if (incomingId && one(`SELECT id FROM ${sheet.table} WHERE id = ?`, incomingId)) {
            result.skippedCount++;
            return;
          }
          insert(sheet.table, {
            ...data,
            id,
            ...(meta.createdAt ? { createdAt: (row.createdAt || '').trim() || nowIso() } : {}),
            ...(meta.updatedAt ? { updatedAt: nowIso() } : {}),
            ...(meta.version ? { version: Number(versionRaw) || 1 } : {}),
            ...(meta.deletedAt ? { deletedAt: (row.deletedAt ?? '').trim() || null } : {}),
          });
          result.writtenCount++;
          touched.push(id);
          return;
        }

        // Enregistrement existant : contrôle de version avant écriture
        const incomingVersion = Number(versionRaw);
        if (meta.version && (!Number.isFinite(incomingVersion) || incomingVersion <= 0)) {
          result.conflicts.push({
            id: existing.id,
            reason: 'Version absente : import refusé pour cet enregistrement.',
            row: index + 2,
          });
          return;
        }
        if (meta.version && incomingVersion < Number(existing.version)) {
          result.conflicts.push({
            id: existing.id,
            reason: `Version importée (${incomingVersion}) plus ancienne que la version locale (${existing.version}).`,
            row: index + 2,
          });
          return;
        }
        const differences = sheet.fields.filter((field) => {
          const incoming = data[field.key];
          if (incoming === undefined) return false;
          const current = existing![field.key];
          return String(incoming ?? '') !== String(current ?? '');
        });
        const sameVersion = !meta.version || incomingVersion === Number(existing.version);
        if (sameVersion && differences.length > 0) {
          result.conflicts.push({
            id: existing.id,
            reason: `Modification concurrente à version identique (${incomingVersion}) sur : ${differences
              .map((field) => field.key)
              .join(', ')}.`,
            row: index + 2,
          });
          return;
        }
        if (differences.length === 0) {
          result.skippedCount++;
          return;
        }
        const changes: Row = { ...data };
        if (meta.updatedAt) changes.updatedAt = nowIso();
        patch(sheet.table, existing.id, changes);
        if (meta.version) {
          run(`UPDATE ${sheet.table} SET version = ? WHERE id = ?`, incomingVersion + 1, existing.id);
        }
        result.writtenCount++;
        touched.push(existing.id);
      } catch (error) {
        result.errors.push(`Ligne ${index + 2} : ${error instanceof Error ? error.message : 'erreur inconnue'}`);
      }
    });
  });

  if (sheet.afterImport && touched.length > 0) sheet.afterImport(touched);
  return result;
}

export function recordJournal(
  direction: 'import' | 'export' | 'push' | 'pull',
  entity: string,
  mode: string,
  result: ImportResult | { writtenCount: number; readCount: number },
  status: string,
  message?: string,
) {
  const id = uid();
  insert('sync_journal', {
    id,
    at: nowIso(),
    direction,
    entity,
    mode,
    status,
    readCount: result.readCount ?? 0,
    writtenCount: result.writtenCount ?? 0,
    conflictCount: 'conflicts' in result ? result.conflicts.length : 0,
    errorCount: 'errors' in result ? result.errors.length : 0,
    message: message ?? null,
  });
  return id;
}

export const sync = Router();

sync.get('/sheets', requireAuth, (req, res) => {
  if (!can(req.perms, 'sync', 'read')) return res.status(403).json({ error: 'Accès refusé.' });
  res.json({
    sheets: SHEETS.map((sheet) => ({
      key: sheet.key,
      label: sheet.label,
      columns: sheetColumns(sheet),
      count: q<Row>(`SELECT COUNT(*) AS c FROM ${sheet.table} ${liveWhere(sheet.table)}`)[0]?.c ?? 0,
    })),
    connector: {
      configured: Boolean(setting('sheetsConnectorUrl', '')),
      url: setting('sheetsConnectorUrl', ''),
      tokenMasked: setting('sheetsConnectorToken', '') ? '••••••••' : '',
      autoEnabled: Boolean(setting('syncAutoEnabled', false)),
      intervalMinutes: Number(setting('syncIntervalMinutes', 30)),
      lastSyncAt: setting('lastSyncAt', null),
    },
  });
});

sync.get('/export/:sheet', requireAuth, (req, res) => {
  if (!can(req.perms, 'sync', 'read')) return res.status(403).json({ error: 'Accès refusé.' });
  const sheet = sheetByKey(param(req, 'sheet'));
  if (!sheet) return res.status(404).json({ error: 'Feuille inconnue.' });
  const { csv, count } = exportSheetCsv(sheet);
  recordJournal('export', sheet.key, 'csv', { readCount: count, writtenCount: count }, 'succes', 'Export CSV');
  audit(req.user?.id, 'export', 'sync', sheet.key, `${count} enregistrement(s)`);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="tadbir-${sheet.key}-${new Date().toISOString().slice(0, 10)}.csv"`);
  res.send(csv);
});

sync.post('/import/:sheet', requireAuth, (req, res) => {
  if (!can(req.perms, 'sync', 'update')) return res.status(403).json({ error: 'Accès refusé.' });
  const sheet = sheetByKey(param(req, 'sheet'));
  if (!sheet) return res.status(404).json({ error: 'Feuille inconnue.' });
  const csv = typeof req.body?.csv === 'string' ? req.body.csv : typeof req.body === 'string' ? req.body : '';
  if (!csv.trim()) return res.status(400).json({ error: 'Aucun contenu CSV fourni.' });
  const result = importSheetCsv(sheet, csv);
  const status = result.errors.length > 0 ? 'partiel' : 'succes';
  const journalId = recordJournal('import', sheet.key, 'csv', result, status, `Import CSV (${result.readCount} lignes)`);
  if (result.conflicts.length > 0) {
    notifyRoles(['admin', 'gerant'], {
      type: 'sync_conflict',
      title: `Conflits de synchronisation — ${sheet.label}`,
      body: `${result.conflicts.length} enregistrement(s) non importé(s) par prudence.`,
      link: '/synchronisation',
      dedupeKey: `sync-conflict:${journalId}`,
    });
  }
  audit(req.user?.id, 'import', 'sync', sheet.key, `${result.writtenCount} écrit(s), ${result.conflicts.length} conflit(s)`);
  res.json({ ...result, journalId });
});

sync.get('/journal', requireAuth, (req, res) => {
  if (!can(req.perms, 'sync', 'read')) return res.status(403).json({ error: 'Accès refusé.' });
  res.json(q<Row>('SELECT * FROM sync_journal ORDER BY at DESC LIMIT 100'));
});

sync.get('/connector', requireAuth, (req, res) => {
  if (!can(req.perms, 'sync', 'read')) return res.status(403).json({ error: 'Accès refusé.' });
  const token = setting('sheetsConnectorToken', '');
  res.json({
    url: setting('sheetsConnectorUrl', ''),
    tokenMasked: token ? `••••••${String(token).slice(-4)}` : '',
    configured: Boolean(setting('sheetsConnectorUrl', '')),
    autoEnabled: Boolean(setting('syncAutoEnabled', false)),
    intervalMinutes: Number(setting('syncIntervalMinutes', 30)),
    lastSyncAt: setting('lastSyncAt', null),
  });
});

sync.put('/connector', requireAuth, (req, res) => {
  if (!can(req.perms, 'sync', 'update')) return res.status(403).json({ error: 'Accès refusé.' });
  const { url, token, autoEnabled, intervalMinutes } = req.body ?? {};
  if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) {
    return res.status(422).json({ error: 'URL invalide : utilisez l\'URL de déploiement Apps Script (https://...).' });
  }
  setSetting('sheetsConnectorUrl', url.trim());
  if (typeof token === 'string' && token.trim() !== '') setSetting('sheetsConnectorToken', token.trim());
  if (typeof autoEnabled === 'boolean') setSetting('syncAutoEnabled', autoEnabled);
  if (intervalMinutes !== undefined) setSetting('syncIntervalMinutes', Number(intervalMinutes) || 30);
  audit(req.user?.id, 'update', 'sync', null, 'Connecteur Google Sheets configuré');
  res.json({ ok: true });
});

export async function callConnector(payload: Row) {
  const url = String(setting('sheetsConnectorUrl', ''));
  const token = String(setting('sheetsConnectorToken', ''));
  if (!url) throw new Error('Aucun connecteur configuré.');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000);
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, ...payload }),
      signal: controller.signal,
      redirect: 'follow',
    });
    const text = await response.text();
    if (!response.ok) throw new Error(`Le script a répondu ${response.status} : ${text.slice(0, 200)}`);
    try {
      return JSON.parse(text);
    } catch {
      throw new Error(`Réponse non JSON du script : ${text.slice(0, 200)}`);
    }
  } finally {
    clearTimeout(timeout);
  }
}

sync.post('/push', requireAuth, async (req, res) => {
  if (!can(req.perms, 'sync', 'update')) return res.status(403).json({ error: 'Accès refusé.' });
  if (!setting('sheetsConnectorUrl', '')) {
    return res.status(400).json({
      error:
        'Aucun connecteur Google Sheets configuré. Déployez le script fourni (onglet Connecteur) puis collez son URL et son jeton.',
    });
  }
  try {
    const sheets: Record<string, { headers: string[]; rows: string[][] }> = {};
    for (const sheet of SHEETS) {
      const columns = sheetColumns(sheet);
      const rows = q<Row>(`SELECT * FROM ${sheet.table} ${orderClause(sheet.table)}`);
      sheets[sheet.key] = {
        headers: columns as unknown as string[],
        rows: rows.map((row) => columns.map((column) => (row[column] === null || row[column] === undefined ? '' : String(row[column])))),
      };
    }
    const payload = await callConnector({ action: 'push', sheets });
    if (payload?.ok !== true) throw new Error(payload?.error ?? 'Réponse inattendue du script.');
    const total = Object.values(payload.counts ?? {}).reduce((sum: number, value: any) => sum + Number(value ?? 0), 0);
    const journalId = recordJournal('push', 'toutes', 'apps-script', { readCount: total, writtenCount: total }, 'succes', 'Export vers Google Sheets');
    setSetting('lastSyncAt', nowIso());
    audit(req.user?.id, 'push', 'sync', null, `${total} ligne(s) envoyée(s)`);
    res.json({ ok: true, counts: payload.counts, journalId });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Erreur inconnue';
    recordJournal('push', 'toutes', 'apps-script', { readCount: 0, writtenCount: 0 }, 'erreur', message);
    res.status(502).json({ error: `Envoi vers Google Sheets impossible : ${message}` });
  }
});

sync.post('/pull', requireAuth, async (req, res) => {
  if (!can(req.perms, 'sync', 'update')) return res.status(403).json({ error: 'Accès refusé.' });
  if (!setting('sheetsConnectorUrl', '')) {
    return res.status(400).json({ error: 'Aucun connecteur Google Sheets configuré.' });
  }
  try {
    const payload = await callConnector({ action: 'pull', sheets: SHEETS.map((sheet) => sheet.key) });
    if (payload?.ok !== true) throw new Error(payload?.error ?? 'Réponse inattendue du script.');
    let written = 0;
    let conflicts = 0;
    const details: Row[] = [];
    for (const sheet of SHEETS) {
      const incoming = payload.sheets?.[sheet.key];
      if (!incoming?.headers || !Array.isArray(incoming.rows)) continue;
      const columns: string[] = incoming.headers;
      const csv = toCsv(
        columns,
        incoming.rows.map((cells: string[]) => Object.fromEntries(columns.map((column, index) => [column, cells[index] ?? '']))),
      );
      const result = importSheetCsv(sheet, csv);
      written += result.writtenCount;
      conflicts += result.conflicts.length;
      details.push({ sheet: sheet.key, written: result.writtenCount, conflicts: result.conflicts.length, errors: result.errors.length });
      recordJournal('pull', sheet.key, 'apps-script', result, result.errors.length ? 'partiel' : 'succes', 'Import depuis Google Sheets');
    }
    setSetting('lastSyncAt', nowIso());
    audit(req.user?.id, 'pull', 'sync', null, `${written} écrit(s), ${conflicts} conflit(s)`);
    res.json({ ok: true, written, conflicts, details });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Erreur inconnue';
    recordJournal('pull', 'toutes', 'apps-script', { readCount: 0, writtenCount: 0 }, 'erreur', message);
    res.status(502).json({ error: `Import depuis Google Sheets impossible : ${message}` });
  }
});

sync.get('/script', requireAuth, (req, res) => {
  if (!can(req.perms, 'sync', 'read')) return res.status(403).json({ error: 'Accès refusé.' });
  try {
    const content = readFileSync(resolve(ROOT, 'google-apps-script', 'Code.gs'), 'utf8');
    res.json({ filename: 'Code.gs', content });
  } catch {
    res.status(404).json({ error: 'Script Apps Script introuvable dans le dépôt.' });
  }
});

/** Utilisé par le test de fumée : vérifie qu'une feuille peut être exportée puis réimportée. */
export function roundTripCheck() {
  const sheet = sheetByKey('clients');
  if (!sheet) return false;
  const client = one<Row>('SELECT * FROM clients WHERE deletedAt IS NULL LIMIT 1');
  if (!client) return false;
  const { csv } = exportSheetCsv(sheet);
  const result = importSheetCsv(sheet, csv);
  return result.conflicts.length === 0;
}

export function lastJournalId() {
  return one<Row>('SELECT id FROM sync_journal ORDER BY at DESC LIMIT 1')?.id ?? null;
}

export function journalCount() {
  return q<Row>('SELECT COUNT(*) AS c FROM sync_journal')[0]?.c ?? 0;
}

export function clientById(id: string) {
  return get('clients', id);
}
