import type { IconName } from '../components/Icons';

export type ModuleDef = {
  key: string;
  label: string;
  short: string;
  path: string;
  icon: IconName;
  permissionModule: string;
  group: 'Pilotage' | 'Commercial' | 'Logistique' | 'Organisation';
};

export const MODULES: ModuleDef[] = [
  { key: 'dashboard', label: 'Tableau de bord', short: 'Tableau', path: '/', icon: 'dashboard', permissionModule: 'dashboard', group: 'Pilotage' },
  { key: 'tasks', label: 'Tâches', short: 'Tâches', path: '/taches', icon: 'tasks', permissionModule: 'tasks', group: 'Organisation' },
  { key: 'employees', label: 'Personnel', short: 'Personnel', path: '/personnel', icon: 'people', permissionModule: 'employees', group: 'Organisation' },
  { key: 'clients', label: 'Clients', short: 'Clients', path: '/clients', icon: 'clients', permissionModule: 'clients', group: 'Commercial' },
  { key: 'suppliers', label: 'Fournisseurs', short: 'Fournisseurs', path: '/fournisseurs', icon: 'suppliers', permissionModule: 'suppliers', group: 'Commercial' },
  { key: 'products', label: 'Produits', short: 'Produits', path: '/produits', icon: 'products', permissionModule: 'products', group: 'Commercial' },
  { key: 'orders', label: 'Commandes', short: 'Commandes', path: '/commandes', icon: 'orders', permissionModule: 'orders', group: 'Commercial' },
  { key: 'quotes', label: 'Devis', short: 'Devis', path: '/devis', icon: 'quotes', permissionModule: 'quotes', group: 'Commercial' },
  { key: 'deliveries', label: 'Livraisons', short: 'Livraisons', path: '/livraisons', icon: 'deliveries', permissionModule: 'deliveries', group: 'Logistique' },
  { key: 'routes', label: 'Tournées', short: 'Tournées', path: '/tournees', icon: 'routes', permissionModule: 'routes', group: 'Logistique' },
  { key: 'sync', label: 'Synchronisation', short: 'Sync', path: '/synchronisation', icon: 'sync', permissionModule: 'sync', group: 'Pilotage' },
  { key: 'settings', label: 'Paramètres', short: 'Paramètres', path: '/parametres', icon: 'settings', permissionModule: 'settings', group: 'Pilotage' },
];

export function moduleByKey(key: string) {
  return MODULES.find((module) => module.key === key);
}

export const GROUP_ORDER: ModuleDef['group'][] = ['Pilotage', 'Commercial', 'Logistique', 'Organisation'];
