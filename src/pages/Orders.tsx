import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import { useCurrency, useLookups, usePerm } from '../lib/hooks';
import { cx, dateFr, money, ORDER_STATUS_LABELS, todayIso } from '../lib/format';
import {
  Badge,
  Button,
  Card,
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
  Tabs,
  THead,
  TD,
  Textarea,
  TH,
  TRow,
  useConfirm,
} from '../components/ui';
import { Icon } from '../components/Icons';
import { LinesEditor, computeDraftTotals, draftsFromLines, draftsToPayload, type LineDraft } from '../components/LinesEditor';
import { useUi } from '../store/ui';
import type { Order, OrderStatus } from '../lib/types';

const STATUSES: OrderStatus[] = [
  'brouillon',
  'a_valider',
  'validee',
  'en_preparation',
  'a_livrer',
  'partiellement_livree',
  'livree',
  'annulee',
];

type FormState = {
  clientId: string;
  salesRepId: string;
  orderDate: string;
  expectedDate: string;
  deliveryAddress: string;
  notes: string;
  lines: LineDraft[];
  entryMode: 'grid' | 'form';
};

function emptyForm(): FormState {
  return {
    clientId: '',
    salesRepId: '',
    orderDate: todayIso(),
    expectedDate: '',
    deliveryAddress: '',
    notes: '',
    lines: [],
    entryMode: 'grid',
  };
}

