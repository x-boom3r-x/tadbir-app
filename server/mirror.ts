/**
 * Miroir Google Sheets : la feuille devient la base de données durable.
 *
 * - pushSnapshot() : envoie toutes les tables dans leurs onglets (une feuille
 *   par entité + un onglet « settings » pour les paramètres non secrets).
 * - restoreSnapshot() : remplace la base locale par le contenu de la feuille
 *   (utile sur un hébergement sans disque persistant).
 * - scheduleMirror() : après chaque écriture, réplique la base (débounce).
 *
 * Le connecteur (URL + jeton Apps Script) reste côté serveur et n'est jamais
 * exporté dans la feuille.
 */
import { insert, nowIso, q, run, setting, setSetting, uid, type Row } from './db.ts';
import { SHEETS, callConnector, recordJournal, sheetColumns } from './sync.ts';

const SECRET_KEYS = new Set(['sheetsConnectorUrl', 'sheetsConnectorToken', 'lastSyncAt']);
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
  'version',
  'active',
  'radiusM',
  'delayMin',
]);

const SETTINGS_TAB = 'settings';

export function mirrorConfigured() {
  return Boolean(setting('sheetsConnectorUrl', '')) && Boolean(setting('sheetsConnectorToken', ''));
}

export function mirrorEnabled() {
  return Boolean(setting('sheetsMirrorEnabled', false)) && mirrorConfigured();
}

export function applyEnvConnector() {
  const url = String(process.env.TADBIR_SHEETS_URL ?? '').trim();
  const token = String(process.env.TADBIR_SHEETS_TOKEN ?? '').trim();
  if (!url || !token) return false;
  setSetting('sheetsConnectorUrl', url);
  setSetting('sheetsConnectorToken', token);
  if (process.env.TADBIR_SHEETS_MIRROR === '1') setSetting('sheetsMirrorEnabled', true);
  return true;
}

function buildSheets() {
  const sheets: Record<string, { headers: string[]; rows: string[][] }> = {};
  for (const sheet of SHEETS) {
    const columns = sheetColumns(sheet);
    const rows = q<Row>(`SELECT * FROM ${sheet.table} ORDER BY rowid`);
    sheets[sheet.key] = {
      headers: columns,
      rows: rows.map((row) => columns.map((column) => (row[column] === null || row[column] === undefined ? '' : String(row[column])))),
    };
  }
  const settingsRows = q<Row>('SELECT key, value FROM settings')
    .filter((row) => !SECRET_KEYS.has(String(row.key)) && !String(row.key).startsWith('prefs:'))
    .map((row) => [String(row.key), String(row.value)]);
  sheets[SETTINGS_TAB] = { headers: ['key', 'value'], rows: settingsRows };
  return sheets;
}

export async function pushSnapshot() {
  if (!mirrorConfigured()) throw new Error('Aucun connecteur Google Sheets configuré.');
  const sheets = buildSheets();
  const payload = await callConnector({ action: 'push', sheets });
  if (payload?.ok !== true) throw new Error(payload?.error ?? 'Réponse inattendue du script.');
  const counts = (payload.counts ?? {}) as Record<string, number>;
  setSetting('lastMirrorAt', nowIso());
  recordJournal('push', 'toutes', 'miroir', { readCount: 0, writtenCount: 0 }, 'succes', 'Miroir complet vers Google Sheets');
  return counts;
}

