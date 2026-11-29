import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import { cx, dateTimeFr } from '../lib/format';
import { Badge, Button, Card, EmptyState, Loading, PageHeader, Tabs } from '../components/ui';
import { Icon } from '../components/Icons';
import type { Notification } from '../lib/types';

const TYPE_LABELS: Record<string, string> = {
  task_assigned: 'Tâche assignée',
  task_due_soon: 'Échéance proche',
  task_overdue: 'Tâche en retard',
  order_to_validate: 'Commande à valider',
  delivery_created: 'Livraison créée',
  delivery_today: 'Livraison du jour',
  delivery_tomorrow: 'Livraison demain',
  delivery_late: 'Livraison en retard',
  delivery_failed: 'Livraison échouée',
  quote_pending: 'Devis en attente',
  quote_accepted: 'Devis accepté',
  quote_converted: 'Devis converti',
  sync_conflict: 'Conflit de synchronisation',
};

export default function NotificationsPage() {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState('all');
  const [type, setType] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['notifications'],
    queryFn: () => api.get<{ unread: number; items: Notification[] }>('/notifications'),
  });

  const markAll = useMutation({
    mutationFn: () => api.post('/notifications/read-all'),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['notifications'] }),
  });

  const markOne = useMutation({
    mutationFn: (id: string) => api.post(`/notifications/${id}/read`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['notifications'] }),
  });

  const remove = useMutation({
    mutationFn: (id: string) => api.del(`/notifications/${id}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['notifications'] }),
  });

  const items = (data?.items ?? []).filter((item) => (tab === 'unread' ? !item.readAt : true)).filter((item) => (type ? item.type === type : true));

  return (
    <div>
      <PageHeader
        title="Notifications"
        subtitle={`${data?.unread ?? 0} non lue(s) sur ${data?.items.length ?? 0} — chaque notification pointe vers l'élément concerné.`}
        actions={
          <Button variant="secondary" icon="check" loading={markAll.isPending} onClick={() => markAll.mutate()}>
            Tout marquer comme lu
          </Button>
        }
      />

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Tabs
          value={tab}
          onChange={setTab}
          items={[
            { value: 'all', label: 'Toutes' },
            { value: 'unread', label: 'Non lues', count: data?.unread ?? 0 },
          ]}
        />
        <select value={type} onChange={(event) => setType(event.target.value)} className="tadbir-input w-auto">
          <option value="">Tous les types</option>
          {Object.entries(TYPE_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>

      {isLoading ? (
        <Loading />
      ) : items.length === 0 ? (
        <Card>
          <EmptyState icon="bell" title="Aucune notification" message="Les échéances, validations et incidents apparaîtront ici." />
        </Card>
      ) : (
        <div className="space-y-2">
          {items.map((item) => (
            <div
              key={item.id}
              className={cx(
                'flex items-start gap-3 rounded-xl border bg-white px-3.5 py-3 transition',
                item.readAt ? 'border-line' : 'border-brand/30 bg-brand-soft/30',
              )}
            >
              <span className={cx('mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full', item.readAt ? 'bg-slate-100 text-slate-400' : 'bg-brand text-white')}>
                <Icon
                  name={
                    item.type.startsWith('task')
                      ? 'tasks'
                      : item.type.startsWith('delivery')
                        ? 'deliveries'
                        : item.type.startsWith('quote')
                          ? 'quotes'
                          : item.type.startsWith('sync')
                            ? 'sync'
                            : 'bell'
                  }
                  size={14}
                />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-medium text-ink">{item.title}</p>
                  <Badge tone="neutral">{TYPE_LABELS[item.type] ?? item.type}</Badge>
                </div>
                {item.body && <p className="mt-0.5 text-xs text-slate-600">{item.body}</p>}
                <p className="mt-1 text-[10px] text-slate-400">{dateTimeFr(item.createdAt)}</p>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                {item.link && (
                  <Link to={item.link} onClick={() => markOne.mutate(item.id)}>
                    <Button size="sm" variant="secondary" icon="arrowRight">
                      Ouvrir
                    </Button>
                  </Link>
                )}
                {!item.readAt && (
                  <Button size="sm" variant="ghost" onClick={() => markOne.mutate(item.id)}>
                    Lu
                  </Button>
                )}
                <button
                  type="button"
                  aria-label="Supprimer"
                  onClick={() => remove.mutate(item.id)}
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-red-600"
                >
                  <Icon name="trash" size={14} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
