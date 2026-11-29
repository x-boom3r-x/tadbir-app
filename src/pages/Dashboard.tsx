import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import { SortableContext, arrayMove, rectSortingStrategy, useSortable } from '@dnd-kit/sortable';
import { api } from '../lib/api';
import { useMe, usePrefs } from '../lib/hooks';
import { cx, dateFr, dayMonth, money, relativeDays, DELIVERY_STATUS_LABELS, ORDER_STATUS_LABELS } from '../lib/format';
import { Avatar, Badge, Button, Card, EmptyState, Loading, PageHeader, StatusBadge, Tabs } from '../components/ui';
import { Icon, type IconName } from '../components/Icons';
import type { Dashboard as DashboardData, Prefs } from '../lib/types';

type WidgetDef = {
  id: string;
  title: string;
  icon: IconName;
  link: string;
  countKey?: string;
  defaultSpan: 1 | 2 | 3;
  defaultHeight: 1 | 2;
};

const WIDGETS: WidgetDef[] = [
  { id: 'tasksOverdue', title: 'Tâches en retard', icon: 'warning', link: '/taches', countKey: 'tasksOverdue', defaultSpan: 1, defaultHeight: 1 },
  { id: 'tasksToday', title: "Tâches à effectuer aujourd'hui", icon: 'tasks', link: '/taches', countKey: 'tasksToday', defaultSpan: 1, defaultHeight: 1 },
  { id: 'ordersInProgress', title: 'Commandes en cours', icon: 'orders', link: '/commandes', countKey: 'ordersInProgress', defaultSpan: 1, defaultHeight: 1 },
  { id: 'ordersToProcess', title: 'Commandes à traiter', icon: 'file', link: '/commandes', countKey: 'ordersToProcess', defaultSpan: 1, defaultHeight: 1 },
  { id: 'quotesPending', title: 'Devis en attente', icon: 'quotes', link: '/devis', countKey: 'quotesPending', defaultSpan: 1, defaultHeight: 1 },
  { id: 'deliveriesToday', title: "Livraisons prévues aujourd'hui", icon: 'deliveries', link: '/livraisons', countKey: 'deliveriesToday', defaultSpan: 1, defaultHeight: 1 },
  { id: 'deliveriesLate', title: 'Livraisons en retard', icon: 'clock', link: '/livraisons', countKey: 'deliveriesLate', defaultSpan: 1, defaultHeight: 1 },
  { id: 'employees', title: 'Employés disponibles / occupés', icon: 'people', link: '/personnel', defaultSpan: 1, defaultHeight: 2 },
  { id: 'myTasks', title: 'Mes tâches', icon: 'user', link: '/taches?view=mine', defaultSpan: 1, defaultHeight: 2 },
  { id: 'employeeCompare', title: 'Comparaison des employés', icon: 'people', link: '/personnel', defaultSpan: 2, defaultHeight: 2 },
  { id: 'activity', title: 'Activité récente', icon: 'clock', link: '/notifications', defaultSpan: 1, defaultHeight: 2 },
];

