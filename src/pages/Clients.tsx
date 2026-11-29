import { useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import { useCurrency, useLookups, usePerm } from '../lib/hooks';
import { dateFr, money, ORDER_STATUS_LABELS, QUOTE_STATUS_LABELS, DELIVERY_STATUS_LABELS } from '../lib/format';
import {
  Badge,
  Button,
  Card,
  ContextMenu,
  Drawer,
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
  Tabs,
  THead,
  TD,
  Textarea,
  TH,
  TRow,
  useConfirm,
  useContextMenu,
  type ContextMenuEntry,
} from '../components/ui';
import { Icon } from '../components/Icons';
import { useUi } from '../store/ui';
import type { Client, DistanceMatrix } from '../lib/types';

type FormState = {
  code: string;
  name: string;
  address: string;
  city: string;
  area: string;
  lat: string;
  lng: string;
  phone: string;
  email: string;
  contactName: string;
  salesRepId: string;
  notes: string;
};

const emptyForm: FormState = {
  code: '',
  name: '',
  address: '',
  city: '',
  area: '',
  lat: '',
  lng: '',
  phone: '',
  email: '',
  contactName: '',
  salesRepId: '',
  notes: '',
};

export default function Clients() {
  const queryClient = useQueryClient();
  const pushToast = useUi((state) => state.pushToast);
  const confirm = useConfirm();
  const currency = useCurrency();
  const canCreate = usePerm('clients', 'create');
  const canUpdate = usePerm('clients', 'update');
  const canDelete = usePerm('clients', 'delete');
  const { data: lookups } = useLookups();
  const { menu, open: openMenu, close: closeMenu } = useContextMenu();
  const [distancesOpen, setDistancesOpen] = useState(false);
  const [referenceId, setReferenceId] = useState('');

  const [params] = useSearchParams();
  const [search, setSearch] = useState('');
  const [cityFilter, setCityFilter] = useState('');
  const [repFilter, setRepFilter] = useState('');
  const [open, setOpen] = useState(Boolean(params.get('id')));
  const [editingId, setEditingId] = useState<string | null>(params.get('id'));
  const [form, setForm] = useState<FormState>(emptyForm);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState('orders');

  const query = new URLSearchParams();
  if (search) query.set('search', search);
  if (cityFilter) query.set('city', cityFilter);
  if (repFilter) query.set('salesRepId', repFilter);

  const { data: clients, isLoading } = useQuery({
    queryKey: ['clients', query.toString()],
    queryFn: () => api.get<Client[]>(`/clients?${query.toString()}`),
  });

  const { data: detail } = useQuery({
    queryKey: ['client', editingId],
    queryFn: () =>
      api.get<Client & { orders: any[]; quotes: any[]; deliveries: any[] }>(`/clients/${editingId}`),
    enabled: Boolean(editingId),
  });

  const cities = useMemo(() => [...new Set((clients ?? []).map((client) => client.city).filter(Boolean))] as string[], [clients]);

  // ouverture via lien profond (?id=…)
  const deepLinked = useRef(false);
  useEffect(() => {
    if (!params.get('id') || !detail || deepLinked.current) return;
    deepLinked.current = true;
    setForm({
      code: detail.code,
      name: detail.name,
      address: detail.address ?? '',
      city: detail.city ?? '',
      area: detail.area ?? '',
      lat: detail.lat !== null && detail.lat !== undefined ? String(detail.lat) : '',
      lng: detail.lng !== null && detail.lng !== undefined ? String(detail.lng) : '',
      phone: detail.phone ?? '',
      email: detail.email ?? '',
      contactName: detail.contactName ?? '',
      salesRepId: detail.salesRepId ?? '',
      notes: detail.notes ?? '',
    });
    setOpen(true);
  }, [params, detail]);

  const openEdit = (client: Client) => {
    setEditingId(client.id);
    setForm({
      code: client.code,
      name: client.name,
      address: client.address ?? '',
      city: client.city ?? '',
      area: client.area ?? '',
      lat: client.lat !== null && client.lat !== undefined ? String(client.lat) : '',
      lng: client.lng !== null && client.lng !== undefined ? String(client.lng) : '',
      phone: client.phone ?? '',
      email: client.email ?? '',
      contactName: client.contactName ?? '',
      salesRepId: client.salesRepId ?? '',
      notes: client.notes ?? '',
    });
    setOpen(true);
    setError(null);
    setTab('orders');
  };

  const openCreate = () => {
    setEditingId(null);
    setForm({ ...emptyForm, code: `CLI-${String((clients?.length ?? 0) + 1).padStart(3, '0')}` });
    setError(null);
    setOpen(true);
  };

  const save = useMutation({
    mutationFn: () => {
      const payload = {
        ...form,
        lat: form.lat === '' ? null : Number(form.lat),
        lng: form.lng === '' ? null : Number(form.lng),
        salesRepId: form.salesRepId || null,
        address: form.address || null,
        city: form.city || null,
        area: form.area || null,
        phone: form.phone || null,
        email: form.email || null,
        contactName: form.contactName || null,
        notes: form.notes || null,
      };
      return editingId ? api.patch(`/clients/${editingId}`, payload) : api.post('/clients', payload);
    },
    onSuccess: (data: any) => {
      pushToast(editingId ? 'Client mis à jour.' : 'Client créé.');
      queryClient.invalidateQueries({ queryKey: ['clients'] });
      queryClient.invalidateQueries({ queryKey: ['lookups'] });
      if (!editingId && data?.id) setEditingId(data.id);
      setError(null);
      setOpen(false);
    },
    onError: (err: any) => setError(err?.message ?? 'Enregistrement impossible.'),
  });

  const remove = useMutation({
    mutationFn: (id: string) => api.del(`/clients/${id}`),
    onSuccess: () => {
      pushToast('Client supprimé.');
      queryClient.invalidateQueries({ queryKey: ['clients'] });
      queryClient.invalidateQueries({ queryKey: ['lookups'] });
      setOpen(false);
    },
  });

  const geocode = useMutation({
    mutationFn: () =>
      api.post<{ results: { id: string }[]; failures: { address: string; reason: string }[]; remaining: number }>('/clients/geocode', {
        limit: 12,
      }),
    onSuccess: (result) => {
      const parts = [`${result.results.length} adresse(s) géocodée(s)`];
      if (result.failures.length) parts.push(`${result.failures.length} échec(s) — ${result.failures[0]?.address ?? ''}`);
      if (result.remaining > 0) parts.push(`${result.remaining} restante(s), relancez le géocodage`);
      pushToast(parts.join(' · '), result.failures.length > 0 ? 'error' : 'success');
      queryClient.invalidateQueries({ queryKey: ['clients'] });
      queryClient.invalidateQueries({ queryKey: ['lookups'] });
      queryClient.invalidateQueries({ queryKey: ['geo-distances'] });
    },
    onError: (err: any) => pushToast(err?.message ?? 'Géocodage impossible.', 'error'),
  });

  const geocodeOne = useMutation({
    mutationFn: async (client: Client) => {
      const address = [client.address, client.city].filter(Boolean).join(', ');
      if (!address) throw new Error("Ce client n'a pas d'adresse à géocoder.");
      const found = await api.post<{ lat: number; lng: number; label: string }>('/geo/geocode', { address });
      return api.patch(`/clients/${client.id}`, { lat: found.lat, lng: found.lng });
    },
    onSuccess: () => {
      pushToast('Coordonnées détectées et enregistrées.');
      queryClient.invalidateQueries({ queryKey: ['clients'] });
      queryClient.invalidateQueries({ queryKey: ['lookups'] });
      queryClient.invalidateQueries({ queryKey: ['geo-distances'] });
    },
    onError: (err: any) => pushToast(err?.message ?? 'Géocodage impossible.', 'error'),
  });

  const { data: distances, error: distancesError, isFetching: distancesLoading } = useQuery({
    queryKey: ['geo-distances'],
    queryFn: () => api.get<DistanceMatrix>('/geo/distances'),
    enabled: distancesOpen,
    retry: false,
  });

  useEffect(() => {
    if (distances && !referenceId) setReferenceId(distances.points[0]?.id ?? '');
  }, [distances, referenceId]);

  const distanceRows = useMemo(() => {
    if (!distances) return [];
    const index = Math.max(0, distances.points.findIndex((point) => point.id === referenceId));
    const reference = distances.points[index];
    if (!reference) return [];
    return distances.points
      .map((point, position) => ({
        point,
        km: distances.distanceKm[index]?.[position] ?? 0,
        minutes: distances.durationMin?.[index]?.[position] ?? null,
      }))
      .filter((row) => row.point.id !== reference.id)
      .sort((a, b) => a.km - b.km);
  }, [distances, referenceId]);

  const openClientMenu = (event: ReactMouseEvent, client: Client) => {
    const items: ContextMenuEntry[] = [
      { kind: 'label', label: `${client.code} — ${client.name}`.slice(0, 44) },
      { label: 'Ouvrir la fiche', icon: 'eye', onClick: () => openEdit(client) },
      {
        label: 'Détecter les coordonnées GPS',
        icon: 'mapPin',
        hidden: !canUpdate,
        onClick: () => geocodeOne.mutate(client),
      },
      { label: 'Voir sur OpenStreetMap', icon: 'external', hidden: !client.lat || !client.lng, onClick: () => window.open(`https://www.openstreetmap.org/?mlat=${client.lat}&mlon=${client.lng}#map=16/${client.lat}/${client.lng}`, '_blank', 'noopener') },
      { kind: 'separator' },
      {
        label: 'Supprimer le client',
        icon: 'trash',
        danger: true,
        hidden: !canDelete,
        onClick: async () => {
          if (await confirm({ title: 'Supprimer ce client ?', message: "La fiche est retirée des listes ; l'historique reste archivé.", danger: true, confirmLabel: 'Supprimer' })) {
            remove.mutate(client.id);
          }
        },
      },
    ];
    openMenu(event, items);
  };

  return (
    <div>
      <PageHeader
        title="Clients"
        subtitle="Base clients avec adresse, secteur géographique et historique commercial."
        actions={
          <>
            <Button variant="secondary" icon="mapPin" onClick={() => setDistancesOpen(true)}>
              Distances entre clients
            </Button>
            {canUpdate && (
              <Button variant="secondary" icon="search" loading={geocode.isPending} onClick={() => geocode.mutate()}>
                Géocoder les adresses
              </Button>
            )}
            {canCreate && <Button icon="plus" onClick={openCreate}>Nouveau client</Button>}
          </>
        }
      />

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1 sm:max-w-xs">
          <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Nom, code, ville, contact…" />
        </div>
        <Select value={cityFilter} onChange={(event) => setCityFilter(event.target.value)} className="w-auto">
          <option value="">Toutes les villes</option>
          {cities.map((city) => (
            <option key={city} value={city}>
              {city}
            </option>
          ))}
        </Select>
        <Select value={repFilter} onChange={(event) => setRepFilter(event.target.value)} className="w-auto">
          <option value="">Tous les commerciaux</option>
          {(lookups?.employees ?? []).map((employee) => (
            <option key={employee.id} value={employee.id}>
              {employee.name}
            </option>
          ))}
        </Select>
      </div>

      {isLoading ? (
        <Loading />
      ) : (clients ?? []).length === 0 ? (
        <Card>
          <EmptyState icon="clients" title="Aucun client" message="Créez une fiche client pour saisir des commandes et des livraisons." />
        </Card>
      ) : (
        <Table>
          <THead>
            <TRow className="hover:bg-transparent">
              <TH>Code</TH>
              <TH>Client</TH>
              <TH>Ville / secteur</TH>
              <TH>Contact</TH>
              <TH>Commercial</TH>
              <TH className="text-center">Commandes</TH>
              <TH />
            </TRow>
          </THead>
          <tbody>
            {(clients ?? []).map((client) => (
              <TRow
                key={client.id}
                onClick={() => openEdit(client)}
                onContextMenu={(event) => openClientMenu(event, client)}
                className="cursor-pointer"
              >
                <TD className="whitespace-nowrap font-mono text-[11px] text-slate-500">{client.code}</TD>
                <TD>
                  <p className="font-medium text-ink">{client.name}</p>
                  <p className="text-[11px] text-muted">{client.address ?? '—'}</p>
                </TD>
                <TD className="text-xs">
                  <p>{client.city ?? '—'}</p>
                  <p className="text-[11px] text-muted">{client.area ?? ''}</p>
                </TD>
                <TD className="text-xs">
                  <p>{client.contactName ?? '—'}</p>
                  <p className="text-[11px] text-muted">{client.phone ?? client.email ?? ''}</p>
                </TD>
                <TD className="text-xs">{client.salesRepName ?? '—'}</TD>
                <TD className="text-center text-xs font-medium">{client.ordersCount ?? 0}</TD>
                <TD>
                  <IconButton icon="chevronRight" label="Ouvrir" onClick={(event) => { event.stopPropagation(); openEdit(client); }} />
                </TD>
              </TRow>
            ))}
          </tbody>
        </Table>
      )}

      <Drawer
        open={distancesOpen}
        onClose={() => setDistancesOpen(false)}
        title="Distances entre clients"
        subtitle="Adresses géocodées, distances réelles et durées de trajet"
        footer={
          <Button variant="secondary" onClick={() => setDistancesOpen(false)}>
            Fermer
          </Button>
        }
      >
        {distancesLoading && !distances ? (
          <Loading label="Calcul des distances…" />
        ) : distancesError ? (
          <ErrorBox message={(distancesError as any)?.message ?? 'Calcul des distances impossible.'} />
        ) : !distances ? (
          <Loading label="Calcul des distances…" />
        ) : (
          <div className="space-y-3">
            <Field label="Point de départ" hint="Les distances sont triées de la plus proche à la plus éloignée.">
              <Select value={referenceId} onChange={(event) => setReferenceId(event.target.value)}>
                {distances.points.map((point) => (
                  <option key={point.id} value={point.id}>
                    {point.code} — {point.name}
                    {point.city ? ` (${point.city})` : ''}
                  </option>
                ))}
              </Select>
            </Field>
            <Table>
              <THead>
                <TRow className="hover:bg-transparent">
                  <TH>Client</TH>
                  <TH className="text-right">Distance</TH>
                  <TH className="text-right">Durée</TH>
                </TRow>
              </THead>
              <tbody>
                {distanceRows.map((row) => (
                  <TRow key={row.point.id}>
                    <TD className="text-xs">
                      <p className="font-medium text-ink">{row.point.name}</p>
                      <p className="text-[11px] text-muted">{row.point.city ?? '—'}</p>
                    </TD>
                    <TD className="text-right text-xs font-medium tabular-nums">{row.km.toFixed(1)} km</TD>
                    <TD className="text-right text-xs tabular-nums">{row.minutes === null ? '—' : `${row.minutes} min`}</TD>
                  </TRow>
                ))}
              </tbody>
            </Table>
            <p className="rounded-lg bg-slate-50 px-3 py-2 text-[11px] text-muted">
              <Badge tone="neutral">{distances.points.length} clients géolocalisés</Badge> Source : {distances.source}. La durée est calculée
              sans embouteillages ; l'optimisation des tournées applique le modèle horaire.
            </p>
          </div>
        )}
      </Drawer>

      <ContextMenu menu={menu} onClose={closeMenu} />

      <Drawer
        open={open}
        onClose={() => setOpen(false)}
        title={editingId ? form.name || 'Client' : 'Nouveau client'}
        subtitle={editingId ? `Code ${form.code} · fiche créée le ${dateFr(detail?.createdAt)}` : 'Coordonnées et informations commerciales'}
        footer={
          <>
            {editingId && canDelete && (
              <Button
                variant="ghost"
                icon="trash"
                className="mr-auto text-red-600 hover:bg-red-50"
                onClick={async () => {
                  if (await confirm({ title: 'Supprimer ce client ?', message: 'La fiche est retirée des listes ; l\'historique reste archivé.', danger: true, confirmLabel: 'Supprimer' })) {
                    remove.mutate(editingId);
                  }
                }}
              >
                Supprimer
              </Button>
            )}
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Fermer
            </Button>
            {(canUpdate || canCreate) && (
              <Button icon="save" loading={save.isPending} onClick={() => save.mutate()}>
                Enregistrer
              </Button>
            )}
          </>
        }
      >
        <div className="space-y-4">
          {error && <ErrorBox message={error} />}
          <FormGrid>
            <Field label="Code client" required>
              <Input value={form.code} onChange={(event) => setForm({ ...form, code: event.target.value })} />
            </Field>
            <Field label="Nom ou raison sociale" required>
              <Input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
            </Field>
            <FormRow>
              <Field label="Adresse">
                <Input value={form.address} onChange={(event) => setForm({ ...form, address: event.target.value })} />
              </Field>
            </FormRow>
            <Field label="Ville">
              <Input value={form.city} onChange={(event) => setForm({ ...form, city: event.target.value })} />
            </Field>
            <Field label="Secteur géographique">
              <Input value={form.area} onChange={(event) => setForm({ ...form, area: event.target.value })} placeholder="Maârif, Médina…" />
            </Field>
            <Field label="Latitude" hint="Facultatif — nécessaire pour optimiser les tournées">
              <Input value={form.lat} onChange={(event) => setForm({ ...form, lat: event.target.value })} placeholder="33.5883" />
            </Field>
            <Field label="Longitude">
              <Input value={form.lng} onChange={(event) => setForm({ ...form, lng: event.target.value })} placeholder="-7.6114" />
            </Field>
            <Field label="Téléphone">
              <Input value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} />
            </Field>
            <Field label="E-mail">
              <Input type="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} />
            </Field>
            <Field label="Contact principal">
              <Input value={form.contactName} onChange={(event) => setForm({ ...form, contactName: event.target.value })} />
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
            <FormRow>
              <Field label="Informations complémentaires">
                <Textarea value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} />
              </Field>
            </FormRow>
          </FormGrid>

          {editingId && detail && (
            <div className="rounded-xl border border-line">
              <div className="border-b border-line p-2">
                <Tabs
                  size="sm"
                  value={tab}
                  onChange={setTab}
                  items={[
                    { value: 'orders', label: 'Commandes', count: detail.orders.length },
                    { value: 'quotes', label: 'Devis', count: detail.quotes.length },
                    { value: 'deliveries', label: 'Livraisons', count: detail.deliveries.length },
                  ]}
                />
              </div>
              <div className="max-h-64 overflow-y-auto p-2.5">
                {tab === 'orders' &&
                  (detail.orders.length === 0 ? (
                    <p className="text-[11px] text-muted">Aucune commande.</p>
                  ) : (
                    detail.orders.map((order: any) => (
                      <Link key={order.id} to={`/commandes?order=${order.id}`} className="flex items-center justify-between gap-2 rounded-lg px-1.5 py-1.5 text-[11px] hover:bg-slate-50">
                        <span className="min-w-0 truncate">
                          <span className="font-medium text-ink">{order.number}</span> · {dateFr(order.orderDate)}
                        </span>
                        <span className="flex shrink-0 items-center gap-2">
                          <span className="text-ink">{money(order.totalTtc, currency)}</span>
                          <StatusBadge status={order.status} label={ORDER_STATUS_LABELS[order.status]} />
                        </span>
                      </Link>
                    ))
                  ))}
                {tab === 'quotes' &&
                  (detail.quotes.length === 0 ? (
                    <p className="text-[11px] text-muted">Aucun devis.</p>
                  ) : (
                    detail.quotes.map((quote: any) => (
                      <Link key={quote.id} to={`/devis?quote=${quote.id}`} className="flex items-center justify-between gap-2 rounded-lg px-1.5 py-1.5 text-[11px] hover:bg-slate-50">
                        <span className="min-w-0 truncate">
                          <span className="font-medium text-ink">{quote.number}</span> · {dateFr(quote.quoteDate)}
                        </span>
                        <span className="flex shrink-0 items-center gap-2">
                          <span className="text-ink">{money(quote.totalTtc, currency)}</span>
                          <StatusBadge status={quote.status} label={QUOTE_STATUS_LABELS[quote.status]} />
                        </span>
                      </Link>
                    ))
                  ))}
                {tab === 'deliveries' &&
                  (detail.deliveries.length === 0 ? (
                    <p className="text-[11px] text-muted">Aucune livraison.</p>
                  ) : (
                    detail.deliveries.map((delivery: any) => (
                      <Link key={delivery.id} to={`/livraisons?delivery=${delivery.id}`} className="flex items-center justify-between gap-2 rounded-lg px-1.5 py-1.5 text-[11px] hover:bg-slate-50">
                        <span className="min-w-0 truncate">
                          <span className="font-medium text-ink">{delivery.number}</span> · {dateFr(delivery.plannedDate)}
                        </span>
                        <StatusBadge status={delivery.status} label={DELIVERY_STATUS_LABELS[delivery.status]} />
                      </Link>
                    ))
                  ))}
              </div>
            </div>
          )}

          {editingId && form.lat && form.lng && (
            <a
              href={`https://www.openstreetmap.org/?mlat=${form.lat}&mlon=${form.lng}#map=16/${form.lat}/${form.lng}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 text-[11px] font-medium text-brand-600 hover:underline"
            >
              <Icon name="mapPin" size={13} /> Voir la position sur OpenStreetMap
            </a>
          )}
        </div>
      </Drawer>
    </div>
  );
}