function replaceSheetRows(sheet: (typeof SHEETS)[number], headers: string[], rows: string[][]) {
  const present = new Set(q<{ name: string }>('SELECT name FROM pragma_table_info(?)', sheet.table).map((row) => String(row.name)));
  const columns = headers.filter((header) => present.has(header));
  if (columns.length === 0) return 0;
  run(`DELETE FROM ${sheet.table}`);
  let written = 0;
  for (const cells of rows) {
    const data: Row = {};
    columns.forEach((column, index) => {
      const raw = cells[index];
      const text = raw === undefined || raw === null ? '' : String(raw).trim();
      if (text === '') {
        data[column] = null;
        return;
      }
      data[column] = NUMERIC.has(column) ? Number(text.replace(',', '.')) : text;
    });
    if (!data.id) data.id = uid();
    if (present.has('createdAt') && !data.createdAt) data.createdAt = nowIso();
    if (present.has('updatedAt') && !data.updatedAt) data.updatedAt = nowIso();
    if (present.has('version') && (data.version === undefined || data.version === null)) data.version = 1;
    insert(sheet.table, data);
    written++;
  }
  return written;
}

function replaceSettings(headers: string[], rows: string[][]) {
  const keyIndex = headers.indexOf('key');
  const valueIndex = headers.indexOf('value');
  if (keyIndex === -1 || valueIndex === -1) return 0;
  let count = 0;
  for (const cells of rows) {
    const key = String(cells[keyIndex] ?? '').trim();
    const raw = String(cells[valueIndex] ?? '');
    if (!key || SECRET_KEYS.has(key) || key.startsWith('prefs:')) continue;
    try {
      setSetting(key, JSON.parse(raw));
      count++;
    } catch {
      /* valeur non JSON : ignorée volontairement */
    }
  }
  return count;
}

export async function restoreSnapshot() {
  if (!mirrorConfigured()) throw new Error('Aucun connecteur Google Sheets configuré.');
  const keys = [...SHEETS.map((sheet) => sheet.key), SETTINGS_TAB];
  const payload = await callConnector({ action: 'pull', sheets: keys });
  if (payload?.ok !== true) throw new Error(payload?.error ?? 'Réponse inattendue du script.');
  const details: { sheet: string; rows: number }[] = [];
  let total = 0;
  for (const sheet of SHEETS) {
    const incoming = payload.sheets?.[sheet.key];
    if (!incoming?.headers || !Array.isArray(incoming.rows)) continue;
    const written = replaceSheetRows(sheet, incoming.headers, incoming.rows);
    details.push({ sheet: sheet.key, rows: written });
    total += written;
  }
  const settingsIncoming = payload.sheets?.[SETTINGS_TAB];
  if (settingsIncoming?.headers && Array.isArray(settingsIncoming.rows)) {
    const written = replaceSettings(settingsIncoming.headers, settingsIncoming.rows);
    details.push({ sheet: SETTINGS_TAB, rows: written });
    total += written;
  }
  setSetting('lastMirrorAt', nowIso());
  recordJournal('pull', 'toutes', 'miroir', { readCount: total, writtenCount: total }, 'succes', 'Restauration complète depuis Google Sheets');
  return { total, details };
}

let timer: ReturnType<typeof setTimeout> | null = null;
let running = false;

/** Réplique la base quelques secondes après une écriture, sans bloquer la réponse. */
export function scheduleMirror(delayMs = 4000) {
  if (!mirrorEnabled()) return;
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    void runMirror();
  }, delayMs);
  timer.unref?.();
}

async function runMirror() {
  if (running || !mirrorEnabled()) return;
  running = true;
  try {
    await pushSnapshot();
  } catch (error) {
    console.error('[tadbir] miroir Sheets impossible :', error instanceof Error ? error.message : error);
  } finally {
    running = false;
  }
}

export function startMirrorLoop() {
  const interval = setInterval(() => {
    if (mirrorEnabled()) void runMirror();
  }, 5 * 60 * 1000);
  interval.unref?.();
}

/** Restauration au démarrage : réservée aux hébergements sans disque persistant. */
export async function bootMirror() {
  applyEnvConnector();
  const shouldRestore = process.env.TADBIR_SHEETS_RESTORE === '1';
  if (!shouldRestore || !mirrorConfigured()) return null;
  try {
    return await restoreSnapshot();
  } catch (error) {
    console.error('[tadbir] restauration Sheets au démarrage impossible :', error instanceof Error ? error.message : error);
    return null;
  }
}