function WidgetShell({
  widget,
  span,
  height,
  count,
  children,
  onSize,
}: {
  widget: WidgetDef;
  span: number;
  height: number;
  count?: number;
  children: React.ReactNode;
  onSize: (span: number, height: number) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: widget.id });
  const style = transform
    ? { transform: `translate3d(${Math.round(transform.x)}px, ${Math.round(transform.y)}px, 0)`, transition }
    : { transition };

  return (
    <section
      ref={setNodeRef}
      style={style}
      className={cx(
        'flex flex-col rounded-xl border border-line bg-white shadow-[0_1px_2px_rgba(16,24,39,0.04)]',
        span === 2 && 'sm:col-span-2',
        span === 3 && 'sm:col-span-2 xl:col-span-3',
        isDragging && 'z-10 ring-2 ring-brand/30',
      )}
    >
      <header className="flex items-center gap-2 border-b border-line/70 px-3.5 py-2.5">
        <button
          type="button"
          {...attributes}
          {...listeners}
          aria-label="Déplacer le widget"
          className="cursor-grab rounded p-0.5 text-slate-300 transition hover:bg-slate-100 hover:text-slate-500 active:cursor-grabbing"
        >
          <Icon name="grip" size={14} />
        </button>
        <span className="flex h-6 w-6 items-center justify-center rounded-md bg-slate-100 text-slate-500">
          <Icon name={widget.icon} size={13} />
        </span>
        <h2 className="min-w-0 flex-1 truncate text-xs font-semibold uppercase tracking-wide text-slate-500">{widget.title}</h2>
        {count !== undefined && (
          <span className={cx('rounded px-1.5 py-0.5 text-[11px] font-semibold', count > 0 ? 'bg-brand-soft text-brand-600' : 'bg-slate-100 text-slate-400')}>
            {count}
          </span>
        )}
        <div className="flex items-center gap-0.5 opacity-0 transition group-hover:opacity-100 hover:opacity-100">
          <button
            type="button"
            title="Réduire la largeur"
            onClick={() => onSize(Math.max(1, span - 1), height)}
            className="rounded px-1 text-[10px] text-slate-400 hover:bg-slate-100"
          >
            S
          </button>
          <button
            type="button"
            title="Élargir"
            onClick={() => onSize(Math.min(3, span + 1), height)}
            className="rounded px-1 text-[10px] text-slate-400 hover:bg-slate-100"
          >
            L
          </button>
          <button
            type="button"
            title="Changer la hauteur"
            onClick={() => onSize(span, height === 1 ? 2 : 1)}
            className="rounded px-1 text-[10px] text-slate-400 hover:bg-slate-100"
          >
            H
          </button>
        </div>
        <Link to={widget.link} className="flex h-6 w-6 items-center justify-center rounded text-slate-400 transition hover:bg-slate-100 hover:text-brand" title="Ouvrir le module">
          <Icon name="arrowRight" size={14} />
        </Link>
      </header>
      <div className={cx('tadbir-scroll flex-1 overflow-y-auto px-3.5 py-2.5', height === 1 ? 'max-h-52' : 'max-h-[420px]')}>{children}</div>
    </section>
  );
}

type CompareMetric = 'tasks' | 'deliveries' | 'revenue';

const COMPARE_METRICS = [
  { value: 'tasks', label: 'Tâches terminées' },
  { value: 'deliveries', label: 'Livraisons' },
  { value: 'revenue', label: "Chiffre d'affaires" },
];