export default function Orders() {
  const queryClient = useQueryClient();
  const pushToast = useUi((state) => state.pushToast);
  const confirm = useConfirm();
  const currency = useCurrency();
  const canCreate = usePerm('orders', 'create');
  const canUpdate = usePerm('orders', 'update');
  const canValidate = usePerm('orders', 'validate');
  const canDelete = usePerm('orders', 'delete');
  const canDeliveries = usePerm('deliveries', 'create');
  const { data: lookups } = useLookups();
  const [params, setParams] = useSearchParams();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [error, setError] = useState<string | null>(null);
  const [deliveryModal, setDeliveryModal] = useState(false);
  const [deliveryForm, setDeliveryForm] = useState<{ plannedDate: string; slot: string; driverId: string; vehicle: string; quantities: Record<string, string> }>({
    plannedDate: todayIso(),
    slot: '',
    driverId: '',
    vehicle: '',
    quantities: {},
  });

  const listQuery = new URLSearchParams();
  if (search) listQuery.set('search', search);
  if (statusFilter) listQuery.set('status', statusFilter);

  const { data: orders, isLoading } = useQuery({
    queryKey: ['orders', listQuery.toString()],
    queryFn: () => api.get<Order[]>(`/orders?${listQuery.toString()}`),
  });

  const { data: detail } = useQuery({
    queryKey: ['order', editingId],
    queryFn: () => api.get<Order>(`/orders/${editingId}`),
    enabled: Boolean(editingId),
  });

  useEffect(() => {
    const orderId = params.get('order');
    if (!orderId) return;
    setEditingId(orderId);
    setEditorOpen(true);
    const next = new URLSearchParams(params);
    next.delete('order');
    setParams(next, { replace: true });
  }, [params, setParams]);

  useEffect(() => {
    if (!detail || !editorOpen) return;
    setForm({
      clientId: detail.clientId,
      salesRepId: detail.salesRepId ?? '',
      orderDate: detail.orderDate?.slice(0, 10) ?? todayIso(),
      expectedDate: detail.expectedDate?.slice(0, 10) ?? '',
      deliveryAddress: detail.deliveryAddress ?? '',
      notes: detail.notes ?? '',
      lines: draftsFromLines(detail.lines ?? []),
      entryMode: form.entryMode,
    });
    setDeliveryForm({
      plannedDate: detail.expectedDate?.slice(0, 10) ?? todayIso(),
      slot: '',
      driverId: '',
      vehicle: '',
      quantities: Object.fromEntries((detail.lines ?? []).map((line) => [String(line.id), String(line.quantity)])),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detail, editorOpen]);

  const totals = useMemo(() => computeDraftTotals(form.lines), [form.lines]);

  const openCreate = () => {
    setEditingId(null);
    setForm(emptyForm());
    setError(null);
    setEditorOpen(true);
  };

  const openOrder = (id: string) => {
    setEditingId(id);
    setError(null);
    setEditorOpen(true);
  };

  const closeEditor = () => {
    setEditorOpen(false);
    setEditingId(null);
    setError(null);
    setForm(emptyForm());
  };

  const save = useMutation({
    mutationFn: () => {
      const payload = {
        clientId: form.clientId,
        salesRepId: form.salesRepId || null,
        orderDate: form.orderDate || null,
        expectedDate: form.expectedDate || null,
        deliveryAddress: form.deliveryAddress || null,
        notes: form.notes || null,
        lines: draftsToPayload(form.lines),
      };
      return editingId ? api.patch<Order>(`/orders/${editingId}`, payload) : api.post<Order>('/orders', payload);
    },
    onSuccess: (data) => {
      pushToast(editingId ? 'Commande enregistrée.' : `Commande ${data.number} créée.`);
      queryClient.invalidateQueries({ queryKey: ['orders'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      if (!editingId && data?.id) {
        setEditingId(data.id);
        queryClient.invalidateQueries({ queryKey: ['order', data.id] });
      }
      setError(null);
    },
    onError: (err: any) => setError(err?.message ?? 'Enregistrement impossible.'),
  });

  const changeStatus = useMutation({
    mutationFn: (status: OrderStatus) => api.post<Order>(`/orders/${editingId}/status`, { status }),
    onSuccess: (data) => {
      pushToast(`Commande ${data.number} → ${ORDER_STATUS_LABELS[data.status]}.`);
      queryClient.invalidateQueries({ queryKey: ['orders'] });
      queryClient.invalidateQueries({ queryKey: ['order', editingId] });
      queryClient.invalidateQueries({ queryKey: ['deliveries'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
    onError: (err: any) => pushToast(err?.message ?? 'Changement de statut refusé.', 'error'),
  });

  const remove = useMutation({
    mutationFn: (id: string) => api.del(`/orders/${id}`),
    onSuccess: () => {
      pushToast('Commande supprimée.');
      queryClient.invalidateQueries({ queryKey: ['orders'] });
      closeEditor();
    },
  });

  const createDelivery = useMutation({
    mutationFn: () => {
      const lines = (detail?.lines ?? [])
        .map((line) => {
          const quantity = Number(deliveryForm.quantities[String(line.id)] ?? 0);
          return {
            productId: line.productId ?? null,
            reference: line.reference ?? null,
            label: line.label,
            unit: line.unit ?? 'unité',
            quantity,
            unitPrice: line.unitPrice,
            discountPct: line.discountPct,
            vatRate: line.vatRate,
          };
        })
        .filter((line) => line.quantity > 0);
      if (lines.length === 0) throw new Error('Sélectionnez au moins une quantité à livrer.');
      return api.post(`/orders/${editingId}/deliveries`, {
        plannedDate: deliveryForm.plannedDate || null,
        slot: deliveryForm.slot || null,
        driverId: deliveryForm.driverId || null,
        vehicle: deliveryForm.vehicle || null,
        lines,
      });
    },
    onSuccess: () => {
      pushToast('Livraison créée pour cette commande.');
      setDeliveryModal(false);
      queryClient.invalidateQueries({ queryKey: ['order', editingId] });
      queryClient.invalidateQueries({ queryKey: ['orders'] });
      queryClient.invalidateQueries({ queryKey: ['deliveries'] });
    },
    onError: (err: any) => pushToast(err?.message ?? 'Création impossible.', 'error'),
  });

  if (editorOpen) {
    return (
      <div>
        <PageHeader
          title={editingId ? detail?.number ?? 'Commande' : 'Nouvelle commande'}
          subtitle={
            editingId && detail
              ? `${detail.clientName} · créée le ${dateFr(detail.createdAt)} · version ${detail.version}`
              : 'Saisie au tableur ou formulaire manuel — les totaux sont calculés automatiquement.'
          }
          actions={
            <>
              <Button variant="secondary" icon="chevronLeft" onClick={closeEditor}>
                Retour
              </Button>
              {editingId && (
                <a href={`/commandes/${editingId}/imprimer`} target="_blank" rel="noreferrer">
                  <Button variant="secondary" icon="print">
                    Imprimer / PDF
                  </Button>
                </a>
              )}
              {(canUpdate || canCreate) && (
                <Button icon="save" loading={save.isPending} onClick={() => save.mutate()}>
                  Enregistrer
                </Button>
              )}
            </>
          }
        />

        <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_300px]">
          <div className="space-y-4">
            {error && <ErrorBox message={error} />}
            <Card title="Informations de la commande">
              <FormGrid>
                <Field label="Client" required>
                  <Select
                    value={form.clientId}
                    onChange={(event) => {
                      const client = lookups?.clients.find((entry) => entry.id === event.target.value);
                      setForm({
                        ...form,
                        clientId: event.target.value,
                        deliveryAddress: form.deliveryAddress || (client ? `${client.address ?? ''}, ${client.city ?? ''}`.replace(/^, |, $/g, '') : ''),
                      });
                    }}
                  >
                    <option value="">Sélectionner un client…</option>
                    {(lookups?.clients ?? []).map((client) => (
                      <option key={client.id} value={client.id}>
                        {client.code} — {client.name} ({client.city ?? '—'})
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Commercial responsable">
                  <Select value={form.salesRepId} onChange={(event) => setForm({ ...form, salesRepId: event.target.value })}>
                    <option value="">Non défini</option>
                    {(lookups?.employees ?? []).map((employee) => (
                      <option key={employee.id} value={employee.id}>
                        {employee.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Date de création">
                  <Input type="date" value={form.orderDate} onChange={(event) => setForm({ ...form, orderDate: event.target.value })} />
                </Field>
                <Field label="Date prévue">
                  <Input type="date" value={form.expectedDate} onChange={(event) => setForm({ ...form, expectedDate: event.target.value })} />
                </Field>
                <FormRow>
                  <Field label="Adresse de livraison">
                    <Input value={form.deliveryAddress} onChange={(event) => setForm({ ...form, deliveryAddress: event.target.value })} />
                  </Field>
                </FormRow>
                <FormRow>
                  <Field label="Notes">
                    <Textarea value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} />
                  </Field>
                </FormRow>
              </FormGrid>
            </Card>

            <Card
              title="Lignes de commande"
              subtitle="Deux modes de saisie : tableau type tableur ou formulaire manuel."
              action={
                <Tabs
                  size="sm"
                  value={form.entryMode}
                  onChange={(mode) => setForm({ ...form, entryMode: mode as 'grid' | 'form' })}
                  items={[
                    { value: 'grid', label: 'Tableur', icon: 'kanban' },
                    { value: 'form', label: 'Manuel', icon: 'list' },
                  ]}
                />
              }
            >
              <LinesEditor
                drafts={form.lines}
                onChange={(lines) => setForm({ ...form, lines })}
                products={lookups?.products ?? []}
                currency={currency}
                mode={form.entryMode}
              />
            </Card>
          </div>

          <div className="space-y-4">
            <Card title="Synthèse">
              <div className="space-y-1.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-muted">Total HT</span>
                  <span className="font-medium tabular-nums">{money(totals.ht, currency)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted">TVA</span>
                  <span className="font-medium tabular-nums">{money(totals.vat, currency)}</span>
                </div>
                <div className="flex justify-between border-t border-line pt-1.5">
                  <span className="font-semibold text-ink">Total TTC</span>
                  <span className="text-sm font-semibold tabular-nums text-brand-600">{money(totals.ttc, currency)}</span>
                </div>
                <div className="flex justify-between pt-1">
                  <span className="text-muted">Lignes</span>
                  <span className="font-medium">{form.lines.filter((line) => line.label.trim()).length}</span>
                </div>
              </div>
            </Card>

            {editingId && detail && (
              <>
                <Card title="Statut" subtitle={detail.statusLabel}>
                  <Select
                    value={detail.status}
                    onChange={(event) => changeStatus.mutate(event.target.value as OrderStatus)}
                    disabled={changeStatus.isPending}
                  >
                    {STATUSES.filter((status) => canValidate || !['validee', 'annulee'].includes(status)).map((status) => (
                      <option key={status} value={status}>
                        {ORDER_STATUS_LABELS[status]}
                      </option>
                    ))}
                  </Select>
                  <p className="mt-2 text-[10px] text-muted">
                    Les transitions sont contrôlées côté serveur. Valider une commande génère automatiquement une livraison.
                  </p>
                  {!canValidate && <p className="mt-1 text-[10px] text-amber-600">Votre rôle ne peut pas valider ni annuler une commande.</p>}
                </Card>

                <Card
                  title={`Livraisons (${detail.deliveries?.length ?? 0})`}
                  action={
                    canDeliveries && (
                      <Button size="sm" variant="secondary" icon="plus" onClick={() => setDeliveryModal(true)}>
                        Fractionner
                      </Button>
                    )
                  }
                  bodyClassName="p-2"
                >
                  <div className="space-y-1.5">
                    {(detail.deliveries ?? []).map((delivery) => (
                      <Link
                        key={delivery.id}
                        to={`/livraisons?delivery=${delivery.id}`}
                        className="flex items-center justify-between gap-2 rounded-lg border border-line px-2 py-1.5 text-[11px] hover:bg-slate-50"
                      >
                        <span className="min-w-0">
                          <span className="block font-medium text-ink">{delivery.number}</span>
                          <span className="block text-muted">
                            {dateFr(delivery.plannedDate)} {delivery.slot ? `· ${delivery.slot}` : ''}
                          </span>
                        </span>
                        <StatusBadge status={delivery.status} />
                      </Link>
                    ))}
                    {(detail.deliveries ?? []).length === 0 && <p className="px-1 text-[11px] text-muted">Aucune livraison générée.</p>}
                  </div>
                </Card>

                {canDelete && (
                  <Button
                    variant="ghost"
                    icon="trash"
                    className="w-full text-red-600 hover:bg-red-50"
                    onClick={async () => {
                      if (await confirm({ title: 'Supprimer cette commande ?', message: 'La commande est retirée des listes ; son historique reste journalisé.', danger: true, confirmLabel: 'Supprimer' })) {
                        remove.mutate(editingId);
                      }
                    }}
                  >
                    Supprimer la commande
                  </Button>
                )}
              </>
            )}
          </div>
        </div>

        <Modal
          open={deliveryModal}
          onClose={() => setDeliveryModal(false)}
          title="Créer une livraison"
          subtitle="Fractionnez la commande : indiquez les quantités réellement livrées."
          width="max-w-2xl"
          footer={
            <>
              <Button variant="secondary" onClick={() => setDeliveryModal(false)}>
                Annuler
              </Button>
              <Button icon="delivery" loading={createDelivery.isPending} onClick={() => createDelivery.mutate()}>
                Créer la livraison
              </Button>
            </>
          }
        >
          <div className="space-y-3">
            <FormGrid columns="sm:grid-cols-4">
              <Field label="Date prévue">
                <Input type="date" value={deliveryForm.plannedDate} onChange={(event) => setDeliveryForm({ ...deliveryForm, plannedDate: event.target.value })} />
              </Field>
              <Field label="Créneau">
                <Input value={deliveryForm.slot} onChange={(event) => setDeliveryForm({ ...deliveryForm, slot: event.target.value })} placeholder="09:00-12:00" />
              </Field>
              <Field label="Chauffeur">
                <Select value={deliveryForm.driverId} onChange={(event) => setDeliveryForm({ ...deliveryForm, driverId: event.target.value })}>
                  <option value="">Non affecté</option>
                  {(lookups?.employees ?? []).filter((employee) => employee.role === 'livreur').map((employee) => (
                    <option key={employee.id} value={employee.id}>
                      {employee.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Véhicule">
                <Select value={deliveryForm.vehicle} onChange={(event) => setDeliveryForm({ ...deliveryForm, vehicle: event.target.value })}>
                  <option value="">Non défini</option>
                  {(lookups?.vehicles ?? []).map((vehicle) => (
                    <option key={vehicle} value={vehicle}>
                      {vehicle}
                    </option>
                  ))}
                </Select>
              </Field>
            </FormGrid>
            <div className="rounded-lg border border-line">
              <div className="border-b border-line px-3 py-2 text-xs font-semibold text-ink">Quantités à livrer</div>
              <div className="max-h-64 divide-y divide-line/70 overflow-y-auto">
                {(detail?.lines ?? []).map((line) => (
                  <div key={line.id} className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                    <span className="min-w-0">
                      <span className="block truncate font-medium text-ink">{line.label}</span>
                      <span className="block text-[10px] text-muted">
                        commandé : {line.quantity} {line.unit ?? ''}
                      </span>
                    </span>
                    <Input
                      className="w-20 text-right"
                      value={deliveryForm.quantities[String(line.id)] ?? '0'}
                      onChange={(event) => setDeliveryForm({ ...deliveryForm, quantities: { ...deliveryForm.quantities, [String(line.id)]: event.target.value } })}
                      inputMode="decimal"
                    />
                  </div>
                ))}
              </div>
            </div>
            <p className="text-[10px] text-muted">
              Aucune quantité en stock n'est consultée ni déduite : ces valeurs servent uniquement au suivi des livraisons partielles.
            </p>
          </div>
        </Modal>
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title="Commandes"
        subtitle="Saisie, validation et suivi — liées aux devis, aux livraisons et aux tournées."
        actions={canCreate && <Button icon="plus" onClick={openCreate}>Nouvelle commande</Button>}
      />

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1 sm:max-w-xs">
          <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Numéro, client, commercial…" />
        </div>
        <Select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} className="w-auto">
          <option value="">Tous statuts</option>
          {STATUSES.map((status) => (
            <option key={status} value={status}>
              {ORDER_STATUS_LABELS[status]}
            </option>
          ))}
        </Select>
      </div>

      {isLoading ? (
        <Loading />
      ) : (orders ?? []).length === 0 ? (
        <Card>
          <EmptyState icon="orders" title="Aucune commande" message="Créez une commande ou convertissez un devis accepté." />
        </Card>
      ) : (
        <Table>
          <THead>
            <TRow className="hover:bg-transparent">
              <TH>Numéro</TH>
              <TH>Client</TH>
              <TH>Commercial</TH>
              <TH>Dates</TH>
              <TH>Statut</TH>
              <TH className="text-right">Total TTC</TH>
              <TH />
            </TRow>
          </THead>
          <tbody>
            {(orders ?? []).map((order) => (
              <TRow key={order.id} onClick={() => openOrder(order.id)} className="cursor-pointer">
                <TD className="whitespace-nowrap font-mono text-[11px] font-medium text-ink">{order.number}</TD>
                <TD>
                  <p className="font-medium text-ink">{order.clientName}</p>
                  <p className="text-[11px] text-muted">{order.city ?? ''}</p>
                </TD>
                <TD className="text-xs">{order.salesRepName ?? '—'}</TD>
                <TD className="whitespace-nowrap text-xs">
                  <p>{dateFr(order.orderDate)}</p>
                  <p className="text-[11px] text-muted">prévue {order.expectedDate ? dateFr(order.expectedDate) : '—'}</p>
                </TD>
                <TD>
                  <StatusBadge status={order.status} label={ORDER_STATUS_LABELS[order.status]} />
                </TD>
                <TD className="whitespace-nowrap text-right text-xs font-medium tabular-nums">{money(order.totalTtc, currency)}</TD>
                <TD>
                  <IconButton icon="chevronRight" label="Ouvrir" onClick={(event) => { event.stopPropagation(); openOrder(order.id); }} />
                </TD>
              </TRow>
            ))}
          </tbody>
        </Table>
      )}

      <div className="mt-3 flex flex-wrap gap-2">
        {STATUSES.map((status) => {
          const count = (orders ?? []).filter((order) => order.status === status).length;
          if (!count) return null;
          return (
            <Badge key={status} tone="neutral" className={cx(status === statusFilter && 'ring-2 ring-brand/40')}>
              {ORDER_STATUS_LABELS[status]} · {count}
            </Badge>
          );
        })}
        <span className="ml-auto flex items-center gap-1.5 text-[11px] text-muted">
          <Icon name="info" size={12} /> Le statut « Livrée » est mis à jour automatiquement par les livraisons.
        </span>
      </div>
    </div>
  );
}
