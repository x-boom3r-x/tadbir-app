import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import { addDaysIso, dateFr, money, QUOTE_STATUS_LABELS, todayIso } from '../lib/format';
import { useCurrency, useLookups, usePerm } from '../lib/hooks';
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
import { LinesEditor, computeDraftTotals, draftsFromLines, draftsToPayload, type LineDraft } from '../components/LinesEditor';
import { useUi } from '../store/ui';
import type { Quote, QuoteStatus } from '../lib/types';

const STATUSES: QuoteStatus[] = ['brouillon', 'envoye', 'accepte', 'refuse', 'expire', 'converti'];

type FormState = {
  clientId: string;
  salesRepId: string;
  quoteDate: string;
  validUntil: string;
  terms: string;
  notes: string;
  lines: LineDraft[];
};

function emptyForm(): FormState {
  return {
    clientId: '',
    salesRepId: '',
    quoteDate: todayIso(),
    validUntil: addDaysIso(30),
    terms: 'Paiement à 30 jours. Livraison sous 5 jours ouvrés.',
    notes: '',
    lines: [],
  };
}

export default function Quotes() {
  const queryClient = useQueryClient();
  const pushToast = useUi((state) => state.pushToast);
  const confirm = useConfirm();
  const currency = useCurrency();
  const canCreate = usePerm('quotes', 'create');
  const canUpdate = usePerm('quotes', 'update');
  const canDelete = usePerm('quotes', 'delete');
  const canOrder = usePerm('orders', 'create');
  const { data: lookups } = useLookups();
  const [params, setParams] = useSearchParams();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [error, setError] = useState<string | null>(null);

  const listQuery = new URLSearchParams();
  if (search) listQuery.set('search', search);
  if (statusFilter) listQuery.set('status', statusFilter);

  const { data: quotes, isLoading } = useQuery({
    queryKey: ['quotes', listQuery.toString()],
    queryFn: () => api.get<Quote[]>(`/quotes?${listQuery.toString()}`),
  });

  const { data: detail } = useQuery({
    queryKey: ['quote', editingId],
    queryFn: () => api.get<Quote>(`/quotes/${editingId}`),
    enabled: Boolean(editingId),
  });

  useEffect(() => {
    const quoteId = params.get('quote');
    if (!quoteId) return;
    setEditingId(quoteId);
    setEditorOpen(true);
    const next = new URLSearchParams(params);
    next.delete('quote');
    setParams(next, { replace: true });
  }, [params, setParams]);

  useEffect(() => {
    if (!detail || !editorOpen) return;
    setForm({
      clientId: detail.clientId,
      salesRepId: detail.salesRepId ?? '',
      quoteDate: detail.quoteDate?.slice(0, 10) ?? todayIso(),
      validUntil: detail.validUntil?.slice(0, 10) ?? '',
      terms: detail.terms ?? '',
      notes: detail.notes ?? '',
      lines: draftsFromLines(detail.lines ?? []),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detail, editorOpen]);

  const totals = useMemo(() => computeDraftTotals(form.lines), [form.lines]);

  const save = useMutation({
    mutationFn: () => {
      const payload = {
        clientId: form.clientId,
        salesRepId: form.salesRepId || null,
        quoteDate: form.quoteDate || null,
        validUntil: form.validUntil || null,
        terms: form.terms || null,
        notes: form.notes || null,
        lines: draftsToPayload(form.lines),
      };
      return editingId ? api.patch<Quote>(`/quotes/${editingId}`, payload) : api.post<Quote>('/quotes', payload);
    },
    onSuccess: (data) => {
      pushToast(editingId ? 'Devis enregistré.' : `Devis ${data.number} créé.`);
      queryClient.invalidateQueries({ queryKey: ['quotes'] });
      if (!editingId && data?.id) {
        setEditingId(data.id);
        queryClient.invalidateQueries({ queryKey: ['quote', data.id] });
      }
      setError(null);
    },
    onError: (err: any) => setError(err?.message ?? 'Enregistrement impossible.'),
  });

  const changeStatus = useMutation({
    mutationFn: (status: QuoteStatus) => api.post<Quote>(`/quotes/${editingId}/status`, { status }),
    onSuccess: (data) => {
      pushToast(`Devis ${data.number} → ${QUOTE_STATUS_LABELS[data.status]}.`);
      queryClient.invalidateQueries({ queryKey: ['quotes'] });
      queryClient.invalidateQueries({ queryKey: ['quote', editingId] });
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
    onError: (err: any) => pushToast(err?.message ?? 'Changement de statut refusé.', 'error'),
  });

  const convert = useMutation({
    mutationFn: () => api.post<{ orderId: string; number: string }>(`/quotes/${editingId}/convert`),
    onSuccess: (data) => {
      pushToast(`Commande ${data.number} créée depuis le devis.`);
      queryClient.invalidateQueries({ queryKey: ['quotes'] });
      queryClient.invalidateQueries({ queryKey: ['quote', editingId] });
      queryClient.invalidateQueries({ queryKey: ['orders'] });
    },
    onError: (err: any) => pushToast(err?.message ?? 'Conversion impossible.', 'error'),
  });

  const remove = useMutation({
    mutationFn: (id: string) => api.del(`/quotes/${id}`),
    onSuccess: () => {
      pushToast('Devis supprimé.');
      queryClient.invalidateQueries({ queryKey: ['quotes'] });
      setEditorOpen(false);
      setEditingId(null);
    },
  });

  const closeEditor = () => {
    setEditorOpen(false);
    setEditingId(null);
    setError(null);
    setForm(emptyForm());
  };

  if (editorOpen) {
    return (
      <div>
        <PageHeader
          title={editingId ? detail?.number ?? 'Devis' : 'Nouveau devis'}
          subtitle={editingId && detail ? `${detail.clientName} · validité ${dateFr(detail.validUntil)}` : 'Lignes, remises, TVA et conditions commerciales'}
          actions={
            <>
              <Button variant="secondary" icon="chevronLeft" onClick={closeEditor}>
                Retour
              </Button>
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
            <Card title="Informations du devis">
              <FormGrid>
                <Field label="Client" required>
                  <Select value={form.clientId} onChange={(event) => setForm({ ...form, clientId: event.target.value })}>
                    <option value="">Sélectionner un client…</option>
                    {(lookups?.clients ?? []).map((client) => (
                      <option key={client.id} value={client.id}>
                        {client.code} — {client.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Commercial">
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
                  <Input type="date" value={form.quoteDate} onChange={(event) => setForm({ ...form, quoteDate: event.target.value })} />
                </Field>
                <Field label="Date de validité">
                  <Input type="date" value={form.validUntil} onChange={(event) => setForm({ ...form, validUntil: event.target.value })} />
                </Field>
                <FormRow>
                  <Field label="Conditions commerciales">
                    <Textarea value={form.terms} onChange={(event) => setForm({ ...form, terms: event.target.value })} />
                  </Field>
                </FormRow>
                <FormRow>
                  <Field label="Notes internes">
                    <Textarea value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} />
                  </Field>
                </FormRow>
              </FormGrid>
            </Card>

            <Card title="Lignes du devis" subtitle="Produits du catalogue ou prestations libres.">
              <LinesEditor
                drafts={form.lines}
                onChange={(lines) => setForm({ ...form, lines })}
                products={lookups?.products ?? []}
                currency={currency}
                mode="grid"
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
              </div>
            </Card>

            {editingId && detail && (
              <>
                <Card title="Statut" subtitle={QUOTE_STATUS_LABELS[detail.status]}>
                  <Select value={detail.status} onChange={(event) => changeStatus.mutate(event.target.value as QuoteStatus)} disabled={Boolean(detail.convertedOrderId)}>
                    {STATUSES.filter((status) => status !== 'converti' || detail.status === 'converti').map((status) => (
                      <option key={status} value={status}>
                        {QUOTE_STATUS_LABELS[status]}
                      </option>
                    ))}
                  </Select>
                  {detail.expired && <Badge tone="red" className="mt-2">Validité dépassée</Badge>}
                  {detail.order && (
                    <div className="mt-2 rounded-lg bg-emerald-50 px-2 py-1.5 text-[11px] text-emerald-800">
                      Converti en <Link to={`/commandes?order=${detail.order.id}`} className="font-medium underline">{detail.order.number}</Link>
                    </div>
                  )}
                </Card>

                {canOrder && !detail.convertedOrderId && (
                  <Card title="Conversion">
                    <p className="mb-2 text-[11px] text-muted">
                      Créez une commande à partir de ce devis sans ressaisir les lignes. La conversion est journalisée et ne peut pas être dupliquée.
                    </p>
                    <Button
                      className="w-full"
                      icon="orders"
                      loading={convert.isPending}
                      onClick={async () => {
                        if (await confirm({ title: 'Convertir ce devis en commande ?', confirmLabel: 'Convertir' })) convert.mutate();
                      }}
                    >
                      Convertir en commande
                    </Button>
                  </Card>
                )}

                {canDelete && (
                  <Button
                    variant="ghost"
                    icon="trash"
                    className="w-full text-red-600 hover:bg-red-50"
                    onClick={async () => {
                      if (await confirm({ title: 'Supprimer ce devis ?', danger: true, confirmLabel: 'Supprimer' })) remove.mutate(editingId);
                    }}
                  >
                    Supprimer le devis
                  </Button>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title="Devis"
        subtitle="Création, suivi des réponses et conversion en commande."
        actions={
          canCreate && (
            <Button
              icon="plus"
              onClick={() => {
                setEditingId(null);
                setForm(emptyForm());
                setEditorOpen(true);
              }}
            >
              Nouveau devis
            </Button>
          )
        }
      />

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1 sm:max-w-xs">
          <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Numéro, client…" />
        </div>
        <Select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} className="w-auto">
          <option value="">Tous statuts</option>
          {STATUSES.filter((status) => status !== 'converti').map((status) => (
            <option key={status} value={status}>
              {QUOTE_STATUS_LABELS[status]}
            </option>
          ))}
        </Select>
      </div>

      {isLoading ? (
        <Loading />
      ) : (quotes ?? []).length === 0 ? (
        <Card>
          <EmptyState icon="quotes" title="Aucun devis" message="Créez un devis pour un client, puis convertissez-le en commande une fois accepté." />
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
            {(quotes ?? []).map((quote) => (
              <TRow
                key={quote.id}
                onClick={() => {
                  setEditingId(quote.id);
                  setEditorOpen(true);
                }}
                className="cursor-pointer"
              >
                <TD className="whitespace-nowrap font-mono text-[11px] font-medium text-ink">{quote.number}</TD>
                <TD>
                  <p className="font-medium text-ink">{quote.clientName}</p>
                  <p className="text-[11px] text-muted">{quote.city ?? ''}</p>
                </TD>
                <TD className="text-xs">{quote.salesRepName ?? '—'}</TD>
                <TD className="whitespace-nowrap text-xs">
                  <p>{dateFr(quote.quoteDate)}</p>
                  <p className={quote.expired ? 'text-[11px] text-red-600' : 'text-[11px] text-muted'}>validité {dateFr(quote.validUntil)}</p>
                </TD>
                <TD>
                  <span className="flex flex-wrap items-center gap-1">
                    <StatusBadge status={quote.status} label={QUOTE_STATUS_LABELS[quote.status]} />
                    {quote.expired && <Badge tone="red">Expiré</Badge>}
                  </span>
                </TD>
                <TD className="whitespace-nowrap text-right text-xs font-medium tabular-nums">{money(quote.totalTtc, currency)}</TD>
                <TD>
                  <IconButton
                    icon="chevronRight"
                    label="Ouvrir"
                    onClick={(event) => {
                      event.stopPropagation();
                      setEditingId(quote.id);
                      setEditorOpen(true);
                    }}
                  />
                </TD>
              </TRow>
            ))}
          </tbody>
        </Table>
      )}

      <p className="mt-3 flex items-center gap-1.5 text-[11px] text-muted">
        <Icon name="info" size={12} /> Un devis accepté déclenche une notification et peut être converti sans ressaisie.
      </p>
    </div>
  );
}
