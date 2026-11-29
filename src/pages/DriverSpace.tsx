import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import { useLookups, useMe } from '../lib/hooks';
import { dateFr, DELIVERY_STATUS_LABELS } from '../lib/format';
import { Avatar, Badge, Button, Card, EmptyState, Field, Input, Loading, Modal, PageHeader, StatusBadge, Textarea } from '../components/ui';
import { Icon } from '../components/Icons';
import { useUi } from '../store/ui';
import type { Delivery } from '../lib/types';

export default function DriverSpace() {
  const { data: me } = useMe();
  const { data: lookups } = useLookups();
  const queryClient = useQueryClient();
  const pushToast = useUi((state) => state.pushToast);
  const [modal, setModal] = useState<{ delivery: Delivery; kind: 'livree' | 'echec' } | null>(null);
  const [form, setForm] = useState({ receiverName: '', comment: '', failureReason: '' });

  const { data: deliveries, isLoading } = useQuery({
    queryKey: ['deliveries', 'mine'],
    queryFn: () => api.get<Delivery[]>('/deliveries?mine=1'),
  });

  const changeStatus = useMutation({
    mutationFn: ({ id, status, extra }: { id: string; status: string; extra?: any }) =>
      api.post(`/deliveries/${id}/status`, { status, ...(extra ?? {}) }),
    onSuccess: () => {
      pushToast('Livraison mise à jour.');
      setModal(null);
      setForm({ receiverName: '', comment: '', failureReason: '' });
      queryClient.invalidateQueries({ queryKey: ['deliveries'] });
      queryClient.invalidateQueries({ queryKey: ['orders'] });
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (err: any) => pushToast(err?.message ?? 'Action impossible.', 'error'),
  });

  const active = (deliveries ?? []).filter((delivery) => !['livree', 'annulee'].includes(delivery.status));
  const done = (deliveries ?? []).filter((delivery) => ['livree', 'annulee'].includes(delivery.status));

  const mapsUrl = (delivery: Delivery) => {
    const client = lookups?.clients.find((entry) => entry.id === delivery.clientId);
    if (client?.lat && client?.lng) return `https://www.google.com/maps/dir/?api=1&destination=${client.lat},${client.lng}&travelmode=driving`;
    if (delivery.address) return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(delivery.address)}&travelmode=driving`;
    return null;
  };

  const card = (delivery: Delivery) => {
    const url = mapsUrl(delivery);
    return (
      <Card key={delivery.id} className="overflow-hidden">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="font-mono text-[11px] text-slate-400">{delivery.number}</p>
            <p className="text-sm font-semibold text-ink">{delivery.clientName}</p>
            <p className="mt-0.5 text-xs text-muted">{delivery.address}</p>
          </div>
          <StatusBadge status={delivery.status} label={DELIVERY_STATUS_LABELS[delivery.status]} />
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-slate-600">
          <Badge tone="neutral">{dateFr(delivery.plannedDate)}</Badge>
          {delivery.slot && <Badge tone="brand">{delivery.slot}</Badge>}
          {delivery.vehicle && <Badge tone="neutral">{delivery.vehicle}</Badge>}
        </div>

        {delivery.instructions && <p className="mt-2 rounded-lg bg-slate-50 px-2.5 py-1.5 text-[11px] text-slate-600">{delivery.instructions}</p>}

        <div className="mt-3 grid grid-cols-2 gap-2">
          {url ? (
            <a href={url} target="_blank" rel="noreferrer" className="col-span-2">
              <Button variant="secondary" icon="mapPin" className="w-full">
                Ouvrir l'itinéraire
              </Button>
            </a>
          ) : (
            <p className="col-span-2 text-[10px] text-amber-600">Aucune adresse ni coordonnées GPS : itinéraire indisponible.</p>
          )}
          {delivery.status !== 'en_cours' && (
            <Button
              variant="dark"
              icon="truck"
              className="col-span-2"
              onClick={() => changeStatus.mutate({ id: delivery.id, status: 'en_cours' })}
            >
              Démarrer la tournée
            </Button>
          )}
          <Button
            variant="success"
            icon="check"
            onClick={() => {
              setForm({ receiverName: delivery.contact ?? '', comment: '', failureReason: '' });
              setModal({ delivery, kind: 'livree' });
            }}
          >
            Livrée
          </Button>
          <Button
            variant="danger"
            icon="warning"
            onClick={() => {
              setForm({ receiverName: '', comment: '', failureReason: '' });
              setModal({ delivery, kind: 'echec' });
            }}
          >
            Échec
          </Button>
        </div>

        {delivery.phone && (
          <a href={`tel:${delivery.phone}`} className="mt-2 flex items-center justify-center gap-1.5 text-[11px] font-medium text-brand-600">
            <Icon name="phone" size={12} /> Appeler {delivery.contact ?? 'le contact'}
          </a>
        )}
      </Card>
    );
  };

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="Espace chauffeur"
        subtitle="Vos livraisons, l'itinéraire et la confirmation — optimisé pour le mobile."
        actions={
          <span className="flex items-center gap-2 rounded-lg border border-line bg-white px-2.5 py-1.5">
            <Avatar name={me?.user.name} size="sm" />
            <span className="text-xs">
              <span className="block font-medium text-ink">{me?.user.name}</span>
              <span className="block text-[10px] text-muted">{active.length} livraison(s) à faire</span>
            </span>
          </span>
        }
      />

      {isLoading ? (
        <Loading />
      ) : active.length === 0 ? (
        <Card>
          <EmptyState icon="checkCircle" title="Aucune livraison en cours" message="Les livraisons qui vous sont affectées apparaîtront ici." />
        </Card>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">{active.map(card)}</div>
      )}

      {done.length > 0 && (
        <div className="mt-6">
          <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">Historique récent</h2>
          <div className="space-y-2">
            {done.slice(0, 6).map((delivery) => (
              <div key={delivery.id} className="flex items-center justify-between gap-2 rounded-lg border border-line bg-white px-3 py-2">
                <span className="min-w-0">
                  <span className="block truncate text-xs font-medium text-ink">{delivery.clientName}</span>
                  <span className="block text-[10px] text-muted">
                    {delivery.number} · {dateFr(delivery.plannedDate)}
                  </span>
                </span>
                <StatusBadge status={delivery.status} label={DELIVERY_STATUS_LABELS[delivery.status]} />
              </div>
            ))}
          </div>
        </div>
      )}

      <Modal
        open={Boolean(modal)}
        onClose={() => setModal(null)}
        title={modal?.kind === 'livree' ? 'Confirmer la livraison' : "Signaler un échec"}
        subtitle={modal ? `${modal.delivery.number} — ${modal.delivery.clientName}` : undefined}
        footer={
          <>
            <Button variant="secondary" onClick={() => setModal(null)}>
              Annuler
            </Button>
            <Button
              variant={modal?.kind === 'livree' ? 'success' : 'danger'}
              loading={changeStatus.isPending}
              onClick={() =>
                modal &&
                changeStatus.mutate({
                  id: modal.delivery.id,
                  status: modal.kind,
                  extra:
                    modal.kind === 'livree'
                      ? { receiverName: form.receiverName || null, comment: form.comment || null, deliveredAt: new Date().toISOString() }
                      : { failureReason: form.failureReason },
                })
              }
            >
              {modal?.kind === 'livree' ? 'Confirmer' : "Enregistrer l'échec"}
            </Button>
          </>
        }
      >
        {modal?.kind === 'livree' ? (
          <div className="space-y-3">
            <Field label="Nom du réceptionnaire">
              <Input value={form.receiverName} onChange={(event) => setForm({ ...form, receiverName: event.target.value })} />
            </Field>
            <Field label="Commentaire">
              <Textarea value={form.comment} onChange={(event) => setForm({ ...form, comment: event.target.value })} placeholder="État des colis, remarques…" />
            </Field>
            <p className="text-[11px] text-muted">L'heure de confirmation est enregistrée automatiquement.</p>
          </div>
        ) : (
          <Field label="Motif d'échec" required hint="Obligatoire pour tracer l'échec et notifier le responsable.">
            <Textarea value={form.failureReason} onChange={(event) => setForm({ ...form, failureReason: event.target.value })} />
          </Field>
        )}
      </Modal>
    </div>
  );
}
