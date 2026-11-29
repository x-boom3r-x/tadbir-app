import { insert, one, patch, q, run, setting, uid, nowIso, round2, transaction, type Row } from './db.ts';

export const ORDER_STATUSES = [
  'brouillon',
  'a_valider',
  'validee',
  'en_preparation',
  'a_livrer',
  'partiellement_livree',
  'livree',
  'annulee',
] as const;

export const QUOTE_STATUSES = ['brouillon', 'envoye', 'accepte', 'refuse', 'expire', 'converti'] as const;

export const DELIVERY_STATUSES = [
  'a_planifier',
  'planifiee',
  'en_cours',
  'livree',
  'echec',
  'reportee',
  'annulee',
] as const;

export const TASK_STATUSES = ['a_faire', 'en_cours', 'en_revue', 'terminee'] as const;
export const TASK_PRIORITIES = ['basse', 'normale', 'haute', 'urgente'] as const;
export const ROUTE_STATUSES = ['brouillon', 'planifiee', 'en_cours', 'terminee', 'annulee'] as const;
export const EMPLOYEE_STATUSES = ['actif', 'absent', 'desactive'] as const;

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
  converti: 'Converti en commande',
};

export const DELIVERY_STATUS_LABELS: Record<string, string> = {
  a_planifier: 'À planifier',
  planifiee: 'Planifiée',
  en_cours: 'En cours',
  livree: 'Livrée',
  echec: 'Échec de livraison',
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

export type LineInput = {
  id?: string;
  productId?: string | null;
  reference?: string | null;
  label: string;
  unit?: string | null;
  quantity: number;
  unitPrice: number;
  discountPct?: number;
  vatRate?: number;
};

export function computeTotals(lines: LineInput[]) {
  let ht = 0;
  let vat = 0;
  for (const line of lines) {
    const gross = (Number(line.quantity) || 0) * (Number(line.unitPrice) || 0);
    const net = gross * (1 - (Number(line.discountPct) || 0) / 100);
    ht += net;
    vat += net * ((Number(line.vatRate) ?? 20) / 100);
  }
  return { totalHt: round2(ht), totalVat: round2(vat), totalTtc: round2(ht + vat) };
}

export function nextNumber(prefix: string, table: string, column: string) {
  const year = new Date().getFullYear();
  const pattern = `${prefix}-${year}-%`;
  const rows = q<Record<string, string>>(
    `SELECT ${column} AS value FROM ${table} WHERE ${column} LIKE ?`,
    pattern,
  );
  let max = 0;
  for (const row of rows) {
    const match = /\d+$/.exec(String(row.value ?? ''));
    if (match) max = Math.max(max, Number(match[0]));
  }
  return `${prefix}-${year}-${String(max + 1).padStart(4, '0')}`;
}

export function replaceLines(
  table: 'order_lines' | 'quote_lines',
  parentKey: 'orderId' | 'quoteId',
  parentId: string,
  lines: LineInput[],
) {
  run(`DELETE FROM ${table} WHERE ${parentKey} = ?`, parentId);
  lines.forEach((line, index) => {
    insert(table, {
      id: uid(),
      [parentKey]: parentId,
      position: index,
      productId: line.productId ?? null,
      reference: line.reference ?? null,
      label: line.label,
      unit: line.unit ?? 'unité',
      quantity: Number(line.quantity) || 0,
      unitPrice: Number(line.unitPrice) || 0,
      discountPct: Number(line.discountPct) || 0,
      vatRate: Number(line.vatRate ?? 20),
    });
  });
}

export function getLines(table: 'order_lines' | 'quote_lines', parentKey: 'orderId' | 'quoteId', parentId: string) {
  return q<Row>(`SELECT * FROM ${table} WHERE ${parentKey} = ? ORDER BY position`, parentId);
}

/* ----------------------------- Automatisations ---------------------------- */

/** Garantit qu'une automatisation ne s'exécute qu'une fois par clé. */
export function once(dedupeKey: string, kind: string, detail?: string): boolean {
  try {
    insert('automation_log', { id: uid(), dedupeKey, kind, detail: detail ?? null, createdAt: nowIso() });
    return true;
  } catch {
    return false;
  }
}

export type NotifyInput = {
  userId: string;
  type: string;
  title: string;
  body?: string;
  link?: string;
  dedupeKey?: string;
};

export function notify(input: NotifyInput) {
  if (!input.userId) return;
  try {
    insert('notifications', {
      id: uid(),
      userId: input.userId,
      type: input.type,
      title: input.title,
      body: input.body ?? null,
      link: input.link ?? null,
      readAt: null,
      dedupeKey: input.dedupeKey ?? null,
      createdAt: nowIso(),
    });
  } catch {
    /* doublon ignoré */
  }
}

export function usersWithRoles(roles: string[]) {
  if (roles.length === 0) return [];
  return q<Row>(
    `SELECT * FROM users WHERE deletedAt IS NULL AND active = 1 AND role IN (${roles.map(() => '?').join(',')})`,
    ...roles,
  );
}

export function notifyRoles(roles: string[], payload: Omit<NotifyInput, 'userId'>) {
  for (const user of usersWithRoles(roles)) {
    notify({ ...payload, userId: user.id });
  }
}

export function createDeliveryForOrder(orderId: string, options: { lines?: LineInput[]; plannedDate?: string; slot?: string } = {}) {
  const order = one<Row>('SELECT * FROM orders WHERE id = ? AND deletedAt IS NULL', orderId);
  if (!order) return null;
  const client = one<Row>('SELECT * FROM clients WHERE id = ?', order.clientId);
  const id = uid();
  insert('deliveries', {
    id,
    number: nextNumber('LIV', 'deliveries', 'number'),
    orderId,
    clientId: order.clientId,
    address: order.deliveryAddress ?? (client ? `${client.address ?? ''}, ${client.city ?? ''}` : ''),
    contact: client?.contactName ?? null,
    phone: client?.phone ?? null,
    plannedDate: options.plannedDate ?? order.expectedDate ?? null,
    slot: options.slot ?? null,
    driverId: null,
    vehicle: null,
    instructions: null,
    status: 'a_planifier',
    deliveredAt: null,
    receiverName: null,
    comment: null,
    failureReason: null,
    position: 0,
    createdAt: nowIso(),
    updatedAt: nowIso(),
    version: 1,
    deletedAt: null,
  });

  const lines =
    options.lines && options.lines.length > 0
      ? options.lines
      : getLines('order_lines', 'orderId', orderId).map((line) => ({
          label: line.label,
          unit: line.unit,
          quantity: line.quantity,
          unitPrice: line.unitPrice,
          productId: line.productId,
        }));

  for (const line of lines) {
    insert('delivery_lines', {
      id: uid(),
      deliveryId: id,
      orderLineId: null,
      label: line.label,
      unit: line.unit ?? 'unité',
      quantity: Number(line.quantity) || 0,
    });
  }
  return id;
}

export function recalcOrderStatus(orderId: string) {
  const order = one<Row>('SELECT * FROM orders WHERE id = ? AND deletedAt IS NULL', orderId);
  if (!order) return;
  const deliveries = q<Row>('SELECT status FROM deliveries WHERE orderId = ? AND deletedAt IS NULL', orderId);
  const active = deliveries.filter((d) => d.status !== 'annulee');
  if (active.length === 0) return;
  const allDelivered = active.every((d) => d.status === 'livree');
  const someDelivered = active.some((d) => d.status === 'livree');
  const moving = active.some((d) => ['en_cours', 'planifiee'].includes(d.status));
  let next = order.status;
  if (allDelivered) next = 'livree';
  else if (someDelivered) next = 'partiellement_livree';
  else if (moving && ['validee', 'en_preparation'].includes(order.status)) next = 'a_livrer';
  if (next !== order.status) {
    patch('orders', orderId, { status: next });
    once(`order-status:${orderId}:${next}`, 'order_status', `Commande ${order.number} → ${next}`);
  }
}

export function applyOrderStatus(orderId: string, status: string, actorId?: string) {
  const order = one<Row>('SELECT * FROM orders WHERE id = ? AND deletedAt IS NULL', orderId);
  if (!order) return;
  const extra: Row = { status };
  if (status === 'validee' && !order.validatedAt) extra.validatedAt = nowIso();
  patch('orders', orderId, extra);

  if (status === 'validee') {
    const created = once(`order-validated:${orderId}`, 'delivery_creation', `Commande ${order.number} : livraison générée`);
    if (created) {
      const existing = one<Row>('SELECT id FROM deliveries WHERE orderId = ? AND deletedAt IS NULL', orderId);
      if (!existing) {
        const deliveryId = createDeliveryForOrder(orderId);
        if (deliveryId) {
          const delivery = one<Row>('SELECT * FROM deliveries WHERE id = ?', deliveryId);
          notifyRoles(['admin', 'gerant', 'livreur'], {
            type: 'delivery_created',
            title: `Livraison ${delivery?.number} créée`,
            body: `Commande ${order.number} validée : une livraison a été générée automatiquement.`,
            link: `/livraisons?delivery=${deliveryId}`,
            dedupeKey: `delivery-created:${deliveryId}`,
          });
        }
      }
    }
  }

  if (status === 'a_valider') {
    notifyRoles(['admin', 'gerant'], {
      type: 'order_to_validate',
      title: `Commande ${order.number} à valider`,
      body: 'Une commande attend votre validation.',
      link: `/commandes?order=${orderId}`,
      dedupeKey: `order-to-validate:${orderId}`,
    });
  }
  void actorId;
}

export function applyDeliveryStatus(deliveryId: string, status: string, extra: Row = {}) {
  const delivery = one<Row>('SELECT * FROM deliveries WHERE id = ? AND deletedAt IS NULL', deliveryId);
  if (!delivery) return null;
  const data: Row = { status, ...extra };
  if (status === 'livree') data.deliveredAt = extra.deliveredAt ?? nowIso();
  patch('deliveries', deliveryId, data);
  const updated = one<Row>('SELECT * FROM deliveries WHERE id = ?', deliveryId);

  if (status === 'planifiee' && updated?.driverId) {
    const guard = once(`delivery-task:${deliveryId}`, 'driver_task', `Livraison ${delivery.number} : tâche chauffeur`);
    if (guard) {
      const driver = one<Row>('SELECT * FROM employees WHERE id = ?', updated.driverId);
      const client = updated.clientId ? one<Row>('SELECT * FROM clients WHERE id = ?', updated.clientId) : undefined;
      const taskId = uid();
      insert('tasks', {
        id: taskId,
        title: `Livraison ${delivery.number} — ${client?.name ?? 'client'}`,
        description: `Créneau ${updated.slot ?? 'à définir'} le ${updated.plannedDate ?? 'date à définir'}. ${updated.instructions ?? ''}`.trim(),
        assigneeId: updated.driverId,
        dueDate: updated.plannedDate ? `${updated.plannedDate}T08:00:00.000Z` : nowIso(),
        priority: 'haute',
        status: 'a_faire',
        category: 'Livraisons',
        createdBy: null,
        completedAt: null,
        createdAt: nowIso(),
        updatedAt: nowIso(),
        version: 1,
        deletedAt: null,
      });
      notify({
        userId: (one<Row>('SELECT id FROM users WHERE employeeId = ? AND deletedAt IS NULL', updated.driverId)?.id as string) ?? '',
        type: 'task_assigned',
        title: 'Nouvelle mission de livraison',
        body: `Livraison ${delivery.number} — ${client?.name ?? ''} (${updated.slot ?? 'créneau à définir'})`,
        link: `/livraisons?delivery=${deliveryId}`,
        dedupeKey: `driver-task-notify:${deliveryId}`,
      });
      void driver;
    }
  }

  if (status === 'echec') {
    notifyRoles(['admin', 'gerant'], {
      type: 'delivery_failed',
      title: `Échec de livraison ${delivery.number}`,
      body: extra.failureReason ? `Motif : ${extra.failureReason}` : 'Une livraison a échoué.',
      link: `/livraisons?delivery=${deliveryId}`,
      dedupeKey: `delivery-failed:${deliveryId}`,
    });
  }

  if (updated?.orderId) recalcOrderStatus(updated.orderId);
  return updated;
}

/* ------------------------------ Notifications ----------------------------- */

function todayStr() {
  return new Date().toISOString().slice(0, 10);
}

/** Balaye l'activité et génère les notifications attendues (idempotent). */
export function sweepNotifications() {
  const today = todayStr();
  const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  const orangeDays = Number(setting('taskThresholdOrangeDays', 3));

  const tasks = q<Row>(
    `SELECT t.*, e.firstName, e.lastName FROM tasks t
     LEFT JOIN employees e ON e.id = t.assigneeId
     WHERE t.deletedAt IS NULL AND t.status != 'terminee' AND t.dueDate IS NOT NULL`,
  );
  for (const task of tasks) {
    const due = new Date(task.dueDate).getTime();
    const days = Math.ceil((due - Date.now()) / 86400000);
    const owner = task.assigneeId
      ? one<Row>('SELECT id FROM users WHERE employeeId = ? AND deletedAt IS NULL', task.assigneeId)
      : undefined;
    if (!owner) continue;
    if (days < 0) {
      notify({
        userId: owner.id,
        type: 'task_overdue',
        title: `Tâche en retard : ${task.title}`,
        body: `Échéance dépassée depuis ${Math.abs(days)} jour(s).`,
        link: `/taches?task=${task.id}`,
        dedupeKey: `task-overdue:${task.id}`,
      });
    } else if (days <= orangeDays) {
      notify({
        userId: owner.id,
        type: 'task_due_soon',
        title: `Échéance proche : ${task.title}`,
        body: days === 0 ? "À rendre aujourd'hui." : `À rendre dans ${days} jour(s).`,
        link: `/taches?task=${task.id}`,
        dedupeKey: `task-due-soon:${task.id}`,
      });
    }
  }

  const deliveries = q<Row>('SELECT * FROM deliveries WHERE deletedAt IS NULL');
  for (const delivery of deliveries) {
    const driverUser = delivery.driverId
      ? one<Row>('SELECT id FROM users WHERE employeeId = ? AND deletedAt IS NULL', delivery.driverId)
      : undefined;
    if (delivery.plannedDate === today && ['planifiee', 'en_cours', 'a_planifier'].includes(delivery.status)) {
      if (driverUser) {
        notify({
          userId: driverUser.id,
          type: 'delivery_today',
          title: `Livraison du jour ${delivery.number}`,
          body: `Créneau ${delivery.slot ?? 'à définir'} — ${delivery.address ?? ''}`,
          link: `/livraisons?delivery=${delivery.id}`,
          dedupeKey: `delivery-today:${delivery.id}:${today}`,
        });
      }
    }
    if (
      delivery.plannedDate &&
      delivery.plannedDate < today &&
      ['a_planifier', 'planifiee', 'en_cours', 'reportee'].includes(delivery.status)
    ) {
      notifyRoles(['admin', 'gerant', 'livreur'], {
        type: 'delivery_late',
        title: `Livraison en retard ${delivery.number}`,
        body: `Prévue le ${delivery.plannedDate}, toujours au statut « ${DELIVERY_STATUS_LABELS[delivery.status] ?? delivery.status} ».`,
        link: `/livraisons?delivery=${delivery.id}`,
        dedupeKey: `delivery-late:${delivery.id}`,
      });
    }
    if (delivery.status === 'planifiee' && delivery.plannedDate === tomorrow && driverUser) {
      notify({
        userId: driverUser.id,
        type: 'delivery_upcoming',
        title: `Livraison demain ${delivery.number}`,
        body: `Créneau ${delivery.slot ?? 'à définir'}.`,
        link: `/livraisons?delivery=${delivery.id}`,
        dedupeKey: `delivery-tomorrow:${delivery.id}`,
      });
    }
  }

  const orders = q<Row>("SELECT * FROM orders WHERE deletedAt IS NULL AND status = 'a_valider'");
  for (const order of orders) {
    notifyRoles(['admin', 'gerant'], {
      type: 'order_to_validate',
      title: `Commande ${order.number} à valider`,
      body: 'Une commande attend votre validation.',
      link: `/commandes?order=${order.id}`,
      dedupeKey: `order-to-validate:${order.id}`,
    });
  }

  const quotes = q<Row>("SELECT * FROM quotes WHERE deletedAt IS NULL AND status = 'envoye'");
  for (const quote of quotes) {
    if (quote.validUntil && quote.validUntil < today) continue;
    const owner = quote.salesRepId
      ? one<Row>('SELECT id FROM users WHERE employeeId = ? AND deletedAt IS NULL', quote.salesRepId)
      : undefined;
    if (owner) {
      notify({
        userId: owner.id,
        type: 'quote_pending',
        title: `Devis ${quote.number} en attente`,
        body: 'Le client n\'a pas encore répondu au devis envoyé.',
        link: `/devis?quote=${quote.id}`,
        dedupeKey: `quote-pending:${quote.id}`,
      });
    }
  }
}

export function quoteExpired(quote: Row) {
  return Boolean(quote.validUntil) && quote.validUntil < todayStr() && ['envoye', 'brouillon'].includes(quote.status);
}

export function dashboardData(userId: string) {
  const today = todayStr();
  const thresholds = {
    yellow: Number(setting('taskThresholdYellowDays', 7)),
    orange: Number(setting('taskThresholdOrangeDays', 3)),
  };

  const openTasks = q<Row>(
    `SELECT * FROM tasks WHERE deletedAt IS NULL AND status != 'terminee' AND dueDate IS NOT NULL`,
  );
  const overdueTasks = openTasks.filter((t) => String(t.dueDate).slice(0, 10) < today);
  const todayTasks = openTasks.filter((t) => String(t.dueDate).slice(0, 10) === today);

  const ordersInProgress = q<Row>(
    `SELECT * FROM orders WHERE deletedAt IS NULL AND status IN ('validee','en_preparation','a_livrer','partiellement_livree') ORDER BY expectedDate`,
  );
  const ordersToProcess = q<Row>(
    `SELECT * FROM orders WHERE deletedAt IS NULL AND status IN ('brouillon','a_valider') ORDER BY createdAt DESC`,
  );
  const quotesPending = q<Row>(
    `SELECT * FROM quotes WHERE deletedAt IS NULL AND status = 'envoye' ORDER BY validUntil`,
  );
  const deliveriesToday = q<Row>(
    `SELECT * FROM deliveries WHERE deletedAt IS NULL AND plannedDate = ? AND status NOT IN ('livree','annulee')`,
    today,
  );
  const deliveriesLate = q<Row>(
    `SELECT * FROM deliveries WHERE deletedAt IS NULL AND plannedDate < ? AND status NOT IN ('livree','annulee','echec')`,
    today,
  );
  const employees = q<Row>('SELECT * FROM employees WHERE deletedAt IS NULL');
  const available = employees.filter((e) => e.status === 'actif');
  const busyIds = new Set<string>([
    ...q<Row>(`SELECT assigneeId FROM tasks WHERE deletedAt IS NULL AND status IN ('en_cours','en_revue') AND assigneeId IS NOT NULL`).map((r) => r.assigneeId as string),
    ...q<Row>(`SELECT driverId FROM deliveries WHERE deletedAt IS NULL AND status IN ('planifiee','en_cours') AND driverId IS NOT NULL`).map((r) => r.driverId as string),
  ]);
  const busy = employees.filter((e) => busyIds.has(e.id));

  const recent = q<Row>(
    `SELECT * FROM audit_log ORDER BY at DESC LIMIT 12`,
  );

  // Comparaison des employés : tâches, livraisons et chiffre d'affaires par personne.
  const employeeCompare = q<Row>(
    `SELECT e.id, e.firstName, e.lastName, e.jobTitle, e.status,
       (SELECT COUNT(*) FROM tasks t WHERE t.assigneeId = e.id AND t.deletedAt IS NULL) AS tasksTotal,
       (SELECT COUNT(*) FROM tasks t WHERE t.assigneeId = e.id AND t.deletedAt IS NULL AND t.status = 'terminee') AS tasksDone,
       (SELECT COUNT(*) FROM tasks t WHERE t.assigneeId = e.id AND t.deletedAt IS NULL AND t.status != 'terminee'
          AND t.dueDate IS NOT NULL AND substr(t.dueDate, 1, 10) < ?) AS tasksLate,
       (SELECT COUNT(*) FROM deliveries d WHERE d.driverId = e.id AND d.deletedAt IS NULL AND d.status = 'livree') AS deliveriesDone,
       (SELECT COUNT(*) FROM deliveries d WHERE d.driverId = e.id AND d.deletedAt IS NULL AND d.status = 'echec') AS deliveriesFailed,
       (SELECT COUNT(*) FROM orders o WHERE o.salesRepId = e.id AND o.deletedAt IS NULL AND o.status NOT IN ('brouillon','annulee')) AS ordersCount,
       (SELECT COALESCE(SUM(o.totalHt), 0) FROM orders o WHERE o.salesRepId = e.id AND o.deletedAt IS NULL AND o.status NOT IN ('brouillon','annulee')) AS revenueHt
     FROM employees e
     WHERE e.deletedAt IS NULL
     ORDER BY e.firstName, e.lastName`,
    today,
  ).map((row) => ({
    id: row.id,
    firstName: row.firstName,
    lastName: row.lastName,
    jobTitle: row.jobTitle,
    status: row.status,
    tasksTotal: Number(row.tasksTotal ?? 0),
    tasksDone: Number(row.tasksDone ?? 0),
    tasksLate: Number(row.tasksLate ?? 0),
    deliveriesDone: Number(row.deliveriesDone ?? 0),
    deliveriesFailed: Number(row.deliveriesFailed ?? 0),
    ordersCount: Number(row.ordersCount ?? 0),
    revenueHt: Number(row.revenueHt ?? 0),
    tasksRate: Number(row.tasksTotal) > 0 ? Math.round((Number(row.tasksDone) / Number(row.tasksTotal)) * 100) : 0,
  }));

  const user = one<Row>('SELECT * FROM users WHERE id = ?', userId);
  const myTasks = user?.employeeId
    ? q<Row>(
        `SELECT * FROM tasks WHERE deletedAt IS NULL AND assigneeId = ? AND status != 'terminee' ORDER BY dueDate LIMIT 8`,
        user.employeeId,
      )
    : [];

  return {
    thresholds,
    counts: {
      tasksOverdue: overdueTasks.length,
      tasksToday: todayTasks.length,
      ordersInProgress: ordersInProgress.length,
      ordersToProcess: ordersToProcess.length,
      quotesPending: quotesPending.length,
      deliveriesToday: deliveriesToday.length,
      deliveriesLate: deliveriesLate.length,
      employeesAvailable: available.length,
      employeesBusy: busy.length,
    },
    lists: {
      tasksOverdue: overdueTasks.slice(0, 6),
      tasksToday: todayTasks.slice(0, 6),
      ordersInProgress: ordersInProgress.slice(0, 6),
      ordersToProcess: ordersToProcess.slice(0, 6),
      quotesPending: quotesPending.slice(0, 6),
      deliveriesToday: deliveriesToday.slice(0, 6),
      deliveriesLate: deliveriesLate.slice(0, 6),
      employeesBusy: busy.slice(0, 8),
      employeesAvailable: available.slice(0, 8),
      myTasks,
    },
    recent,
    employeeCompare,
  };
}

export function recentActivity(limit = 12) {
  return q<Row>('SELECT * FROM audit_log ORDER BY at DESC LIMIT ?', limit);
}

export function applyQuoteStatus(quoteId: string, status: string) {
  const quote = one<Row>('SELECT * FROM quotes WHERE id = ? AND deletedAt IS NULL', quoteId);
  if (!quote) return;
  patch('quotes', quoteId, { status });
  if (status === 'accepte') {
    notifyRoles(['admin', 'gerant'], {
      type: 'quote_accepted',
      title: `Devis ${quote.number} accepté`,
      body: 'Convertissez-le en commande en un clic depuis le module Devis.',
      link: `/devis?quote=${quoteId}`,
      dedupeKey: `quote-accepted:${quoteId}`,
    });
  }
}

export function convertQuoteToOrder(quoteId: string, actorId?: string) {
  const quote = one<Row>('SELECT * FROM quotes WHERE id = ? AND deletedAt IS NULL', quoteId);
  if (!quote) return { error: 'Devis introuvable.' as const };
  if (quote.convertedOrderId) return { error: 'Ce devis a déjà été converti.', orderId: quote.convertedOrderId };
  const lines = getLines('quote_lines', 'quoteId', quoteId);
  if (lines.length === 0) return { error: 'Le devis ne contient aucune ligne.' };

  return transaction(() => {
    const orderId = uid();
    const number = nextNumber('CMD', 'orders', 'number');
    insert('orders', {
      id: orderId,
      number,
      clientId: quote.clientId,
      salesRepId: quote.salesRepId,
      orderDate: new Date().toISOString().slice(0, 10),
      expectedDate: new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10),
      deliveryAddress: null,
      notes: quote.notes,
      status: 'brouillon',
      totalHt: quote.totalHt,
      totalVat: quote.totalVat,
      totalTtc: quote.totalTtc,
      validatedAt: null,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      version: 1,
      deletedAt: null,
    });
    for (const line of lines) {
      insert('order_lines', {
        id: uid(),
        orderId,
        position: line.position,
        productId: line.productId,
        reference: line.reference,
        label: line.label,
        unit: line.unit,
        quantity: line.quantity,
        unitPrice: line.unitPrice,
        discountPct: line.discountPct,
        vatRate: line.vatRate,
      });
    }
    patch('quotes', quoteId, { status: 'converti', convertedOrderId: orderId });
    once(`quote-converted:${quoteId}`, 'quote_conversion', `Devis ${quote.number} converti en ${number}`);
    notifyRoles(['admin', 'gerant', 'commercial'], {
      type: 'quote_converted',
      title: `Devis ${quote.number} converti`,
      body: `Nouvelle commande ${number} créée depuis le devis.`,
      link: `/commandes?order=${orderId}`,
      dedupeKey: `quote-converted:${quoteId}`,
    });
    void actorId;
    return { orderId, number };
  });
}

export function deadlineState(dueDate: string | null, status: string, yellow: number, orange: number): 'done' | 'late' | 'orange' | 'yellow' | 'green' {
  if (status === 'terminee') return 'done';
  if (!dueDate) return 'green';
  const today = todayStr();
  const due = String(dueDate).slice(0, 10);
  if (due < today) return 'late';
  const diff = Math.round((new Date(`${due}T00:00:00Z`).getTime() - new Date(`${today}T00:00:00Z`).getTime()) / 86400000);
  if (diff <= orange) return 'orange';
  if (diff <= yellow) return 'yellow';
  return 'green';
}
