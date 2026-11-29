import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import { useLookups, usePerm } from '../lib/hooks';
import { dateFr, dateTimeFr, DELIVERY_STATUS_LABELS, ORDER_STATUS_LABELS, todayIso } from '../lib/format';
import {
  Badge,
  Button,
  Card,
  Drawer,
  EmptyState,
  ErrorBox,
  Field,
  FormGrid,
  FormRow,
  IconButton,
  Input,
  Loading,
  Modal,
  PageHeader,
  Select,
  StatusBadge,
  Table,
  THead,
  TD,
  Textarea,
  TH,
  TRow,
  useConfirm,
} from '../components/ui';
import { Icon } from '../components/Icons';
import { useUi } from '../store/ui';
import type { Delivery, DeliveryStatus } from '../lib/types';

const STATUSES: DeliveryStatus[] = ['a_planifier', 'planifiee', 'en_cours', 'livree', 'echec', 'reportee', 'annulee'];

const NEXT_ACTIONS: Record<string, { status: DeliveryStatus; label: string; variant: 'primary' | 'secondary' | 'danger' | 'success' }[]> = {
  a_planifier: [
    { status: 'planifiee', label: 'Planifier', variant: 'primary' },
    { status: 'en_cours', label: 'Démarrer', variant: 'secondary' },
    { status: 'annulee', label: 'Annuler', variant: 'danger' },
  ],
  planifiee: [
    { status: 'en_cours', label: 'Démarrer', variant: 'primary' },
    { status: 'livree', label: 'Marquer livrée', variant: 'success' },
    { status: 'echec', label: 'Échec', variant: 'danger' },
    { status: 'reportee', label: 'Reporter', variant: 'secondary' },
  ],
  en_cours: [
    { status: 'livree', label: 'Confirmer la livraison', variant: 'success' },
    { status: 'echec', label: 'Échec', variant: 'danger' },
    { status: 'reportee', label: 'Reporter', variant: 'secondary' },
  ],
  reportee: [
    { status: 'planifiee', label: 'Replanifier', variant: 'primary' },
    { status: 'annulee', label: 'Annuler', variant: 'danger' },
  ],
  echec: [
    { status: 'planifiee', label: 'Replanifier', variant: 'primary' },
    { status: 'annulee', label: 'Annuler', variant: 'danger' },
  ],
  livree: [],
  annulee: [{ status: 'a_planifier', label: 'Réactiver', variant: 'secondary' }],
};

