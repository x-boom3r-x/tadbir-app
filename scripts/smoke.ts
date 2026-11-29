/**
 * Test de fumée de l'API Tadbir.
 * Démarre une instance isolée (base data/smoke.db), vérifie les parcours clés
 * puis nettoie. Usage : npm run smoke
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const PORT = 8899;
const MOCK_PORT = 8898;
const BASE = `http://127.0.0.1:${PORT}`;
const MOCK_URL = `http://127.0.0.1:${MOCK_PORT}/exec`;
const DB = 'data/smoke.db';
const TOKEN = 'smoke-token-123';

type Result = { name: string; ok: boolean; detail?: string };
const results: Result[] = [];
let cookie = '';

function check(name: string, condition: boolean, detail?: string) {
  results.push({ name, ok: condition, detail: condition ? undefined : detail });
  console.log(`${condition ? 'OK  ' : 'FAIL'} ${name}${detail && !condition ? ` — ${detail}` : ''}`);
}

async function call(method: string, path: string, payload?: unknown, headers: Record<string, string> = {}) {
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      ...(payload === undefined ? {} : { 'Content-Type': 'application/json' }),
      Origin: BASE,
      ...(cookie ? { Cookie: cookie } : {}),
      ...headers,
    },
    body: payload === undefined ? undefined : JSON.stringify(payload),
  });
  const setCookies = response.headers.getSetCookie?.() ?? [];
  if (setCookies.length > 0) {
    cookie = setCookies.map((entry) => entry.split(';')[0]).join('; ');
  }
  const text = await response.text();
  let data: any = null;
  try {
    data = JSON.parse(text);
  } catch {
    data = text;
  }
  return { status: response.status, data };
}

async function waitForServer(timeoutMs = 30_000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch(`${BASE}/api/health`);
      if (response.ok) return true;
    } catch {
      /* pas encore prêt */
    }
    await new Promise((resolveTimer) => setTimeout(resolveTimer, 300));
  }
  return false;
}

async function startMockConnector() {
  const state: { sheets: Record<string, { headers: string[]; rows: string[][] }> } = { sheets: {} };
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      res.setHeader('Content-Type', 'application/json');
      let payload: any;
      try {
        payload = JSON.parse(body || '{}');
      } catch {
        res.end(JSON.stringify({ ok: false, error: 'JSON invalide' }));
        return;
      }
      if (payload.token !== TOKEN) {
        res.end(JSON.stringify({ ok: false, error: 'Jeton invalide.' }));
        return;
      }
      if (payload.action === 'push') {
        state.sheets = payload.sheets ?? {};
        const counts: Record<string, number> = {};
        for (const [key, value] of Object.entries<any>(state.sheets)) counts[key] = value.rows.length;
        res.end(JSON.stringify({ ok: true, counts }));
        return;
      }
      if (payload.action === 'pull') {
        const sheets = JSON.parse(JSON.stringify(state.sheets)) as Record<string, { headers: string[]; rows: string[][] }>;
        const clients = sheets.clients;
        if (clients) {
          const idIndex = clients.headers.indexOf('id');
          const codeIndex = clients.headers.indexOf('code');
          const nameIndex = clients.headers.indexOf('name');
          const versionIndex = clients.headers.indexOf('version');
          const createdAtIndex = clients.headers.indexOf('createdAt');
          const updatedAtIndex = clients.headers.indexOf('updatedAt');
          const row = new Array(clients.headers.length).fill('');
          row[idIndex] = 'clients-sheet-created-0001';
          row[codeIndex] = 'CLI-SHEET-001';
          row[nameIndex] = 'Client créé depuis Google Sheets';
          row[versionIndex] = '1';
          row[createdAtIndex] = new Date().toISOString();
          row[updatedAtIndex] = new Date().toISOString();
          clients.rows.push(row);
        }
        res.end(JSON.stringify({ ok: true, sheets }));
        return;
      }
      res.end(JSON.stringify({ ok: false, error: 'action inconnue' }));
    });
  });
  await new Promise<void>((resolveListen) => server.listen(MOCK_PORT, '127.0.0.1', () => resolveListen()));
  return server;
}