function EmployeeCompare({ rows, currency }: { rows: DashboardData['employeeCompare']; currency: string }) {
  const [metric, setMetric] = useState<CompareMetric>('tasks');

  if (!rows.length) {
    return (
      <EmptyState
        icon="people"
        title="Aucun employé à comparer"
        message="Ajoutez votre personnel, ou importez la feuille « employees » depuis Google Sheets."
      />
    );
  }

  const valueOf = (row: DashboardData['employeeCompare'][number]) =>
    metric === 'tasks' ? row.tasksDone : metric === 'deliveries' ? row.deliveriesDone : row.revenueHt;
  const labelOf = (row: DashboardData['employeeCompare'][number]) =>
    metric === 'tasks'
      ? `${row.tasksDone}/${row.tasksTotal}`
      : metric === 'deliveries'
        ? String(row.deliveriesDone)
        : money(row.revenueHt, currency);
  const sorted = [...rows].sort((a, b) => valueOf(b) - valueOf(a));
  const max = Math.max(1, ...sorted.map(valueOf));

  return (
    <div className="space-y-2">
      <Tabs value={metric} onChange={(next) => setMetric(next as CompareMetric)} items={COMPARE_METRICS} />
      <ul className="space-y-2">
        {sorted.map((row) => (
          <li key={row.id} className="flex items-start gap-2">
            <Avatar name={`${row.firstName} ${row.lastName}`} size="xs" />
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-2">
                <span className="truncate text-[11px] font-medium text-ink">
                  {row.firstName} {row.lastName}
                </span>
                <span className="shrink-0 text-[11px] tabular-nums text-muted">{labelOf(row)}</span>
              </div>
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100">
                <div className="h-full rounded-full bg-brand" style={{ width: `${Math.round((valueOf(row) / max) * 100)}%` }} />
              </div>
              <p className="mt-0.5 truncate text-[10px] text-slate-400">
                {row.jobTitle ?? row.status}
                {row.tasksLate > 0 ? ` · ${row.tasksLate} en retard` : ''}
                {row.deliveriesFailed > 0 ? ` · ${row.deliveriesFailed} échec(s)` : ''}
                {row.ordersCount > 0 ? ` · ${row.ordersCount} commande(s)` : ''}
              </p>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function Dashboard() {
  const { data: me } = useMe();
  const { data: prefs } = usePrefs();
  const queryClient = useQueryClient();
  const currency = me?.settings.currency ?? 'MAD';
  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['dashboard'],
    queryFn: () => api.get<DashboardData>('/dashboard'),
    refetchInterval: 90_000,
  });

  const [layout, setLayout] = useState<{ id: string; span: number; height: number }[]>([]);

  useEffect(() => {
    const saved = prefs?.widgets ?? [];
    const base = WIDGETS.map((widget) => {
      const match = saved.find((entry) => entry.id === widget.id);
      return { id: widget.id, span: match?.span ?? widget.defaultSpan, height: match?.height ?? widget.defaultHeight };
    });
    const ordered = [
      ...saved.filter((entry) => WIDGETS.some((widget) => widget.id === entry.id)).map((entry) => base.find((item) => item.id === entry.id)!),
      ...base.filter((item) => !saved.some((entry) => entry.id === item.id)),
    ];
    setLayout(ordered);
  }, [prefs?.widgets]);

  const save = useMutation({
    mutationFn: (widgets: { id: string; span: number; height: number }[]) => api.put<Prefs>('/prefs', { widgets }),
    onSuccess: (data) => queryClient.setQueryData(['prefs'], data),
  });

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));

  const onDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = layout.findIndex((item) => item.id === active.id);
    const newIndex = layout.findIndex((item) => item.id === over.id);
    if (oldIndex === -1 || newIndex === -1) return;
    const next = arrayMove(layout, oldIndex, newIndex);
    setLayout(next);
    save.mutate(next);
  };

  const onSize = (id: string, span: number, height: number) => {
    const next = layout.map((item) => (item.id === id ? { ...item, span, height } : item));
    setLayout(next);
    save.mutate(next);
  };

  const orderedWidgets = useMemo(
    () =>
      layout
        .map((entry) => {
          const widget = WIDGETS.find((item) => item.id === entry.id);
          return widget ? { widget, span: entry.span, height: entry.height } : null;
        })
        .filter((entry): entry is { widget: WidgetDef; span: number; height: number } => Boolean(entry)),
    [layout],
  );

  if (isLoading) return <Loading />;
  if (isError) {
    return (
      <Card title="Tableau de bord indisponible">
        <p className="text-sm text-red-600">{error instanceof Error ? error.message : 'Erreur inconnue'}</p>
      </Card>
    );
  }
  if (!data) return null;

  const renderWidget = (widget: WidgetDef) => {
    const counts = data.counts;
    const lists = data.lists;

    switch (widget.id) {
      case 'tasksOverdue':
      case 'tasksToday': {
        const rows = widget.id === 'tasksOverdue' ? lists.tasksOverdue : lists.tasksToday;
        if (!rows?.length) return <EmptyState icon="checkCircle" title={widget.id === 'tasksOverdue' ? 'Aucune tâche en retard' : 'Rien pour aujourd\'hui'} />;
        return (
          <ul className="divide-y divide-line/60">
            {rows.map((task: any) => (
              <li key={task.id}>
                <Link to={`/taches?task=${task.id}`} className="flex items-start gap-2 py-1.5 hover:opacity-80">
                  <span className={cx('mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full', widget.id === 'tasksOverdue' ? 'bg-red-500' : 'bg-amber-400')} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs font-medium text-ink">{task.title}</span>
                    <span className="block text-[11px] text-muted">
                      {dateFr(task.dueDate)} · {relativeDays(task.dueDate)}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        );
      }
      case 'ordersInProgress':
      case 'ordersToProcess': {
        const rows = widget.id === 'ordersInProgress' ? lists.ordersInProgress : lists.ordersToProcess;
        if (!rows?.length) return <EmptyState icon="orders" title="Aucune commande" />;
        return (
          <ul className="divide-y divide-line/60">
            {rows.map((order: any) => (
              <li key={order.id}>
                <Link to={`/commandes?order=${order.id}`} className="flex items-center gap-2 py-1.5 hover:opacity-80">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs font-medium text-ink">{order.number}</span>
                    <span className="block truncate text-[11px] text-muted">{order.clientName ?? ''}</span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="block text-[11px] font-medium text-ink">{money(order.totalTtc, currency)}</span>
                    <StatusBadge status={order.status} label={ORDER_STATUS_LABELS[order.status]} />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        );
      }
      case 'quotesPending': {
        const rows = lists.quotesPending ?? [];
        if (!rows.length) return <EmptyState icon="quotes" title="Aucun devis en attente" />;
        return (
          <ul className="divide-y divide-line/60">
            {rows.map((quote: any) => (
              <li key={quote.id}>
                <Link to={`/devis?quote=${quote.id}`} className="flex items-center justify-between gap-2 py-1.5 hover:opacity-80">
                  <span className="min-w-0">
                    <span className="block truncate text-xs font-medium text-ink">{quote.number}</span>
                    <span className="block truncate text-[11px] text-muted">{quote.clientName ?? ''}</span>
                  </span>
                  <span className="shrink-0 text-[11px] text-muted">validité {dateFr(quote.validUntil)}</span>
                </Link>
              </li>
            ))}
          </ul>
        );
      }
      case 'deliveriesToday':
      case 'deliveriesLate': {
        const rows = widget.id === 'deliveriesToday' ? lists.deliveriesToday : lists.deliveriesLate;
        if (!rows?.length) return <EmptyState icon="deliveries" title={widget.id === 'deliveriesLate' ? 'Aucun retard' : 'Aucune livraison aujourd\'hui'} />;
        return (
          <ul className="divide-y divide-line/60">
            {rows.map((delivery: any) => (
              <li key={delivery.id}>
                <Link to={`/livraisons?delivery=${delivery.id}`} className="flex items-start justify-between gap-2 py-1.5 hover:opacity-80">
                  <span className="min-w-0">
                    <span className="block truncate text-xs font-medium text-ink">{delivery.clientName ?? delivery.number}</span>
                    <span className="block truncate text-[11px] text-muted">
                      {delivery.number} · {delivery.slot ?? 'créneau à définir'}
                    </span>
                  </span>
                  <StatusBadge status={delivery.status} label={DELIVERY_STATUS_LABELS[delivery.status]} />
                </Link>
              </li>
            ))}
          </ul>
        );
      }
      case 'employees': {
        return (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-lg bg-emerald-50 px-2.5 py-2">
                <p className="text-[10px] uppercase tracking-wide text-emerald-700">Disponibles</p>
                <p className="text-lg font-semibold text-emerald-700">{counts.employeesAvailable}</p>
              </div>
              <div className="rounded-lg bg-amber-50 px-2.5 py-2">
                <p className="text-[10px] uppercase tracking-wide text-amber-700">Occupés</p>
                <p className="text-lg font-semibold text-amber-700">{counts.employeesBusy}</p>
              </div>
            </div>
            <div>
              <p className="mb-1 text-[10px] uppercase tracking-wide text-slate-400">Occupés en ce moment</p>
              <ul className="space-y-1.5">
                {(lists.employeesBusy ?? []).map((employee: any) => (
                  <li key={employee.id} className="flex items-center gap-2">
                    <Avatar name={`${employee.firstName} ${employee.lastName}`} size="xs" />
                    <span className="min-w-0 flex-1 truncate text-[11px] text-ink">
                      {employee.firstName} {employee.lastName}
                    </span>
                    <span className="truncate text-[10px] text-muted">{employee.jobTitle}</span>
                  </li>
                ))}
                {!lists.employeesBusy?.length && <li className="text-[11px] text-muted">Personne n'est occupé.</li>}
              </ul>
            </div>
          </div>
        );
      }
      case 'myTasks': {
        const rows = lists.myTasks ?? [];
        if (!rows.length) return <EmptyState icon="checkCircle" title="Aucune tâche assignée" message="Vos tâches ouvertes apparaîtront ici." />;
        return (
          <ul className="divide-y divide-line/60">
            {rows.map((task: any) => (
              <li key={task.id}>
                <Link to={`/taches?task=${task.id}`} className="flex items-center justify-between gap-2 py-1.5 hover:opacity-80">
                  <span className="min-w-0 truncate text-xs text-ink">{task.title}</span>
                  <span className="shrink-0 text-[10px] text-muted">{dayMonth(task.dueDate)}</span>
                </Link>
              </li>
            ))}
          </ul>
        );
      }
      case 'employeeCompare': {
        return <EmployeeCompare rows={data.employeeCompare} currency={currency} />;
      }
      case 'activity': {
        return (
          <ul className="space-y-1.5">
            {data.recent.map((entry) => (
              <li key={entry.id} className="flex items-start gap-2 border-b border-line/50 pb-1.5 last:border-0">
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded bg-slate-100 text-slate-400">
                  <Icon name="clock" size={11} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[11px] text-ink">
                    <span className="font-medium">{entry.action}</span> · {entry.entity}
                  </span>
                  <span className="block truncate text-[10px] text-muted">{entry.detail ?? ''}</span>
                </span>
                <span className="shrink-0 text-[10px] text-slate-400">{dayMonth(entry.at)}</span>
              </li>
            ))}
            {data.recent.length === 0 && <li className="text-[11px] text-muted">Aucune activité enregistrée.</li>}
          </ul>
        );
      }
      default:
        return null;
    }
  };

  return (
    <div>
      <PageHeader
        title={`Bonjour ${me?.user.name.split(' ')[0] ?? ''}`}
        subtitle={`${me?.settings.companyName ?? 'Tadbir'} · ${dateFr(new Date().toISOString())} — glissez les widgets par leur poignée pour organiser votre tableau de bord.`}
        actions={
          <>
            <Button variant="secondary" icon="tasks" onClick={() => (window.location.href = '/taches')}>
              Mes tâches
            </Button>
            <Button icon="plus" onClick={() => (window.location.href = '/commandes')}>
              Nouvelle commande
            </Button>
          </>
        }
      />

      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
        <SortableContext items={layout.map((item) => item.id)} strategy={rectSortingStrategy}>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {orderedWidgets.map(({ widget, span, height }) => (
              <WidgetShell
                key={widget.id}
                widget={widget}
                span={span}
                height={height}
                count={widget.countKey ? data.counts[widget.countKey] : undefined}
                onSize={(nextSpan, nextHeight) => onSize(widget.id, nextSpan, nextHeight)}
              >
                {renderWidget(widget)}
              </WidgetShell>
            ))}
          </div>
        </SortableContext>
      </DndContext>

      <div className="mt-4 flex flex-wrap items-center gap-2 rounded-xl border border-dashed border-line bg-white/60 px-3.5 py-2.5 text-xs text-muted">
        <Badge tone="brand">Astuce</Badge>
        Les widgets sont personnels : votre ordre et vos tailles sont enregistrés sur votre compte.
      </div>
    </div>
  );
}