function navigationUrl(delivery: Delivery | undefined, lookups: any) {
  if (!delivery) return null;
  const client = lookups?.clients?.find((entry: any) => entry.id === delivery.clientId);
  if (client?.lat && client?.lng) {
    return `https://www.google.com/maps/dir/?api=1&destination=${client.lat},${client.lng}&travelmode=driving`;
  }
  if (delivery.address) {
    return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(delivery.address)}&travelmode=driving`;
  }
  return null;
}

export default function Deliveries() {
  const queryClient = useQueryClient();
  const pushToast = useUi((state) => state.pushToast);
  const confirm = useConfirm();
  const canCreate = usePerm('deliveries', 'create');
  const canUpdate = usePerm('deliveries', 'update');
  const canDelete = usePerm('deliveries', 'delete');
  const { data: lookups } = useLookups();
  const [params, setParams] = useSearchParams();

  const [statusFilter, setStatusFilter] = useState('');
  const [dateFilter, setDateFilter] = useState('');
  const [driverFilter, setDriverFilter] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmModal, setConfirmModal] = useState<{ status: DeliveryStatus } | null>(null);
  const [confirmation, setConfirmation] = useState({ receiverName: '', comment: '', deliveredAt: '', failureReason: '' });

  const [newDelivery, setNewDelivery] = useState({
    orderId: '',
    clientId: '',
    plannedDate: todayIso(),
    slot: '',
    driverId: '',
    vehicle: '',
    address: '',
    instructions: '',
    status: 'a_planifier' as DeliveryStatus,
  });

  const query = new URLSearchParams();
  if (statusFilter) query.set('status', statusFilter);
  if (dateFilter) query.set('date', dateFilter);
  if (driverFilter) query.set('driverId', driverFilter);

  const { data: deliveries, isLoading } = useQuery({
    queryKey: ['deliveries', query.toString()],
    queryFn: () => api.get<Delivery[]>(`/deliveries?${query.toString()}`),
  });

  const { data: detail } = useQuery({
    queryKey: ['delivery', selectedId],
    queryFn: () => api.get<Delivery>(`/deliveries/${selectedId}`),
    enabled: Boolean(selectedId),
  });

  const { data: orders } = useQuery({
    queryKey: ['orders', 'deliverable'],
    queryFn: () => api.get<any[]>('/orders'),
    enabled: createOpen,
  });

  useEffect(() => {
    const deliveryId = params.get('delivery');
    if (!deliveryId) return;
    setSelectedId(deliveryId);
    const next = new URLSearchParams(params);
    next.delete('delivery');
    setParams(next, { replace: true });
  }, [params, setParams]);

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['deliveries'] });
    queryClient.invalidateQueries({ queryKey: ['delivery'] });
    queryClient.invalidateQueries({ queryKey: ['orders'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    queryClient.invalidateQueries({ queryKey: ['notifications'] });
    queryClient.invalidateQueries({ queryKey: ['tasks'] });
  };

  const patchDelivery = useMutation({
    mutationFn: (payload: any) => api.patch<Delivery>(`/deliveries/${selectedId}`, payload),
    onSuccess: () => {
      pushToast('Livraison mise à jour.');
      invalidate();
    },
    onError: (err: any) => setError(err?.message ?? 'Mise à jour impossible.'),
  });

  const changeStatus = useMutation({
    mutationFn: ({ status, extra }: { status: DeliveryStatus; extra?: any }) =>
      api.post<Delivery>(`/deliveries/${selectedId}/status`, { status, ...(extra ?? {}) }),
    onSuccess: (data) => {
      pushToast(`Livraison ${data.number} → ${DELIVERY_STATUS_LABELS[data.status]}.`);
      setConfirmModal(null);
      setConfirmation({ receiverName: '', comment: '', deliveredAt: '', failureReason: '' });
      invalidate();
    },
    onError: (err: any) => pushToast(err?.message ?? 'Changement de statut refusé.', 'error'),
  });

  const create = useMutation({
    mutationFn: () =>
      api.post<Delivery>('/deliveries', {
        orderId: newDelivery.orderId || null,
        clientId: newDelivery.clientId || null,
        plannedDate: newDelivery.plannedDate || null,
        slot: newDelivery.slot || null,
        driverId: newDelivery.driverId || null,
        vehicle: newDelivery.vehicle || null,
        address: newDelivery.address || null,
        instructions: newDelivery.instructions || null,
        status: newDelivery.status,
      }),
    onSuccess: (data) => {
      pushToast(`Livraison ${data.number} créée.`);
      setCreateOpen(false);
      setNewDelivery({ orderId: '', clientId: '', plannedDate: todayIso(), slot: '', driverId: '', vehicle: '', address: '', instructions: '', status: 'a_planifier' });
      invalidate();
    },
    onError: (err: any) => pushToast(err?.message ?? 'Création impossible.', 'error'),
  });

  const remove = useMutation({
    mutationFn: (id: string) => api.del(`/deliveries/${id}`),
    onSuccess: () => {
      pushToast('Livraison supprimée.');
      setSelectedId(null);
      invalidate();
    },
  });

  const navUrl = navigationUrl(detail, lookups);

  return (
    <div>
      <PageHeader
        title="Livraisons"
        subtitle="Suivi indépendant, fractionnement des commandes et confirmation par le chauffeur."
        actions={
          canCreate && (
            <Button icon="plus" onClick={() => setCreateOpen(true)}>
              Nouvelle livraison
            </Button>
          )
        }
      />

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} className="w-auto">
          <option value="">Tous statuts</option>
          {STATUSES.map((status) => (
            <option key={status} value={status}>
              {DELIVERY_STATUS_LABELS[status]}
            </option>
          ))}
        </Select>
        <Input type="date" value={dateFilter} onChange={(event) => setDateFilter(event.target.value)} className="w-auto" />
        <Select value={driverFilter} onChange={(event) => setDriverFilter(event.target.value)} className="w-auto">
          <option value="">Tous les chauffeurs</option>
          {(lookups?.employees ?? []).filter((employee) => employee.role === 'livreur').map((employee) => (
            <option key={employee.id} value={employee.id}>
              {employee.name}
            </option>
          ))}
        </Select>
        <Link to="/livraisons/chauffeur" className="ml-auto">
          <Button variant="secondary" icon="truck">
            Espace chauffeur
          </Button>
        </Link>
      </div>

      {isLoading ? (
        <Loading />
      ) : (deliveries ?? []).length === 0 ? (
        <Card>
          <EmptyState icon="deliveries" title="Aucune livraison" message="Validez une commande pour générer une livraison, ou créez-en une manuellement." />
        </Card>
      ) : (
        <Table>
          <THead>
            <TRow className="hover:bg-transparent">
              <TH>Numéro</TH>
              <TH>Client / adresse</TH>
              <TH>Commande</TH>
              <TH>Date / créneau</TH>
              <TH>Chauffeur</TH>
              <TH>Statut</TH>
              <TH />
            </TRow>
          </THead>
          <tbody>
            {(deliveries ?? []).map((delivery) => (
              <TRow key={delivery.id} onClick={() => setSelectedId(delivery.id)} className="cursor-pointer">
                <TD className="whitespace-nowrap font-mono text-[11px] font-medium text-ink">{delivery.number}</TD>
                <TD>
                  <p className="font-medium text-ink">{delivery.clientName}</p>
                  <p className="max-w-[260px] truncate text-[11px] text-muted">{delivery.address ?? '—'}</p>
                </TD>
                <TD className="whitespace-nowrap text-[11px] text-slate-500">{delivery.orderNumber ?? '—'}</TD>
                <TD className="whitespace-nowrap text-xs">
                  <p>{dateFr(delivery.plannedDate)}</p>
                  <p className="text-[11px] text-muted">{delivery.slot ?? '—'}</p>
                </TD>
                <TD className="text-xs">{delivery.driverName ?? '—'}</TD>
                <TD>
                  <StatusBadge status={delivery.status} label={DELIVERY_STATUS_LABELS[delivery.status]} />
                </TD>
                <TD>
                  <IconButton icon="chevronRight" label="Ouvrir" onClick={(event) => { event.stopPropagation(); setSelectedId(delivery.id); }} />
                </TD>
              </TRow>
            ))}
          </tbody>
        </Table>
      )}

      <Drawer
        open={Boolean(selectedId)}
        onClose={() => setSelectedId(null)}
        title={detail ? `${detail.number} — ${detail.clientName}` : 'Livraison'}
        subtitle={detail ? `${DELIVERY_STATUS_LABELS[detail.status]}${detail.orderNumber ? ` · commande ${detail.orderNumber}` : ''}` : undefined}
        footer={
          <>
            {selectedId && canDelete && (
              <Button
                variant="ghost"
                icon="trash"
                className="mr-auto text-red-600 hover:bg-red-50"
                onClick={async () => {
                  if (await confirm({ title: 'Supprimer cette livraison ?', danger: true, confirmLabel: 'Supprimer' })) remove.mutate(selectedId);
                }}
              >
                Supprimer
              </Button>
            )}
            <Button variant="secondary" onClick={() => setSelectedId(null)}>
              Fermer
            </Button>
            {canUpdate && (
              <Button
                icon="save"
                loading={patchDelivery.isPending}
                onClick={() =>
                  detail &&
                  patchDelivery.mutate({
                    plannedDate: detail.plannedDate,
                    slot: detail.slot,
                    driverId: detail.driverId,
                    vehicle: detail.vehicle,
                    instructions: detail.instructions,
                    address: detail.address,
                    contact: detail.contact,
                    phone: detail.phone,
                  })
                }
              >
                Enregistrer
              </Button>
            )}
          </>
        }
      >
        {!detail ? (
          <Loading />
        ) : (
          <div className="space-y-4">
            {error && <ErrorBox message={error} />}

            <div className="flex flex-wrap gap-2">
              {(NEXT_ACTIONS[detail.status] ?? []).map((action) => (
                <Button
                  key={action.status}
                  size="sm"
                  variant={action.variant}
                  onClick={() => {
                    if (action.status === 'livree' || action.status === 'echec') {
                      setConfirmation({ ...confirmation, deliveredAt: new Date().toISOString().slice(0, 16) });
                      setConfirmModal({ status: action.status });
                    } else {
                      changeStatus.mutate({ status: action.status });
                    }
                  }}
                >
                  {action.label}
                </Button>
              ))}
              {navUrl && (
                <a href={navUrl} target="_blank" rel="noreferrer">
                  <Button size="sm" variant="secondary" icon="mapPin">
                    Itinéraire
                  </Button>
                </a>
              )}
            </div>

            <FormGrid>
              <Field label="Date prévue">
                <Input
                  type="date"
                  value={detail.plannedDate?.slice(0, 10) ?? ''}
                  onChange={(event) => queryClient.setQueryData(['delivery', selectedId], { ...detail, plannedDate: event.target.value })}
                />
              </Field>
              <Field label="Créneau horaire">
                <Input
                  value={detail.slot ?? ''}
                  onChange={(event) => queryClient.setQueryData(['delivery', selectedId], { ...detail, slot: event.target.value })}
                  placeholder="09:00-12:00"
                />
              </Field>
              <Field label="Chauffeur">
                <Select
                  value={detail.driverId ?? ''}
                  onChange={(event) => queryClient.setQueryData(['delivery', selectedId], { ...detail, driverId: event.target.value })}
                >
                  <option value="">Non affecté</option>
                  {(lookups?.employees ?? []).filter((employee) => employee.role === 'livreur').map((employee) => (
                    <option key={employee.id} value={employee.id}>
                      {employee.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Véhicule">
                <Select
                  value={detail.vehicle ?? ''}
                  onChange={(event) => queryClient.setQueryData(['delivery', selectedId], { ...detail, vehicle: event.target.value })}
                >
                  <option value="">Non défini</option>
                  {(lookups?.vehicles ?? []).map((vehicle) => (
                    <option key={vehicle} value={vehicle}>
                      {vehicle}
                    </option>
                  ))}
                </Select>
              </Field>
              <FormRow>
                <Field label="Adresse de livraison">
                  <Input
                    value={detail.address ?? ''}
                    onChange={(event) => queryClient.setQueryData(['delivery', selectedId], { ...detail, address: event.target.value })}
                  />
                </Field>
              </FormRow>
              <Field label="Contact">
                <Input
                  value={detail.contact ?? ''}
                  onChange={(event) => queryClient.setQueryData(['delivery', selectedId], { ...detail, contact: event.target.value })}
                />
              </Field>
              <Field label="Téléphone">
                <Input
                  value={detail.phone ?? ''}
                  onChange={(event) => queryClient.setQueryData(['delivery', selectedId], { ...detail, phone: event.target.value })}
                />
              </Field>
              <FormRow>
                <Field label="Instructions de livraison">
                  <Textarea
                    value={detail.instructions ?? ''}
                    onChange={(event) => queryClient.setQueryData(['delivery', selectedId], { ...detail, instructions: event.target.value })}
                  />
                </Field>
              </FormRow>
            </FormGrid>

            <div className="rounded-xl border border-line">
              <div className="border-b border-line px-3 py-2 text-xs font-semibold text-ink">Colis et quantités livrées</div>
              <div className="divide-y divide-line/70">
                {(detail.lines ?? []).map((line) => (
                  <div key={line.id} className="flex items-center justify-between px-3 py-1.5 text-[11px]">
                    <span className="truncate text-ink">{line.label}</span>
                    <span className="shrink-0 tabular-nums text-slate-500">
                      {line.quantity} {line.unit ?? ''}
                    </span>
                  </div>
                ))}
                {(detail.lines ?? []).length === 0 && <p className="px-3 py-2 text-[11px] text-muted">Aucune ligne.</p>}
              </div>
            </div>

            {(detail.deliveredAt || detail.receiverName || detail.failureReason || detail.comment) && (
              <div className="rounded-xl bg-slate-50 p-3 text-[11px] text-slate-600">
                {detail.deliveredAt && <p>Livrée le {dateTimeFr(detail.deliveredAt)}</p>}
                {detail.receiverName && <p>Réceptionnaire : {detail.receiverName}</p>}
                {detail.failureReason && <p className="text-red-600">Motif d'échec : {detail.failureReason}</p>}
                {detail.comment && <p>Commentaire : {detail.comment}</p>}
              </div>
            )}

            {detail.orderStatus && (
              <p className="text-[11px] text-muted">
                Statut de la commande liée : <Badge tone="neutral">{ORDER_STATUS_LABELS[detail.orderStatus] ?? detail.orderStatus}</Badge>
              </p>
            )}
          </div>
        )}
      </Drawer>

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Nouvelle livraison"
        subtitle="Rattachée à une commande existante ou créée librement."
        footer={
          <>
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              Annuler
            </Button>
            <Button icon="save" loading={create.isPending} onClick={() => create.mutate()}>
              Créer
            </Button>
          </>
        }
      >
        <FormGrid>
          <FormRow>
            <Field label="Commande associée">
              <Select
                value={newDelivery.orderId}
                onChange={(event) => {
                  const order = (orders ?? []).find((entry) => entry.id === event.target.value);
                  setNewDelivery({
                    ...newDelivery,
                    orderId: event.target.value,
                    clientId: order?.clientId ?? newDelivery.clientId,
                    address: order ? order.client?.address ?? '' : newDelivery.address,
                  });
                }}
              >
                <option value="">Aucune (livraison libre)</option>
                {(orders ?? []).map((order) => (
                  <option key={order.id} value={order.id}>
                    {order.number} — {order.clientName}
                  </option>
                ))}
              </Select>
            </Field>
          </FormRow>
          <FormRow>
            <Field label="Client">
              <Select
                value={newDelivery.clientId}
                onChange={(event) => {
                  const client = lookups?.clients.find((entry) => entry.id === event.target.value);
                  setNewDelivery({
                    ...newDelivery,
                    clientId: event.target.value,
                    address: newDelivery.address || (client ? `${client.address ?? ''}, ${client.city ?? ''}`.replace(/^, |, $/g, '') : ''),
                  });
                }}
              >
                <option value="">Aucun</option>
                {(lookups?.clients ?? []).map((client) => (
                  <option key={client.id} value={client.id}>
                    {client.name}
                  </option>
                ))}
              </Select>
            </Field>
          </FormRow>
          <Field label="Date prévue">
            <Input type="date" value={newDelivery.plannedDate} onChange={(event) => setNewDelivery({ ...newDelivery, plannedDate: event.target.value })} />
          </Field>
          <Field label="Créneau">
            <Input value={newDelivery.slot} onChange={(event) => setNewDelivery({ ...newDelivery, slot: event.target.value })} placeholder="09:00-12:00" />
          </Field>
          <Field label="Chauffeur">
            <Select value={newDelivery.driverId} onChange={(event) => setNewDelivery({ ...newDelivery, driverId: event.target.value })}>
              <option value="">Non affecté</option>
              {(lookups?.employees ?? []).filter((employee) => employee.role === 'livreur').map((employee) => (
                <option key={employee.id} value={employee.id}>
                  {employee.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Véhicule">
            <Select value={newDelivery.vehicle} onChange={(event) => setNewDelivery({ ...newDelivery, vehicle: event.target.value })}>
              <option value="">Non défini</option>
              {(lookups?.vehicles ?? []).map((vehicle) => (
                <option key={vehicle} value={vehicle}>
                  {vehicle}
                </option>
              ))}
            </Select>
          </Field>
          <FormRow>
            <Field label="Adresse">
              <Input value={newDelivery.address} onChange={(event) => setNewDelivery({ ...newDelivery, address: event.target.value })} />
            </Field>
          </FormRow>
          <FormRow>
            <Field label="Instructions">
              <Textarea value={newDelivery.instructions} onChange={(event) => setNewDelivery({ ...newDelivery, instructions: event.target.value })} />
            </Field>
          </FormRow>
          <Field label="Statut initial">
            <Select value={newDelivery.status} onChange={(event) => setNewDelivery({ ...newDelivery, status: event.target.value as DeliveryStatus })}>
              {['a_planifier', 'planifiee'].map((status) => (
                <option key={status} value={status}>
                  {DELIVERY_STATUS_LABELS[status]}
                </option>
              ))}
            </Select>
          </Field>
        </FormGrid>
      </Modal>

      <Modal
        open={Boolean(confirmModal)}
        onClose={() => setConfirmModal(null)}
        title={confirmModal?.status === 'livree' ? 'Confirmer la livraison' : 'Signaler un échec'}
        subtitle={confirmModal?.status === 'livree' ? 'Heure, réceptionnaire et commentaire' : 'Le motif est obligatoire'}
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmModal(null)}>
              Annuler
            </Button>
            <Button
              variant={confirmModal?.status === 'livree' ? 'success' : 'danger'}
              loading={changeStatus.isPending}
              onClick={() =>
                confirmModal &&
                changeStatus.mutate({
                  status: confirmModal.status,
                  extra:
                    confirmModal.status === 'livree'
                      ? {
                          receiverName: confirmation.receiverName || null,
                          comment: confirmation.comment || null,
                          deliveredAt: confirmation.deliveredAt ? new Date(confirmation.deliveredAt).toISOString() : undefined,
                        }
                      : { failureReason: confirmation.failureReason || null },
                })
              }
            >
              {confirmModal?.status === 'livree' ? 'Confirmer' : "Enregistrer l'échec"}
            </Button>
          </>
        }
      >
        {confirmModal?.status === 'livree' ? (
          <div className="space-y-3">
            <Field label="Heure de livraison">
              <Input type="datetime-local" value={confirmation.deliveredAt} onChange={(event) => setConfirmation({ ...confirmation, deliveredAt: event.target.value })} />
            </Field>
            <Field label="Nom du réceptionnaire">
              <Input value={confirmation.receiverName} onChange={(event) => setConfirmation({ ...confirmation, receiverName: event.target.value })} />
            </Field>
            <Field label="Commentaire">
              <Textarea value={confirmation.comment} onChange={(event) => setConfirmation({ ...confirmation, comment: event.target.value })} />
            </Field>
          </div>
        ) : (
          <Field label="Motif d'échec" required>
            <Textarea value={confirmation.failureReason} onChange={(event) => setConfirmation({ ...confirmation, failureReason: event.target.value })} placeholder="Magasin fermé, adresse introuvable, client absent…" />
          </Field>
        )}
      </Modal>

      <Card className="mt-3 border-dashed bg-white/60" bodyClassName="py-2.5">
        <p className="flex items-start gap-2 text-[11px] text-muted">
          <Icon name="info" size={13} className="mt-0.5 shrink-0" />
          Une livraison terminée met à jour la commande liée (livrée ou partiellement livrée via les automatisations). Aucune quantité
          n'est déduite d'un stock : Tadbir n'en gère pas.
        </p>
      </Card>
    </div>
  );
}