let child: ChildProcess | undefined;
let mock: Awaited<ReturnType<typeof startMockConnector>> | undefined;

async function main() {
  for (const suffix of ['', '-wal', '-shm']) {
    const file = resolve(ROOT, `${DB}${suffix}`);
    if (existsSync(file)) rmSync(file);
  }

  child = spawn(process.execPath, ['server/index.ts'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(PORT), TADBIR_DB: DB, TADBIR_NO_VITE: '1', NODE_ENV: 'test' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout?.on('data', (chunk) => process.stdout.write(`[serveur] ${chunk}`));
  child.stderr?.on('data', (chunk) => process.stderr.write(`[serveur] ${chunk}`));

  if (!(await waitForServer())) {
    console.error('Le serveur n\'a pas démarré.');
    process.exitCode = 1;
    return;
  }
  mock = await startMockConnector();

  // --- authentification ---------------------------------------------------
  const anonymous = await call('GET', '/api/dashboard');
  check('API protégée sans session (401)', anonymous.status === 401, `statut ${anonymous.status}`);

  const badLogin = await call('POST', '/api/auth/login', { email: 'admin@tadbir.ma', password: 'faux' });
  check('Mot de passe erroné refusé (401)', badLogin.status === 401, `statut ${badLogin.status}`);

  const login = await call('POST', '/api/auth/login', { email: 'admin@tadbir.ma', password: 'tadbir123' });
  check('Connexion administrateur', login.status === 200, JSON.stringify(login.data));

  const me = await call('GET', '/api/auth/me');
  check('Session active et permissions chargées', me.status === 200 && me.data?.user?.role === 'admin', JSON.stringify(me.data).slice(0, 120));

  const emptyDashboard = await call('GET', '/api/dashboard');
  check(
    'Base vierge : aucune donnée métier inventée',
    emptyDashboard.status === 200 &&
      (emptyDashboard.data?.employeeCompare ?? []).length === 0 &&
      emptyDashboard.data?.stats === undefined &&
      emptyDashboard.data?.counts?.tasksToday === 0 &&
      emptyDashboard.data?.counts?.ordersInProgress === 0,
    JSON.stringify(emptyDashboard.data?.counts ?? {}).slice(0, 160),
  );

  const foreignOrigin = await call('POST', '/api/clients', { code: 'X', name: 'X' }, { Origin: 'https://evil.example' });
  check('Origine étrangère refusée (403)', foreignOrigin.status === 403, `statut ${foreignOrigin.status}`);

  // --- clients ------------------------------------------------------------
  const created = await call('POST', '/api/clients', {
    code: 'CLI-SMOKE-1',
    name: 'Client Smoke',
    city: 'Casablanca',
    lat: 33.57,
    lng: -7.6,
    phone: '+212 600 000 000',
  });
  check('Création client', created.status === 201 && created.data?.id, JSON.stringify(created.data).slice(0, 160));
  const clientId = created.data?.id;

  const duplicate = await call('POST', '/api/clients', { code: 'CLI-SMOKE-1', name: 'Doublon' });
  check('Code client en doublon refusé (409)', duplicate.status === 409, `statut ${duplicate.status}`);

  const patched = await call('PATCH', `/api/clients/${clientId}`, { city: 'Rabat' });
  check('Modification client', patched.status === 200 && patched.data?.city === 'Rabat');
  check(
    'Coordonnées GPS du client enregistrées',
    Number(created.data?.lat) === 33.57 && Number(created.data?.lng) === -7.6,
    `${created.data?.lat}, ${created.data?.lng}`,
  );

  // --- catalogue ----------------------------------------------------------
  const product = await call('POST', '/api/products', { reference: 'SMOKE-001', name: 'Produit smoke', unit: 'unité', price: 100, vatRate: 20 });
  check('Création produit', product.status === 201, JSON.stringify(product.data).slice(0, 160));
  const productId = product.data?.id;

  // --- commandes, totaux et automatisations -------------------------------
  const order = await call('POST', '/api/orders', {
    clientId,
    lines: [
      { productId, reference: 'SMOKE-001', label: 'Produit smoke', unit: 'unité', quantity: 2, unitPrice: 100, discountPct: 0, vatRate: 20 },
      { label: 'Prestation libre', unit: 'forfait', quantity: 1, unitPrice: 50, discountPct: 10, vatRate: 20 },
    ],
  });
  check('Création commande', order.status === 201, JSON.stringify(order.data).slice(0, 200));
  const orderId = order.data?.id;
  const expectedHt = 2 * 100 + 50 * 0.9;
  const expectedTtc = expectedHt * 1.2;
  const totalsOk =
    Math.abs(Number(order.data?.totalHt) - expectedHt) < 0.01 && Math.abs(Number(order.data?.totalTtc) - expectedTtc) < 0.01;
  check('Totaux HT/TTC calculés côté serveur', totalsOk, `HT=${order.data?.totalHt} attendu ${expectedHt}`);

  const toValidate = await call('POST', `/api/orders/${orderId}/status`, { status: 'a_valider' });
  check('Transition brouillon → à valider', toValidate.status === 200);

  const validated = await call('POST', `/api/orders/${orderId}/status`, { status: 'validee' });
  check('Validation de commande', validated.status === 200 && validated.data?.status === 'validee', JSON.stringify(validated.data).slice(0, 160));

  const orderDetail = await call('GET', `/api/orders/${orderId}`);
  const deliveriesAfterValidation = orderDetail.data?.deliveries ?? [];
  check('Automatisation : livraison générée à la validation', deliveriesAfterValidation.length === 1, `${deliveriesAfterValidation.length} livraison(s)`);
  const deliveryId = deliveriesAfterValidation[0]?.id;

  const employee = await call('POST', '/api/employees', {
    firstName: 'Chauffeur',
    lastName: 'Smoke',
    role: 'livreur',
    status: 'actif',
    jobTitle: 'Chauffeur-livreur',
    phone: '+212 600 000 001',
  });
  check('Création employé', employee.status === 201 && Boolean(employee.data?.id), JSON.stringify(employee.data).slice(0, 160));

  const drivers = await call('GET', '/api/lookups');
  const driver = employee.data ?? (drivers.data?.employees ?? []).find((row: any) => row.role === 'livreur');
  const tasksBefore = (await call('GET', '/api/tasks')).data?.length ?? 0;

  const planned = await call('POST', `/api/deliveries/${deliveryId}/status`, {
    status: 'planifiee',
    plannedDate: new Date().toISOString().slice(0, 10),
    slot: '09:00-12:00',
    driverId: driver?.id,
  });
  check('Livraison planifiée avec chauffeur', planned.status === 200 && planned.data?.status === 'planifiee', JSON.stringify(planned.data).slice(0, 160));

  const tasksAfter = (await call('GET', '/api/tasks')).data?.length ?? 0;
  check('Automatisation : tâche créée pour le chauffeur', tasksAfter === tasksBefore + 1, `${tasksBefore} → ${tasksAfter}`);

  const delivered = await call('POST', `/api/deliveries/${deliveryId}/status`, {
    status: 'livree',
    receiverName: 'Réceptionnaire smoke',
    comment: 'Livraison de test',
    deliveredAt: new Date().toISOString(),
  });
  check('Confirmation de livraison', delivered.status === 200 && delivered.data?.status === 'livree', JSON.stringify(delivered.data).slice(0, 160));

  const orderAfterDelivery = await call('GET', `/api/orders/${orderId}`);
  check('Automatisation : commande passée à « livrée »', orderAfterDelivery.data?.status === 'livree', orderAfterDelivery.data?.status);

  const failedWithoutReason = await call('POST', `/api/deliveries/${deliveryId}/status`, { status: 'echec' });
  check('Échec sans motif refusé (400/422)', [400, 422].includes(failedWithoutReason.status), `statut ${failedWithoutReason.status}`);

  // --- devis et conversion ------------------------------------------------
  const quote = await call('POST', '/api/quotes', {
    clientId,
    lines: [{ productId, reference: 'SMOKE-001', label: 'Produit smoke', unit: 'unité', quantity: 3, unitPrice: 100, discountPct: 5, vatRate: 20 }],
  });
  check('Création devis', quote.status === 201, JSON.stringify(quote.data).slice(0, 160));
  const quoteId = quote.data?.id;

  await call('POST', `/api/quotes/${quoteId}/status`, { status: 'envoye' });
  const accepted = await call('POST', `/api/quotes/${quoteId}/status`, { status: 'accepte' });
  check('Devis accepté', accepted.status === 200 && accepted.data?.status === 'accepte');

  const converted = await call('POST', `/api/quotes/${quoteId}/convert`);
  check('Conversion devis → commande', converted.status === 201 && converted.data?.orderId, JSON.stringify(converted.data).slice(0, 200));
  const convertedOrder = converted.data?.orderId ? await call('GET', `/api/orders/${converted.data.orderId}`) : null;
  check(
    'Commande convertie reprend les lignes et les totaux',
    convertedOrder?.data?.lines?.length === 1 && Math.abs(Number(convertedOrder?.data?.totalHt) - 285) < 0.01,
    `${convertedOrder?.data?.lines?.length} ligne(s), HT=${convertedOrder?.data?.totalHt}`,
  );

  const doubleConvert = await call('POST', `/api/quotes/${quoteId}/convert`);
  check('Double conversion refusée (409)', doubleConvert.status === 409, `statut ${doubleConvert.status}`);

  // --- tâches, historique, commentaires -----------------------------------
  const task = await call('POST', '/api/tasks', {
    title: 'Tâche smoke',
    assigneeId: driver?.id,
    dueDate: new Date(Date.now() + 86400000).toISOString(),
    priority: 'haute',
    category: 'Test',
  });
  check('Création tâche', task.status === 201, JSON.stringify(task.data).slice(0, 160));
  const taskId = task.data?.id;

  const moved = await call('POST', `/api/tasks/${taskId}/status`, { status: 'en_revue' });
  check('Déplacement de tâche (kanban)', moved.status === 200 && moved.data?.status === 'en_revue');

  await call('POST', `/api/tasks/${taskId}/comments`, { body: 'Commentaire de test' });
  const taskDetail = await call('GET', `/api/tasks/${taskId}`);
  check(
    'Commentaire et historique enregistrés',
    (taskDetail.data?.comments?.length ?? 0) === 1 && (taskDetail.data?.history?.length ?? 0) >= 1,
    `${taskDetail.data?.comments?.length} commentaire(s), ${taskDetail.data?.history?.length} entrée(s)`,
  );

  const overdueList = await call('GET', '/api/tasks?view=all');
  check('Échéances colorées calculées', Boolean(overdueList.data?.[0]?.deadlineState), String(overdueList.data?.[0]?.deadlineState));

  // --- notifications ------------------------------------------------------
  const notifications = await call('GET', '/api/notifications');
  check('Notifications générées', notifications.status === 200 && notifications.data?.items?.length > 0, `${notifications.data?.items?.length} notification(s)`);

  // --- RBAC ---------------------------------------------------------------
  const adminCookie = cookie;
  cookie = '';
  const commercialLogin = await call('POST', '/api/auth/login', { email: 'commercial@tadbir.ma', password: 'tadbir123' });
  check('Connexion commercial', commercialLogin.status === 200);

  const draftOrderId = converted.data?.orderId;
  const forbidden = await call('POST', `/api/orders/${draftOrderId}/status`, { status: 'validee' });
  check('Validation de commande refusée au commercial (403)', forbidden.status === 403, `statut ${forbidden.status}`);

  const forbiddenOverride = await call('POST', `/api/orders/${draftOrderId}/status`, { status: 'annulee' });
  check('Annulation refusée au commercial (403)', forbiddenOverride.status === 403, `statut ${forbiddenOverride.status}`);

  const forbiddenSettings = await call('PATCH', '/api/settings', { companyName: 'Pirate' });
  check('Modification des paramètres refusée au commercial (403)', forbiddenSettings.status === 403, `statut ${forbiddenSettings.status}`);

  cookie = adminCookie;
  const adminCheck = await call('GET', '/api/auth/me');
  check('Session administrateur rétablie', adminCheck.data?.user?.role === 'admin');

  // --- invitations par lien ------------------------------------------------
  const invite = await call('POST', '/api/invitations', { email: 'invite.smoke@tadbir.ma', role: 'employe', expiresInDays: 3 });
  check('Création d\'une invitation par lien', invite.status === 201 && Boolean(invite.data?.token), JSON.stringify(invite.data).slice(0, 160));
  const inviteToken = invite.data?.token;

  const inviteInfo = await call('GET', `/api/invitations/${inviteToken}`);
  check('Invitation publique lisible avant acceptation', inviteInfo.status === 200 && inviteInfo.data?.valid === true, JSON.stringify(inviteInfo.data).slice(0, 160));

  const inviteForeign = await call(
    'POST',
    `/api/invitations/${inviteToken}/accept`,
    { name: 'Invité Smoke', password: 'motdepasse123' },
    { Origin: 'https://evil.example' },
  );
  check('Acceptation depuis une origine étrangère refusée (403)', inviteForeign.status === 403, `statut ${inviteForeign.status}`);

  const inviteAccept = await call('POST', `/api/invitations/${inviteToken}/accept`, { name: 'Invité Smoke', password: 'motdepasse123' });
  check(
    'Acceptation de l\'invitation : compte créé avec le rôle prévu',
    inviteAccept.status === 201 && inviteAccept.data?.user?.role === 'employe',
    JSON.stringify(inviteAccept.data).slice(0, 200),
  );

  const inviteReplay = await call('POST', `/api/invitations/${inviteToken}/accept`, { name: 'Invité Smoke', password: 'motdepasse123' });
  check('Invitation à usage unique (410)', inviteReplay.status === 410, `statut ${inviteReplay.status}`);

  cookie = adminCookie;

  // --- réordonnancement des tâches ----------------------------------------
  const taskListBefore = (await call('GET', '/api/tasks')).data ?? [];
  const reorderIds = taskListBefore.slice(0, 2).map((row: any) => row.id);
  const reordered = await call('PATCH', '/api/tasks/reorder', { ids: [...reorderIds].reverse() });
  const taskListAfter = (await call('GET', '/api/tasks')).data ?? [];
  check(
    'Réordonnancement des tâches (glisser-déposer)',
    reordered.status === 200 && reorderIds.length === 2 && taskListAfter[0]?.id === reorderIds[1],
    `${taskListAfter[0]?.id} attendu ${reorderIds[1]}`,
  );

  // --- paramètres étendus et circulation -----------------------------------
  const horaires = await call('PATCH', '/api/settings', {
    workStart: '08:00',
    workEnd: '18:00',
    workDays: [1, 2, 3, 4, 5],
    deliverySlotMinutes: 20,
    trafficProfile: 'urbain',
    trafficPeakFactor: 1.5,
    defaultVehicle: 'moto',
    companyRc: 'RC-SMOKE',
    companyWebsite: 'https://tadbir.example',
  });
  check(
    'Paramètres horaires, entreprise et logistique enregistrés',
    horaires.status === 200 && horaires.data?.workStart === '08:00' && horaires.data?.defaultVehicle === 'moto' && horaires.data?.companyRc === 'RC-SMOKE',
    JSON.stringify(horaires.data).slice(0, 220),
  );

  const incident = await call('POST', '/api/traffic/incidents', { label: 'Travaux smoke', lat: 33.58, lng: -7.6, radiusM: 300, delayMin: 15 });
  check('Imprévu de circulation créé', incident.status === 201 && Boolean(incident.data?.id));
  const incidentList = await call('GET', '/api/traffic/incidents');
  check('Imprévu listé pour l\'optimisation', (incidentList.data ?? []).length >= 1, `${(incidentList.data ?? []).length} imprévu(s)`);

  const mirrorStatus = await call('GET', '/api/mirror/status');
  check('Miroir Google Sheets : état exposé', mirrorStatus.status === 200 && typeof mirrorStatus.data?.configured === 'boolean');

  // --- synchronisation CSV ------------------------------------------------
  const versioned = await call('POST', '/api/clients', { code: 'CLI-VERSION-1', name: 'Client version', city: 'Fès', lat: 34.03, lng: -5.0 });
  check('Client dédié au contrôle de version', versioned.status === 201 && Boolean(versioned.data?.id));
  const versionedId = versioned.data?.id;

  const exported = await fetch(`${BASE}/api/sync/export/clients`, { headers: { Cookie: cookie } });
  const csv = (await exported.text()).replace(/^\uFEFF/, '');
  check('Export CSV clients', exported.ok && csv.includes('id;createdAt'), `${csv.slice(0, 60)}`);

  const touchRow = (text: string, id: string, mutate: (cells: string[], columns: string[]) => void) => {
    const rows = text.split(/\r?\n/);
    const columns = rows[0].split(';');
    const idIndex = columns.indexOf('id');
    const found = rows.some((line) => line.split(';')[idIndex] === id);
    const out = rows.map((line) => {
      const cells = line.split(';');
      if (cells[idIndex] === id) mutate(cells, columns);
      return cells.join(';');
    });
    return { csv: out.join('\r\n'), found };
  };

  const reimport = await call('POST', '/api/sync/import/clients', { csv });
  check('Réimport du même CSV sans conflit', reimport.status === 200 && reimport.data?.conflicts?.length === 0, JSON.stringify(reimport.data).slice(0, 200));

  const sameVersion = touchRow(csv, versionedId, (cells, columns) => {
    cells[columns.indexOf('name')] = '"Client version renommé"';
  });
  check('La ligne du client test est bien présente dans l\'export', sameVersion.found);
  const conflict = await call('POST', '/api/sync/import/clients', { csv: sameVersion.csv });
  check(
    'Conflit détecté à version identique',
    conflict.status === 200 && conflict.data?.conflicts?.length === 1 && /concurrente/i.test(String(conflict.data?.conflicts?.[0]?.reason)),
    JSON.stringify(conflict.data).slice(0, 240),
  );

  const bumped = touchRow(csv, versionedId, (cells, columns) => {
    cells[columns.indexOf('name')] = '"Client version renommé"';
    cells[columns.indexOf('version')] = String(Number(cells[columns.indexOf('version')] || 1) + 5);
  });
  const acceptedImport = await call('POST', '/api/sync/import/clients', { csv: bumped.csv });
  check('Import accepté avec version supérieure', acceptedImport.status === 200 && acceptedImport.data?.writtenCount >= 1, JSON.stringify(acceptedImport.data).slice(0, 200));
  const renamed = await call('GET', `/api/clients/${versionedId}`);
  check('Le renommage importé est appliqué', renamed.data?.name === 'Client version renommé', String(renamed.data?.name));

  // --- connecteur Apps Script (mock) --------------------------------------
  const connector = await call('PUT', '/api/sync/connector', { url: MOCK_URL, token: TOKEN });
  check('Configuration du connecteur', connector.status === 200, JSON.stringify(connector.data));

  const push = await call('POST', '/api/sync/push');
  check('Envoi vers Google Sheets (mock)', push.status === 200 && Object.keys(push.data?.counts ?? {}).length > 0, JSON.stringify(push.data).slice(0, 200));

  const pull = await call('POST', '/api/sync/pull');
  check('Réception depuis Google Sheets (mock)', pull.status === 200 && pull.data?.written >= 1, JSON.stringify(pull.data).slice(0, 240));

  const journal = await call('GET', '/api/sync/journal');
  check('Journal de synchronisation alimenté', (journal.data?.length ?? 0) >= 4, `${journal.data?.length} entrée(s)`);

  const pushedClient = (await call('GET', '/api/clients?search=Client créé depuis Google Sheets')).data ?? [];
  check('Ligne importée depuis Sheets présente', pushedClient.length === 1, `${pushedClient.length} trouvée(s)`);

  // --- tournées et optimisation réelle ------------------------------------
  const gpsClient = await call('POST', '/api/clients', { code: 'CLI-GPS-1', name: 'Client GPS', city: 'Casablanca', lat: 33.5731, lng: -7.5898 });
  const gpsOrder = await call('POST', '/api/orders', {
    clientId: gpsClient.data?.id,
    lines: [{ label: 'Colis GPS', quantity: 1, unitPrice: 10, vatRate: 20 }],
  });
  await call('POST', `/api/orders/${gpsOrder.data?.id}/status`, { status: 'validee' });
  const gpsDelivery = (await call('GET', `/api/orders/${gpsOrder.data?.id}`)).data?.deliveries?.[0];
  check('Livraison automatique liée au client GPS', Boolean(gpsDelivery?.id));

  const distances = await call('GET', '/api/geo/distances');
  check(
    'Matrice des distances entre clients géolocalisés',
    distances.status === 200 && (distances.data?.points?.length ?? 0) >= 2 && Array.isArray(distances.data?.distanceKm),
    JSON.stringify(distances.data).slice(0, 200),
  );

  const depot = await call('PATCH', '/api/settings', { depotLat: 33.5899, depotLng: -7.6039, depotAddress: 'Dépôt smoke' });
  check('Point de départ des tournées configuré', depot.status === 200, `statut ${depot.status}`);

  const route = await call('POST', '/api/routes', {
    name: 'Tournée smoke',
    date: new Date().toISOString().slice(0, 10),
    deliveryIds: [gpsDelivery?.id ?? deliveryId],
  });
  check('Création tournée', route.status === 201 && route.data?.stops?.length === 1, JSON.stringify(route.data).slice(0, 200));
  check('Arrêt de tournée avec coordonnées GPS', Number(route.data?.stops?.[0]?.lat) === 33.5731, String(route.data?.stops?.[0]?.lat));

  const optimize = await call('POST', `/api/routes/${route.data?.id}/optimize`);
  check(
    'Optimisation : succès OSRM ou erreur explicite (jamais de faux résultat)',
    (optimize.status === 200 && Number(optimize.data?.distanceKm) > 0) || (optimize.status === 502 && /service|itinéraire/i.test(String(optimize.data?.error))),
    `statut ${optimize.status} ${JSON.stringify(optimize.data).slice(0, 160)}`,
  );

  // --- nettoyage ----------------------------------------------------------
  const deleted = await call('DELETE', `/api/orders/${orderId}`);
  check('Suppression logique de commande', deleted.status === 200);
  const afterDelete = await call('GET', `/api/orders/${orderId}`);
  check('Commande supprimée absente des lectures (404)', afterDelete.status === 404, `statut ${afterDelete.status}`);
}

main()
  .catch((error) => {
    console.error('Erreur du test de fumée :', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    mock?.close();
    child?.kill();
    await new Promise((resolveTimer) => setTimeout(resolveTimer, 600));
    for (const suffix of ['', '-wal', '-shm']) {
      const file = resolve(ROOT, `${DB}${suffix}`);
      if (existsSync(file)) {
        try {
          rmSync(file);
        } catch {
          /* fichier encore verrouillé */
        }
      }
    }
    const failed = results.filter((result) => !result.ok);
    console.log(`\n${results.length - failed.length}/${results.length} vérifications réussies.`);
    if (failed.length > 0) {
      console.log('Échecs :');
      for (const failure of failed) console.log(` - ${failure.name}${failure.detail ? ` : ${failure.detail}` : ''}`);
      process.exitCode = 1;
    }
  });
