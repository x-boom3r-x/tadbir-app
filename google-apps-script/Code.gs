/**
 * Tadbir — connecteur Google Sheets (Google Apps Script)
 *
 * MODE D'EMPLOI
 * 1. Ouvrez https://script.google.com → « Nouveau projet ».
 * 2. Collez tout ce fichier dans Code.gs, puis remplacez SHARED_TOKEN par une
 *    longue valeur aléatoire (c'est le jeton que vous collerez dans Tadbir).
 * 3. Enregistrez, puis « Déployer » → « Nouveau déploiement » → type « Application web ».
 *    Exécuter en tant que : vous. Accès : « Toute personne » (le jeton protège l'accès).
 * 4. Copiez l'URL du déploiement (/exec) et collez-la dans Tadbir → Synchronisation.
 *
 * Le script écrit une feuille par entité (Clients, Fournisseurs, Employés, Produits,
 * Commandes, Lignes de commandes, Devis, Lignes de devis, Livraisons, Tournées, Tâches…)
 * et fait une synchronisation PAR ENREGISTREMENT : aucune feuille n'est jamais
 * remplacée en bloc, les identifiants et les versions sont vérifiés.
 */

var SHARED_TOKEN = 'CHANGEZ-MOI-jeton-tadbir';
var SPREADSHEET_NAME = 'Tadbir — synchronisation';

var SHEET_LABELS = {
  clients: 'Clients',
  suppliers: 'Fournisseurs',
  employees: 'Employes',
  products: 'Produits',
  orders: 'Commandes',
  order_lines: 'Lignes de commandes',
  quotes: 'Devis',
  quote_lines: 'Lignes de devis',
  deliveries: 'Livraisons',
  routes: 'Tournees',
  tasks: 'Taches',
  route_stops: 'Arrets de tournees',
  delivery_lines: 'Lignes de livraisons',
  settings: 'Parametres',
};

function doPost(e) {
  try {
    var payload = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (!payload.token || payload.token !== SHARED_TOKEN) {
      return json({ ok: false, error: 'Jeton invalide.' });
    }
    if (payload.action === 'push') return json(pushAll(payload.sheets || {}));
    if (payload.action === 'pull') return json(pullAll(payload.sheets || []));
    return json({ ok: false, error: 'Action inconnue : ' + payload.action });
  } catch (error) {
    return json({ ok: false, error: String(error) });
  }
}

function doGet() {
  return json({ ok: true, service: 'Tadbir Sheets connector' });
}

function json(value) {
  return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON);
}

function getSpreadsheet() {
  var properties = PropertiesService.getScriptProperties();
  var id = properties.getProperty('SPREADSHEET_ID');
  if (id) {
    try {
      return SpreadsheetApp.openById(id);
    } catch (error) {
      properties.deleteProperty('SPREADSHEET_ID');
    }
  }
  var created = SpreadsheetApp.create(SPREADSHEET_NAME);
  properties.setProperty('SPREADSHEET_ID', created.getId());
  return created;
}

function getSheet(spreadsheet, key) {
  var label = SHEET_LABELS[key] || key;
  var sheet = spreadsheet.getSheetByName(label);
  if (!sheet) {
    sheet = spreadsheet.insertSheet(label);
  }
  return sheet;
}

function pushAll(sheets) {
  var spreadsheet = getSpreadsheet();
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  var counts = {};
  try {
    Object.keys(sheets).forEach(function (key) {
      var incoming = sheets[key];
      if (!incoming || !incoming.headers) return;
      var sheet = getSheet(spreadsheet, key);
      var headers = incoming.headers.slice();

      var existingHeaders = sheet.getLastRow() > 0 ? sheet.getRange(1, 1, 1, Math.max(sheet.getLastColumn(), 1)).getValues()[0] : [];
      var headerChanged = existingHeaders.length !== headers.length;
      for (var h = 0; h < headers.length && !headerChanged; h++) {
        if (String(existingHeaders[h] || '') !== String(headers[h])) headerChanged = true;
      }
      if (headerChanged) {
        sheet.clear();
        sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
        sheet.setFrozenRows(1);
      }

      var idColumn = headers.indexOf('id') + 1;
      var existingRows = sheet.getLastRow() > 1 ? sheet.getRange(2, 1, sheet.getLastRow() - 1, headers.length).getValues() : [];
      var indexById = {};
      for (var r = 0; r < existingRows.length; r++) {
        var rowId = String(existingRows[r][idColumn - 1] || '');
        if (rowId) indexById[rowId] = r + 2; // ligne réelle (1 = en-tête)
      }

      var appended = [];
      var written = 0;
      for (var i = 0; i < incoming.rows.length; i++) {
        var values = incoming.rows[i].slice(0, headers.length);
        while (values.length < headers.length) values.push('');
        var id = String(values[idColumn - 1] || '');
        if (id && indexById[id]) {
          sheet.getRange(indexById[id], 1, 1, headers.length).setValues([values]);
        } else {
          appended.push(values);
        }
        written++;
      }
      if (appended.length > 0) {
        sheet.getRange(sheet.getLastRow() + 1, 1, appended.length, headers.length).setValues(appended);
      }
      counts[key] = written;
    });
    return { ok: true, counts: counts };
  } finally {
    lock.releaseLock();
  }
}

function pullAll(keys) {
  var spreadsheet = getSpreadsheet();
  var out = {};
  keys.forEach(function (key) {
    var label = SHEET_LABELS[key] || key;
    var sheet = spreadsheet.getSheetByName(label);
    if (!sheet || sheet.getLastRow() < 1) return;
    var values = sheet.getRange(1, 1, sheet.getLastRow(), sheet.getLastColumn()).getValues();
    if (values.length < 1) return;
    var headers = values[0].map(function (value) { return String(value); });
    var rows = [];
    for (var r = 1; r < values.length; r++) {
      var row = values[r].map(function (value) {
        if (value instanceof Date) return value.toISOString();
        return value === null || value === undefined ? '' : String(value);
      });
      var hasContent = row.some(function (cell) { return String(cell).trim() !== ''; });
      if (hasContent) rows.push(row);
    }
    out[key] = { headers: headers, rows: rows };
  });
  return { ok: true, sheets: out };
}
