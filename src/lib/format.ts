export function money(value: number | null | undefined, currency = 'MAD') {
  const amount = Number(value ?? 0);
  return `${amount.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`;
}

export function numberFr(value: number | null | undefined, digits = 2) {
  return Number(value ?? 0).toLocaleString('fr-FR', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export function dateFr(value: string | null | undefined) {
  if (!value) return '—';
  const date = new Date(value.length <= 10 ? `${value}T00:00:00` : value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function dateTimeFr(value: string | null | undefined) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' }) + ' · ' + date.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
}

export function dayMonth(value: string | null | undefined) {
  if (!value) return '—';
  const date = new Date(value.length <= 10 ? `${value}T00:00:00` : value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' });
}

export function relativeDays(value: string | null | undefined) {
  if (!value) return '';
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const due = new Date(value.length <= 10 ? `${value}T00:00:00` : value);
  due.setHours(0, 0, 0, 0);
  const diff = Math.round((due.getTime() - today.getTime()) / 86400000);
  if (diff === 0) return "aujourd'hui";
  if (diff === 1) return 'demain';
  if (diff === -1) return 'hier';
  if (diff < 0) return `il y a ${Math.abs(diff)} j`;
  return `dans ${diff} j`;
}

export function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

export function addDaysIso(days: number) {
  return new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
}

export function toDateInput(value: string | null | undefined) {
  if (!value) return '';
  return value.slice(0, 10);
}

export const ORDER_STATUS_LABELS: Record<string, string> = {
  brouillon: 'Brouillon',
  a_valider: 'À valider',
  validee: 'Validée',
  en_preparation: 'En préparation',
  a_livrer: 'À livrer',
  partiellement_livree: 'Partiellement livrée',
  livree: 'Livrée',
  annulee: 'Annulée',
};

export const QUOTE_STATUS_LABELS: Record<string, string> = {
  brouillon: 'Brouillon',
  envoye: 'Envoyé',
  accepte: 'Accepté',
  refuse: 'Refusé',
  expire: 'Expiré',
  converti: 'Converti',
};

export const DELIVERY_STATUS_LABELS: Record<string, string> = {
  a_planifier: 'À planifier',
  planifiee: 'Planifiée',
  en_cours: 'En cours',
  livree: 'Livrée',
  echec: 'Échec',
  reportee: 'Reportée',
  annulee: 'Annulée',
};

export const TASK_STATUS_LABELS: Record<string, string> = {
  a_faire: 'À faire',
  en_cours: 'En cours',
  en_revue: 'En revue',
  terminee: 'Terminée',
};

export const TASK_PRIORITY_LABELS: Record<string, string> = {
  basse: 'Basse',
  normale: 'Normale',
  haute: 'Haute',
  urgente: 'Urgente',
};

export const ROLE_LABELS: Record<string, string> = {
  admin: 'Administrateur',
  gerant: 'Gérant',
  commercial: 'Commercial',
  livreur: 'Responsable livraisons',
  employe: 'Employé',
};

export const EMPLOYEE_STATUS_LABELS: Record<string, string> = {
  actif: 'Actif',
  absent: 'Absent',
  desactive: 'Désactivé',
};

export const ROUTE_STATUS_LABELS: Record<string, string> = {
  brouillon: 'Brouillon',
  planifiee: 'Planifiée',
  en_cours: 'En cours',
  terminee: 'Terminée',
  annulee: 'Annulée',
};

export type Tone = 'green' | 'yellow' | 'orange' | 'red' | 'neutral' | 'brand' | 'blue';

export function statusTone(status: string): Tone {
  switch (status) {
    case 'livree':
    case 'terminee':
    case 'accepte':
    case 'validee':
    case 'actif':
      return 'green';
    case 'a_valider':
    case 'brouillon':
    case 'a_planifier':
    case 'a_faire':
    case 'absent':
      return 'yellow';
    case 'en_preparation':
    case 'en_cours':
    case 'a_livrer':
    case 'envoye':
    case 'planifiee':
    case 'en_revue':
      return 'blue';
    case 'partiellement_livree':
    case 'reportee':
      return 'orange';
    case 'echec':
    case 'annulee':
    case 'refuse':
    case 'expire':
    case 'urgente':
    case 'desactive':
      return 'red';
    case 'converti':
      return 'green';
    default:
      return 'neutral';
  }
}

export const deadlineTone: Record<string, Tone> = {
  done: 'green',
  green: 'green',
  yellow: 'yellow',
  orange: 'orange',
  late: 'red',
};

export function initials(name: string | null | undefined) {
  const parts = String(name ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!parts.length) return '??';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function cx(...parts: (string | false | null | undefined)[]) {
  return parts.filter(Boolean).join(' ');
}

export function prettyField(field: string) {
  const labels: Record<string, string> = {
    status: 'Statut',
    title: 'Titre',
    priority: 'Priorité',
    assigneeId: 'Responsable',
    dueDate: 'Échéance',
    description: 'Description',
    category: 'Catégorie',
    completedAt: 'Terminée le',
  };
  return labels[field] ?? field;
}

export function prettyValue(field: string, value: string | null) {
  if (value === null || value === '') return '—';
  if (field === 'status') return TASK_STATUS_LABELS[value] ?? DELIVERY_STATUS_LABELS[value] ?? QUOTE_STATUS_LABELS[value] ?? value;
  if (field === 'priority') return TASK_PRIORITY_LABELS[value] ?? value;
  if (field === 'dueDate' || field === 'completedAt') return dateFr(value);
  return value;
}
