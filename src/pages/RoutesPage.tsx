import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CircleMarker, MapContainer, Polyline, Popup, TileLayer, useMap } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import { api } from '../lib/api';
import { useLookups, useMe, usePerm, useSettings } from '../lib/hooks';
import { cx, dateFr, DELIVERY_STATUS_LABELS, ROUTE_STATUS_LABELS, todayIso } from '../lib/format';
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
  THead,
  TD,
  TRow,
  TH,
  useConfirm,
} from '../components/ui';
import { Icon } from '../components/Icons';
import { useUi } from '../store/ui';
import type { Delivery, RoutePlan } from '../lib/types';

function FitBounds({ points }: { points: [number, number][] }) {
  const map = useMap();
  useEffect(() => {
    if (points.length === 0) return;
    if (points.length === 1) {
      map.setView(points[0], 13);
      return;
    }
    map.fitBounds(points, { padding: [30, 30] });
  }, [map, points]);
  return null;
}

export default function RoutesPage() {
  const queryClient = useQueryClient();
  const pushToast = useUi((state) => state.pushToast);
  const confirm = useConfirm();
  const { data: me } = useMe();
  const settings = useSettings();
  const { data: lookups } = useLookups();
  const canCreate = usePerm('routes', 'create');
  const canUpdate = usePerm('routes', 'update');

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({
    name: 'Nouvelle tournée',
    date: todayIso(),
    driverId: '',
    vehicle: '',
    workStart: '08:30',
    workEnd: '17:30',
    startAddress: settings?.depotAddress ?? '',
    deliveryIds: [] as string[],
  });
  const [addStop, setAddStop] = useState('');

  const { data: routes, isLoading } = useQuery({
    queryKey: ['routes'],
    queryFn: () => api.get<RoutePlan[]>('/routes'),
  });

  const { data: detail } = useQuery({
    queryKey: ['route', selectedId],
    queryFn: () => api.get<RoutePlan>(`/routes/${selectedId}`),
    enabled: Boolean(selectedId),
  });

  const { data: deliveries } = useQuery({
    queryKey: ['deliveries', 'route-candidates'],
    queryFn: () => api.get<Delivery[]>('/deliveries'),
    enabled: Boolean(selectedId) || createOpen,
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['routes'] });
    queryClient.invalidateQueries({ queryKey: ['route'] });
    queryClient.invalidateQueries({ queryKey: ['deliveries'] });
  };

  const create = useMutation({
    mutationFn: () => api.post<RoutePlan>('/routes', { ...form, driverId: form.driverId || null, vehicle: form.vehicle || null }),
    onSuccess: (data) => {
      pushToast(`Tournée ${data.number} créée.`);
      setCreateOpen(false);
      setSelectedId(data.id);
      invalidate();
    },
    onError: (err: any) => pushToast(err?.message ?? 'Création impossible.', 'error'),
  });

  const optimize = useMutation({
    mutationFn: () => api.post<{ distanceKm: number; durationMin: number; service: string }>(`/routes/${selectedId}/optimize`),
    onSuccess: (data) => {
      pushToast(`Tournée réoptimisée par ${data.service} : ${data.distanceKm} km, ${data.durationMin} min.`);
      setError(null);
      invalidate();
    },
    onError: (err: any) => setError(err?.message ?? 'Optimisation impossible.'),
  });

  const reorder = useMutation({
    mutationFn: (stopIds: string[]) => api.patch<RoutePlan>(`/routes/${selectedId}/stops`, { stopIds }),
    onSuccess: () => invalidate(),
    onError: (err: any) => pushToast(err?.message ?? 'Réordonnancement impossible.', 'error'),
  });

  const addStopMutation = useMutation({
    mutationFn: (deliveryId: string) => api.post<RoutePlan>(`/routes/${selectedId}/stops`, { deliveryId }),
    onSuccess: () => {
      setAddStop('');
      invalidate();
    },
    onError: (err: any) => pushToast(err?.message ?? 'Ajout impossible.', 'error'),
  });

  const removeStop = useMutation({
    mutationFn: (stopId: string) => api.del<RoutePlan>(`/routes/${selectedId}/stops/${stopId}`),
    onSuccess: () => invalidate(),
  });

  const removeRoute = useMutation({
    mutationFn: (id: string) => api.del(`/routes/${id}`),
    onSuccess: () => {
      pushToast('Tournée supprimée.');
      setSelectedId(null);
      invalidate();
    },
  });

  const stops = detail?.stops ?? [];
  const points = useMemo<[number, number][]>(() => {
    const list: [number, number][] = [];
    if (detail?.startLat && detail?.startLng) list.push([detail.startLat, detail.startLng]);
    for (const stop of stops) {
      if (stop.lat && stop.lng) list.push([Number(stop.lat), Number(stop.lng)]);
    }
    return list;
  }, [detail, stops]);

  const missingGps = stops.filter((stop) => !stop.lat || !stop.lng);
  const availableDeliveries = (deliveries ?? []).filter(
    (delivery) => !stops.some((stop) => stop.deliveryId === delivery.id) && !['livree', 'annulee'].includes(delivery.status),
  );

  if (selectedId) {
    return (
      <div>
        <PageHeader
          title={detail ? `${detail.number} — ${detail.name ?? ''}` : 'Tournée'}
          subtitle={detail ? `${dateFr(detail.date)} · ${detail.stops?.length ?? 0} arrêt(s)${detail.driverName ? ` · ${detail.driverName}` : ''}` : undefined}
          actions={
            <>
              <Button variant="secondary" icon="chevronLeft" onClick={() => setSelectedId(null)}>
                Toutes les tournées
              </Button>
              {canUpdate && (
                <Button icon="routes" loading={optimize.isPending} onClick={() => optimize.mutate()}>
                  Optimiser via OSRM
                </Button>
              )}
            </>
          }
        />

        {error && (
          <div className="mb-3">
            <ErrorBox message={error} />
          </div>
        )}
        {missingGps.length > 0 && (
          <div className="mb-3 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-800">
            <Icon name="warning" size={14} className="mt-0.5 shrink-0" />
            <span>
              Coordonnées GPS manquantes pour {missingGps.map((stop) => stop.deliveryNumber).join(', ')} — l'optimisation sera refusée tant
              que la latitude et la longitude des clients ne sont pas renseignées.
            </span>
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_420px]">
          <div className="space-y-3">
            <Card
              title="Ordre des arrêts"
              subtitle="Réorganisez manuellement, puis réoptimisez si besoin."
              action={
                <div className="flex items-center gap-1.5">
                  <Select value={addStop} onChange={(event) => setAddStop(event.target.value)} className="h-8 w-44 text-xs">
                    <option value="">Ajouter une livraison…</option>
                    {availableDeliveries.map((delivery) => (
                      <option key={delivery.id} value={delivery.id}>
                        {delivery.number} — {delivery.clientName}
                      </option>
                    ))}
                  </Select>
                  <Button size="sm" variant="secondary" icon="plus" disabled={!addStop} loading={addStopMutation.isPending} onClick={() => addStopMutation.mutate(addStop)}>
                    Ajouter
                  </Button>
                </div>
              }
              bodyClassName="p-0"
            >
              {stops.length === 0 ? (
                <EmptyState icon="mapPin" title="Aucun arrêt" message="Ajoutez des livraisons pour construire la tournée." />
              ) : (
                <ul className="divide-y divide-line/70">
                  {stops.map((stop, index) => (
                    <li key={stop.id} className="flex items-start gap-2 px-3 py-2.5">
                      <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-ink text-[11px] font-semibold text-white">
                        {index + 1}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-medium text-ink">{stop.clientName ?? stop.deliveryNumber}</p>
                        <p className="truncate text-[11px] text-muted">
                          {stop.address ?? '—'} · {stop.slot ?? 'créneau libre'}
                        </p>
                        <div className="mt-1 flex items-center gap-1.5">
                          <StatusBadge status={stop.deliveryStatus} label={DELIVERY_STATUS_LABELS[stop.deliveryStatus]} />
                          {(!stop.lat || !stop.lng) && <Badge tone="red">GPS manquant</Badge>}
                        </div>
                      </div>
                      {canUpdate && (
                        <div className="flex shrink-0 flex-col items-center">
                          <IconButton
                            icon="chevronDown"
                            label="Monter"
                            className="rotate-180"
                            disabled={index === 0}
                            onClick={() => {
                              const ids = stops.map((entry) => entry.id);
                              [ids[index - 1], ids[index]] = [ids[index], ids[index - 1]];
                              reorder.mutate(ids);
                            }}
                          />
                          <IconButton
                            icon="chevronDown"
                            label="Descendre"
                            disabled={index === stops.length - 1}
                            onClick={() => {
                              const ids = stops.map((entry) => entry.id);
                              [ids[index + 1], ids[index]] = [ids[index], ids[index + 1]];
                              reorder.mutate(ids);
                            }}
                          />
                          <IconButton icon="trash" label="Retirer" tone="danger" onClick={() => removeStop.mutate(stop.id)} />
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card title="Paramètres de la tournée">
              <FormGrid>
                <Field label="Nom">
                  <Input value={detail?.name ?? ''} onChange={(event) => detail && queryClient.setQueryData(['route', selectedId], { ...detail, name: event.target.value })} />
                </Field>
                <Field label="Date">
                  <Input type="date" value={detail?.date?.slice(0, 10) ?? ''} onChange={(event) => detail && queryClient.setQueryData(['route', selectedId], { ...detail, date: event.target.value })} />
                </Field>
                <Field label="Chauffeur">
                  <Select value={detail?.driverId ?? ''} onChange={(event) => detail && queryClient.setQueryData(['route', selectedId], { ...detail, driverId: event.target.value })}>
                    <option value="">Non affecté</option>
                    {(lookups?.employees ?? []).filter((employee) => employee.role === 'livreur').map((employee) => (
                      <option key={employee.id} value={employee.id}>
                        {employee.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Véhicule">
                  <Select value={detail?.vehicle ?? ''} onChange={(event) => detail && queryClient.setQueryData(['route', selectedId], { ...detail, vehicle: event.target.value })}>
                    <option value="">Non défini</option>
                    {(lookups?.vehicles ?? []).map((vehicle) => (
                      <option key={vehicle} value={vehicle}>
                        {vehicle}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Début de service">
                  <Input type="time" value={detail?.workStart ?? ''} onChange={(event) => detail && queryClient.setQueryData(['route', selectedId], { ...detail, workStart: event.target.value })} />
                </Field>
                <Field label="Fin de service">
                  <Input type="time" value={detail?.workEnd ?? ''} onChange={(event) => detail && queryClient.setQueryData(['route', selectedId], { ...detail, workEnd: event.target.value })} />
                </Field>
                <FormRow>
                  <Field label="Point de départ / dépôt">
                    <Input value={detail?.startAddress ?? ''} onChange={(event) => detail && queryClient.setQueryData(['route', selectedId], { ...detail, startAddress: event.target.value })} />
                  </Field>
                </FormRow>
                <Field label="Statut">
                  <Select value={detail?.status ?? 'brouillon'} onChange={(event) => detail && queryClient.setQueryData(['route', selectedId], { ...detail, status: event.target.value })}>
                    {Object.entries(ROUTE_STATUS_LABELS).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </Select>
                </Field>
              </FormGrid>
              <div className="mt-3 flex flex-wrap gap-2">
                {canUpdate && (
                  <Button
                    icon="save"
                    onClick={async () => {
                      if (!detail) return;
                      try {
                        await api.patch(`/routes/${selectedId}`, {
                          name: detail.name,
                          date: detail.date,
                          driverId: detail.driverId || null,
                          vehicle: detail.vehicle || null,
                          workStart: detail.workStart,
                          workEnd: detail.workEnd,
                          startAddress: detail.startAddress,
                          status: detail.status,
                        });
                        pushToast('Tournée enregistrée.');
                        invalidate();
                      } catch (err: any) {
                        pushToast(err?.message ?? 'Enregistrement impossible.', 'error');
                      }
                    }}
                  >
                    Enregistrer
                  </Button>
                )}
                {canUpdate && (
                  <Button
                    variant="ghost"
                    icon="trash"
                    className="text-red-600 hover:bg-red-50"
                    onClick={async () => {
                      if (await confirm({ title: 'Supprimer cette tournée ?', danger: true, confirmLabel: 'Supprimer' })) removeRoute.mutate(selectedId);
                    }}
                  >
                    Supprimer
                  </Button>
                )}
              </div>
            </Card>
          </div>

          <div className="space-y-3">
            <Card title="Carte de la tournée" bodyClassName="p-0">
              <div className="h-[340px] w-full overflow-hidden rounded-b-xl">
                <MapContainer center={[detail?.startLat ?? 33.5899, detail?.startLng ?? -7.6039]} zoom={11} style={{ height: '100%', width: '100%' }}>
                  <TileLayer
                    attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
                    url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
                  />
                  <FitBounds points={points} />
                  {detail?.startLat && detail?.startLng && (
                    <CircleMarker center={[detail.startLat, detail.startLng]} radius={9} pathOptions={{ color: '#FF7A00', fillColor: '#FF7A00', fillOpacity: 0.9 }}>
                      <Popup>Départ : {detail.startAddress}</Popup>
                    </CircleMarker>
                  )}
                  {stops.map((stop, index) =>
                    stop.lat && stop.lng ? (
                      <CircleMarker
                        key={stop.id}
                        center={[Number(stop.lat), Number(stop.lng)]}
                        radius={8}
                        pathOptions={{ color: '#101827', fillColor: '#101827', fillOpacity: 0.85 }}
                      >
                        <Popup>
                          <strong>
                            {index + 1}. {stop.clientName}
                          </strong>
                          <br />
                          {stop.address}
                          <br />
                          {stop.slot ?? 'créneau libre'}
                        </Popup>
                      </CircleMarker>
                    ) : null,
                  )}
                  {points.length > 1 && (
                    <Polyline positions={points} pathOptions={{ color: '#FF7A00', weight: 3, dashArray: '6 6', opacity: 0.7 }} />
                  )}
                </MapContainer>
              </div>
            </Card>

            <Card title="Résumé">
              <div className="space-y-1.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-muted">Distance</span>
                  <span className="font-medium">{detail?.distanceKm ? `${detail.distanceKm} km` : '—'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted">Durée estimée</span>
                  <span className="font-medium">{detail?.durationMin ? `${detail.durationMin} min` : '—'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted">Dernière optimisation</span>
                  <span className="font-medium">{detail?.optimizedAt ? dateFr(detail.optimizedAt) : 'jamais'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted">Source de calcul</span>
                  <span className="max-w-[60%] truncate text-right text-[11px]">{detail?.optimizationSource ?? '—'}</span>
                </div>
              </div>
              <p className="mt-2 rounded-lg bg-slate-50 px-2.5 py-2 text-[10px] text-muted">
                La ligne pointillée relie les arrêts dans l'ordre choisi. Les distances et durées proviennent uniquement d'OSRM : aucune
                valeur n'est estimée localement.
              </p>
            </Card>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title="Tournées"
        subtitle="Composez une tournée à partir des livraisons, puis optimisez l'ordre des arrêts (OSRM / OpenStreetMap)."
        actions={canCreate && <Button icon="plus" onClick={() => setCreateOpen(true)}>Nouvelle tournée</Button>}
      />

      {isLoading ? (
        <Loading />
      ) : (routes ?? []).length === 0 ? (
        <Card>
          <EmptyState icon="routes" title="Aucune tournée" message="Sélectionnez des livraisons, un dépôt et un chauffeur pour créer une tournée." />
        </Card>
      ) : (
        <Table>
          <THead>
            <TRow className="hover:bg-transparent">
              <TH>Numéro</TH>
              <TH>Tournée</TH>
              <TH>Date</TH>
              <TH>Chauffeur</TH>
              <TH className="text-center">Arrêts</TH>
              <TH>Statut</TH>
              <TH>Distance</TH>
              <TH />
            </TRow>
          </THead>
          <tbody>
            {(routes ?? []).map((route) => (
              <TRow key={route.id} onClick={() => setSelectedId(route.id)} className="cursor-pointer">
                <TD className="whitespace-nowrap font-mono text-[11px] font-medium text-ink">{route.number}</TD>
                <TD>
                  <p className="font-medium text-ink">{route.name ?? '—'}</p>
                  <p className="text-[11px] text-muted">{route.vehicle ?? 'véhicule non défini'}</p>
                </TD>
                <TD className="whitespace-nowrap text-xs">{dateFr(route.date)}</TD>
                <TD className="text-xs">{route.driverName ?? '—'}</TD>
                <TD className="text-center text-xs font-medium">{route.stopsCount ?? 0}</TD>
                <TD>
                  <Badge tone="neutral">{ROUTE_STATUS_LABELS[route.status] ?? route.status}</Badge>
                </TD>
                <TD className="text-xs">{route.distanceKm ? `${route.distanceKm} km` : '—'}</TD>
                <TD>
                  <IconButton icon="chevronRight" label="Ouvrir" onClick={(event) => { event.stopPropagation(); setSelectedId(route.id); }} />
                </TD>
              </TRow>
            ))}
          </tbody>
        </Table>
      )}

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Nouvelle tournée"
        subtitle="Sélectionnez les livraisons à regrouper."
        width="max-w-2xl"
        footer={
          <>
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              Annuler
            </Button>
            <Button icon="routes" loading={create.isPending} onClick={() => create.mutate()}>
              Créer la tournée
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <FormGrid>
            <Field label="Nom">
              <Input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
            </Field>
            <Field label="Date">
              <Input type="date" value={form.date} onChange={(event) => setForm({ ...form, date: event.target.value })} />
            </Field>
            <Field label="Chauffeur">
              <Select value={form.driverId} onChange={(event) => setForm({ ...form, driverId: event.target.value })}>
                <option value="">Non affecté</option>
                {(lookups?.employees ?? []).filter((employee) => employee.role === 'livreur').map((employee) => (
                  <option key={employee.id} value={employee.id}>
                    {employee.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Véhicule">
              <Select value={form.vehicle} onChange={(event) => setForm({ ...form, vehicle: event.target.value })}>
                <option value="">Non défini</option>
                {(lookups?.vehicles ?? []).map((vehicle) => (
                  <option key={vehicle} value={vehicle}>
                    {vehicle}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Début de service">
              <Input type="time" value={form.workStart} onChange={(event) => setForm({ ...form, workStart: event.target.value })} />
            </Field>
            <Field label="Fin de service">
              <Input type="time" value={form.workEnd} onChange={(event) => setForm({ ...form, workEnd: event.target.value })} />
            </Field>
            <FormRow>
              <Field label="Point de départ">
                <Input value={form.startAddress} onChange={(event) => setForm({ ...form, startAddress: event.target.value })} />
              </Field>
            </FormRow>
          </FormGrid>

          <div className="rounded-lg border border-line">
            <div className="border-b border-line px-3 py-2 text-xs font-semibold text-ink">Livraisons à inclure</div>
            <div className="max-h-56 overflow-y-auto p-1.5">
              {(deliveries ?? []).filter((delivery) => !['livree', 'annulee'].includes(delivery.status)).map((delivery) => {
                const checked = form.deliveryIds.includes(delivery.id);
                return (
                  <label key={delivery.id} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-xs hover:bg-slate-50">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(event) =>
                        setForm({
                          ...form,
                          deliveryIds: event.target.checked ? [...form.deliveryIds, delivery.id] : form.deliveryIds.filter((id) => id !== delivery.id),
                        })
                      }
                      className="h-3.5 w-3.5 accent-[#FF7A00]"
                    />
                    <span className="min-w-0 flex-1 truncate">
                      {delivery.number} — {delivery.clientName}
                    </span>
                    <span className="shrink-0 text-[10px] text-muted">{dateFr(delivery.plannedDate)}</span>
                  </label>
                );
              })}
              {(deliveries ?? []).filter((delivery) => !['livree', 'annulee'].includes(delivery.status)).length === 0 && (
                <p className="px-2 py-3 text-[11px] text-muted">Aucune livraison disponible.</p>
              )}
            </div>
          </div>
          <p className="text-[10px] text-muted">Vous pourrez ajouter, retirer et réordonner les arrêts après création.</p>
        </div>
      </Modal>

      <p className={cx('mt-3 flex items-center gap-1.5 text-[11px] text-muted')}>
        <Icon name="info" size={12} />
        L'optimisation appelle réellement OSRM ({settings?.osrmBaseUrl ?? 'router.project-osrm.org'}). En cas d'indisponibilité, un message
        d'erreur s'affiche et l'ordre manuel est conservé.
        {me?.user.role !== 'admin' && ' Les coordonnées GPS des clients sont nécessaires.'}
      </p>
    </div>
  );
}
