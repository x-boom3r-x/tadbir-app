/**
 * Réinitialise la base locale : efface toutes les données métier et recrée
 * uniquement les comptes de connexion (base vierge). Usage : npm run seed
 */
import { DB_PATH, db, ensureSettings, ensuredPermissions, initSchema, one, q, seedBaseData } from './db.ts';

const TABLES = [
  'sessions',
  'task_comments',
  'task_history',
  'task_collaborators',
  'tasks',
  'delivery_lines',
  'deliveries',
  'route_stops',
  'routes',
  'order_lines',
  'quotes',
  'orders',
  'quote_lines',
  'notifications',
  'automation_log',
  'sync_journal',
  'audit_log',
  'products',
  'clients',
  'suppliers',
  'users',
  'employees',
  'settings',
];

initSchema();
db.exec('PRAGMA foreign_keys = OFF;');
for (const table of TABLES) {
  try {
    db.exec(`DELETE FROM ${table};`);
  } catch (error) {
    console.warn(`[seed] ${table} ignorée :`, error instanceof Error ? error.message : error);
  }
}
db.exec('PRAGMA foreign_keys = ON;');

// Les réglages reviennent aux valeurs neutres (entreprise et dépôt vides).
ensureSettings();
ensuredPermissions();

const result = seedBaseData();
const counts = {
  comptes: q<{ c: number }>('SELECT COUNT(*) AS c FROM users')[0].c,
  employes: q<{ c: number }>('SELECT COUNT(*) AS c FROM employees')[0].c,
  clients: q<{ c: number }>('SELECT COUNT(*) AS c FROM clients')[0].c,
  produits: q<{ c: number }>('SELECT COUNT(*) AS c FROM products')[0].c,
  commandes: q<{ c: number }>('SELECT COUNT(*) AS c FROM orders')[0].c,
  devis: q<{ c: number }>('SELECT COUNT(*) AS c FROM quotes')[0].c,
  livraisons: q<{ c: number }>('SELECT COUNT(*) AS c FROM deliveries')[0].c,
  taches: q<{ c: number }>('SELECT COUNT(*) AS c FROM tasks')[0].c,
};
const companyName = one<{ value: string }>("SELECT value FROM settings WHERE key = 'companyName'")?.value ?? '""';

console.log(`[seed] base : ${DB_PATH}`);
console.log(`[seed] comptes de connexion : ${result.seeded ? 'créés' : 'déjà présents'}`);
console.log('[seed]', counts);
console.log(`[seed] nom d'entreprise : ${companyName} (à renseigner dans Paramètres)`);
console.log('[seed] comptes : admin@tadbir.ma / gerant@tadbir.ma / commercial@tadbir.ma / livreur@tadbir.ma / employe@tadbir.ma — mot de passe : tadbir123');
process.exit(0);
