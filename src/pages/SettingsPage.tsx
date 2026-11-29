import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import { useMe, usePerm } from '../lib/hooks';
import { MODULES } from '../lib/modules';
import { cx, dateTimeFr, ROLE_LABELS } from '../lib/format';
import {
  Badge,
  Button,
  Card,
  Checkbox,
  EmptyState,
  ErrorBox,
  Field,
  FormGrid,
  FormRow,
  Input,
  Loading,
  PageHeader,
  Select,
  Table,
  Tabs,
  Textarea,
  THead,
  TD,
  TH,
  TRow,
} from '../components/ui';
import { Icon } from '../components/Icons';
import { useUi } from '../store/ui';
import type { Settings, TrafficIncident } from '../lib/types';

const ACTIONS: { key: string; label: string }[] = [
  { key: 'read', label: 'Lire' },
  { key: 'create', label: 'Créer' },
  { key: 'update', label: 'Modifier' },
  { key: 'delete', label: 'Supprimer' },
  { key: 'validate', label: 'Valider' },
];

const ROLES = ['admin', 'gerant', 'commercial', 'livreur', 'employe'];

const WEEK_DAYS = [
  { value: 1, label: 'Lun' },
  { value: 2, label: 'Mar' },
  { value: 3, label: 'Mer' },
  { value: 4, label: 'Jeu' },
  { value: 5, label: 'Ven' },
  { value: 6, label: 'Sam' },
  { value: 0, label: 'Dim' },
];

const VEHICLE_CHOICES = [
  { value: 'voiture', label: 'Voiture' },
  { value: 'moto', label: 'Moto / scooter' },
  { value: 'camionnette', label: 'Camionnette / fourgon' },
  { value: 'camion', label: 'Camion' },
];

export default function SettingsPage() {
  const { data: me } = useMe();
  const queryClient = useQueryClient();
  const pushToast = useUi((state) => state.pushToast);
  const canUpdate = usePerm('settings', 'update');
  const canRead = usePerm('settings', 'read');
  const [tab, setTab] = useState('entreprise');
  const [form, setForm] = useState<Settings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [role, setRole] = useState('commercial');
  const [incidentForm, setIncidentForm] = useState({ label: '', lat: '', lng: '', radiusM: '400', delayMin: '10', activeFrom: '', activeTo: '' });
  const [incidentError, setIncidentError] = useState<string | null>(null);

  useEffect(() => {
    if (me?.settings && !form) setForm(me.settings);
  }, [me, form]);

  const { data: permissions } = useQuery({
    queryKey: ['permissions'],
    queryFn: () => api.get<{ roles: { key: string; label: string }[]; modules: string[]; actions: string[]; matrix: Record<string, Record<string, Record<string, boolean>>> }>('/permissions'),
    enabled: canRead,
  });

  const { data: automations } = useQuery({
    queryKey: ['automations'],
    queryFn: () => api.get<any[]>('/automations'),
    enabled: tab === 'automatisations',
  });

  const saveSettings = useMutation({
    mutationFn: () =>
      api.patch<Settings>('/settings', {
        ...form,
        vehicles: (form?.vehicles ?? []).map((value) => value.trim()).filter(Boolean),
        workDays: form?.workDays ?? [],
      }),
    onSuccess: (data) => {
      pushToast('Paramètres enregistrés.');
      queryClient.setQueryData(['me'], (current: any) => (current ? { ...current, settings: data } : current));
      setError(null);
    },
    onError: (err: any) => setError(err?.message ?? 'Enregistrement impossible.'),
  });

  const togglePermission = useMutation({
    mutationFn: (payload: { role: string; module: string; action: string; allowed: boolean }) => api.put<{ matrix: any }>('/permissions', payload),
    onSuccess: (data) => {
      queryClient.setQueryData(['permissions'], (current: any) => (current ? { ...current, matrix: data.matrix } : current));
      pushToast('Permission mise à jour.');
    },
    onError: (err: any) => pushToast(err?.message ?? 'Permission refusée.', 'error'),
  });

  const { data: incidents } = useQuery({
    queryKey: ['traffic-incidents'],
    queryFn: () => api.get<TrafficIncident[]>('/traffic/incidents'),
    enabled: tab === 'horaires' && canRead,
  });

  const addIncident = useMutation({
    mutationFn: () =>
      api.post('/traffic/incidents', {
        label: incidentForm.label,
        lat: Number(incidentForm.lat),
        lng: Number(incidentForm.lng),
        radiusM: Number(incidentForm.radiusM) || 400,
        delayMin: Number(incidentForm.delayMin) || 10,
        activeFrom: incidentForm.activeFrom || null,
        activeTo: incidentForm.activeTo || null,
      }),
    onSuccess: () => {
      pushToast('Imprévu enregistré : pris en compte à la prochaine optimisation.');
      setIncidentForm({ label: '', lat: '', lng: '', radiusM: '400', delayMin: '10', activeFrom: '', activeTo: '' });
      setIncidentError(null);
      queryClient.invalidateQueries({ queryKey: ['traffic-incidents'] });
    },
    onError: (err: any) => setIncidentError(err?.message ?? 'Enregistrement impossible.'),
  });

  const removeIncident = useMutation({
    mutationFn: (id: string) => api.del(`/traffic/incidents/${id}`),
    onSuccess: () => {
      pushToast('Imprévu retiré.');
      queryClient.invalidateQueries({ queryKey: ['traffic-incidents'] });
    },
  });

  const geocodeDepot = useMutation({
    mutationFn: async () => {
      const address = [form?.depotAddress, form?.companyCity].filter(Boolean).join(', ');
      if (!address) throw new Error("Renseignez l'adresse du dépôt avant de la géocoder.");
      return api.post<{ lat: number; lng: number; label: string; city: string | null }>('/geo/geocode', { address });
    },
    onSuccess: (found) => {
      setForm((current) =>
        current
          ? {
              ...current,
              depotLat: found.lat,
              depotLng: found.lng,
              companyCity: current.companyCity || found.city || '',
            }
          : current,
      );
      pushToast(`Position détectée : ${found.lat.toFixed(4)}, ${found.lng.toFixed(4)} — enregistrez les paramètres.`);
    },
    onError: (err: any) => pushToast(err?.message ?? 'Géocodage du dépôt impossible.', 'error'),
  });

  const modules = useMemo(() => MODULES, []);

  if (!form) return <Loading />;

  return (
    <div>
      <PageHeader
        title="Paramètres"
        subtitle="Identité de l'entreprise, seuils d'échéance, rôles et automatisations."
        actions={
          ['entreprise', 'echeances', 'horaires'].includes(tab) ? (
            canUpdate && (
              <Button icon="save" loading={saveSettings.isPending} onClick={() => saveSettings.mutate()}>
                Enregistrer
              </Button>
            )
          ) : undefined
        }
      />

      <div className="mb-4">
        <Tabs
          value={tab}
          onChange={setTab}
          items={[
            { value: 'entreprise', label: 'Entreprise', icon: 'building' },
            { value: 'horaires', label: 'Horaires & logistique', icon: 'routes' },
            { value: 'echeances', label: "Seuils d'échéance", icon: 'clock' },
            { value: 'permissions', label: 'Rôles & permissions', icon: 'people' },
            { value: 'automatisations', label: 'Automatisations', icon: 'spark' },
          ]}
        />
      </div>

      {error && (
        <div className="mb-3">
          <ErrorBox message={error} />
        </div>
      )}

      {tab === 'entreprise' && (
        <Card title="Identité de l'entreprise" subtitle="Ces informations apparaissent sur les documents imprimés.">
          <FormGrid>
            <Field label="Nom commercial">
              <Input value={form.companyName ?? ''} disabled={!canUpdate} onChange={(event) => setForm({ ...form, companyName: event.target.value })} />
            </Field>
            <Field label="Raison sociale">
              <Input value={form.companyLegalName ?? ''} disabled={!canUpdate} onChange={(event) => setForm({ ...form, companyLegalName: event.target.value })} />
            </Field>
            <Field label="Slogan / activité" hint="Affiché sur les documents imprimés">
              <Input value={form.companySlogan ?? ''} disabled={!canUpdate} onChange={(event) => setForm({ ...form, companySlogan: event.target.value })} />
            </Field>
            <FormRow>
              <Field label="Adresse">
                <Input value={form.companyAddress ?? ''} disabled={!canUpdate} onChange={(event) => setForm({ ...form, companyAddress: event.target.value })} />
              </Field>
            </FormRow>
            <Field label="Ville">
              <Input value={form.companyCity ?? ''} disabled={!canUpdate} onChange={(event) => setForm({ ...form, companyCity: event.target.value })} />
            </Field>
            <Field label="Code postal">
              <Input value={form.companyPostalCode ?? ''} disabled={!canUpdate} onChange={(event) => setForm({ ...form, companyPostalCode: event.target.value })} />
            </Field>
            <Field label="Pays">
              <Input value={form.companyCountry ?? ''} disabled={!canUpdate} onChange={(event) => setForm({ ...form, companyCountry: event.target.value })} placeholder="Maroc" />
            </Field>
            <Field label="Identifiant fiscal">
              <Input value={form.companyTaxId ?? ''} disabled={!canUpdate} onChange={(event) => setForm({ ...form, companyTaxId: event.target.value })} />
            </Field>
            <Field label="Téléphone">
              <Input value={form.companyPhone ?? ''} disabled={!canUpdate} onChange={(event) => setForm({ ...form, companyPhone: event.target.value })} />
            </Field>
            <Field label="E-mail">
              <Input value={form.companyEmail ?? ''} disabled={!canUpdate} onChange={(event) => setForm({ ...form, companyEmail: event.target.value })} />
            </Field>
            <Field label="Registre de commerce (RC)">
              <Input value={form.companyRc ?? ''} disabled={!canUpdate} onChange={(event) => setForm({ ...form, companyRc: event.target.value })} />
            </Field>
            <Field label="Site web">
              <Input value={form.companyWebsite ?? ''} disabled={!canUpdate} onChange={(event) => setForm({ ...form, companyWebsite: event.target.value })} placeholder="https://…" />
            </Field>
            <Field label="Devise">
              <Select value={form.currency} disabled={!canUpdate} onChange={(event) => setForm({ ...form, currency: event.target.value })}>
                {['MAD', 'EUR', 'USD', 'TND', 'DZD', 'XOF'].map((currency) => (
                  <option key={currency} value={currency}>
                    {currency}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Dépôt de départ des tournées">
              <Input value={form.depotAddress ?? ''} disabled={!canUpdate} onChange={(event) => setForm({ ...form, depotAddress: event.target.value })} />
            </Field>
            <Field label="Latitude du dépôt">
              <Input
                value={String(form.depotLat ?? '')}
                disabled={!canUpdate}
                onChange={(event) => setForm({ ...form, depotLat: event.target.value === '' ? null : Number(event.target.value) })}
              />
            </Field>
            <Field label="Longitude du dépôt">
              <Input
                value={String(form.depotLng ?? '')}
                disabled={!canUpdate}
                onChange={(event) => setForm({ ...form, depotLng: event.target.value === '' ? null : Number(event.target.value) })}
              />
            </Field>
            <FormRow>
              <Field label="Mentions de bas de page" hint="Conditions, coordonnées bancaires ou mentions légales imprimées.">
                <Textarea value={form.invoiceFooter ?? ''} disabled={!canUpdate} onChange={(event) => setForm({ ...form, invoiceFooter: event.target.value })} />
              </Field>
            </FormRow>
            <FormRow>
              <Field label="Service d'itinéraires (OSRM)" hint="Utilisé pour l'optimisation réelle des tournées.">
                <Input value={form.osrmBaseUrl ?? ''} disabled={!canUpdate} onChange={(event) => setForm({ ...form, osrmBaseUrl: event.target.value })} />
              </Field>
            </FormRow>
          </FormGrid>
          {!canUpdate && <p className="mt-3 text-[11px] text-amber-600">Votre rôle ne permet pas de modifier les paramètres.</p>}
        </Card>
      )}

      {tab === 'echeances' && (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
          <Card title="Seuils de couleur des échéances" subtitle="La couleur de chaque tâche est recalculée à partir de ces valeurs.">
            <FormGrid>
              <Field label="Jaune à partir de (jours avant l'échéance)" hint="Au-delà : vert">
                <Input
                  type="number"
                  min={1}
                  value={form.taskThresholdYellowDays}
                  disabled={!canUpdate}
                  onChange={(event) => setForm({ ...form, taskThresholdYellowDays: Number(event.target.value) })}
                />
              </Field>
              <Field label="Orange à partir de (jours avant l'échéance)" hint="Doit rester inférieur au seuil jaune">
                <Input
                  type="number"
                  min={0}
                  value={form.taskThresholdOrangeDays}
                  disabled={!canUpdate}
                  onChange={(event) => setForm({ ...form, taskThresholdOrangeDays: Number(event.target.value) })}
                />
              </Field>
            </FormGrid>
            <div className="mt-4 space-y-2">
              {[
                { tone: 'bg-emerald-500', label: 'Vert — tâche terminée ou échéance éloignée' },
                { tone: 'bg-amber-400', label: `Jaune — échéance dans ${form.taskThresholdYellowDays} jours ou moins` },
                { tone: 'bg-orange-500', label: `Orange — échéance dans ${form.taskThresholdOrangeDays} jours ou moins` },
                { tone: 'bg-red-500', label: 'Rouge — tâche en retard' },
              ].map((entry) => (
                <div key={entry.label} className="flex items-center gap-2 rounded-lg border border-line px-3 py-2">
                  <span className={cx('h-2.5 w-2.5 rounded-full', entry.tone)} />
                  <span className="text-xs text-slate-600">{entry.label}</span>
                </div>
              ))}
            </div>
          </Card>
          <Card title="Rappel">
            <p className="text-xs leading-relaxed text-slate-600">
              Les seuils s'appliquent immédiatement aux vues liste, kanban et calendrier, ainsi qu'aux notifications d'échéance. Le serveur
              recalcule la couleur à chaque lecture : aucune donnée de tâche n'est modifiée.
            </p>
          </Card>
        </div>
      )}

      {tab === 'horaires' && (
        <div className="space-y-4">
          <Card title="Horaires de l'entreprise" subtitle="Ces horaires servent de point de départ aux tournées et de créneau par défaut aux livraisons.">
            <FormGrid>
              <Field label="Début de journée">
                <Input
                  type="time"
                  value={form.workStart}
                  disabled={!canUpdate}
                  onChange={(event) => setForm({ ...form, workStart: event.target.value })}
                />
              </Field>
              <Field label="Fin de journée">
                <Input type="time" value={form.workEnd} disabled={!canUpdate} onChange={(event) => setForm({ ...form, workEnd: event.target.value })} />
              </Field>
              <Field label="Fuseau horaire">
                <Select value={form.timezone} disabled={!canUpdate} onChange={(event) => setForm({ ...form, timezone: event.target.value })}>
                  {['Africa/Casablanca', 'Africa/Algiers', 'Africa/Tunis', 'Europe/Paris', 'Africa/Dakar', 'UTC'].map((zone) => (
                    <option key={zone} value={zone}>
                      {zone}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Durée d'un arrêt (minutes)" hint="Temps de déchargement moyen ajouté entre deux clients">
                <Input
                  type="number"
                  min={5}
                  max={240}
                  value={form.deliverySlotMinutes}
                  disabled={!canUpdate}
                  onChange={(event) => setForm({ ...form, deliverySlotMinutes: Number(event.target.value) })}
                />
              </Field>
            </FormGrid>
            <div className="mt-3">
              <p className="mb-1.5 text-xs font-medium text-slate-600">Jours travaillés</p>
              <div className="flex flex-wrap gap-1.5">
                {WEEK_DAYS.map((day) => {
                  const active = (form.workDays ?? []).includes(day.value);
                  return (
                    <label
                      key={day.value}
                      className={cx(
                        'cursor-pointer rounded-lg border px-2.5 py-1 text-xs font-medium transition',
                        active ? 'border-brand bg-brand-soft text-brand-600' : 'border-line bg-white text-slate-600 hover:bg-slate-50',
                        !canUpdate && 'cursor-not-allowed opacity-60',
                      )}
                    >
                      <input
                        type="checkbox"
                        className="hidden"
                        checked={active}
                        disabled={!canUpdate}
                        onChange={(event) =>
                          setForm({
                            ...form,
                            workDays: event.target.checked
                              ? [...(form.workDays ?? []), day.value].sort((a, b) => a - b)
                              : (form.workDays ?? []).filter((value) => value !== day.value),
                          })
                        }
                      />
                      {day.label}
                    </label>
                  );
                })}
              </div>
            </div>
          </Card>

          <Card title="Dépôt et véhicules" subtitle="Le dépôt est le point de départ par défaut ; la flotte alimente les formulaires de livraison.">
            <FormGrid>
              <FormRow>
                <Field label="Adresse du dépôt" hint="Utilisez le bouton pour détecter automatiquement la position GPS.">
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <Input
                      value={form.depotAddress ?? ''}
                      disabled={!canUpdate}
                      onChange={(event) => setForm({ ...form, depotAddress: event.target.value })}
                      placeholder="Zone industrielle, rue…"
                    />
                    <Button
                      type="button"
                      variant="secondary"
                      icon="mapPin"
                      loading={geocodeDepot.isPending}
                      disabled={!canUpdate}
                      onClick={() => geocodeDepot.mutate()}
                    >
                      Détecter la position
                    </Button>
                  </div>
                </Field>
              </FormRow>
              <Field label="Latitude du dépôt">
                <Input
                  value={String(form.depotLat ?? '')}
                  disabled={!canUpdate}
                  onChange={(event) => setForm({ ...form, depotLat: event.target.value === '' ? null : Number(event.target.value) })}
                />
              </Field>
              <Field label="Longitude du dépôt">
                <Input
                  value={String(form.depotLng ?? '')}
                  disabled={!canUpdate}
                  onChange={(event) => setForm({ ...form, depotLng: event.target.value === '' ? null : Number(event.target.value) })}
                />
              </Field>
              <Field label="Véhicule par défaut" hint="Applique son profil de vitesse et de congestion">
                <Select
                  value={form.defaultVehicle}
                  disabled={!canUpdate}
                  onChange={(event) => setForm({ ...form, defaultVehicle: event.target.value })}
                >
                  {VEHICLE_CHOICES.map((vehicle) => (
                    <option key={vehicle.value} value={vehicle.value}>
                      {vehicle.label}
                    </option>
                  ))}
                </Select>
              </Field>
              <FormRow>
                <Field label="Flotte (un véhicule par ligne)" hint="Ces libellés apparaissent dans les livraisons et les tournées. Laissez vide pour une saisie libre.">
                  <Textarea
                    value={(form.vehicles ?? []).join('\n')}
                    disabled={!canUpdate}
                    onChange={(event) => setForm({ ...form, vehicles: event.target.value.split('\n') })}
                    placeholder="Camionnette 123-A-45&#10;Moto 456-B-78"
                  />
                </Field>
              </FormRow>
            </FormGrid>
          </Card>

          <Card
            title="Circulation et imprévus"
            subtitle="Modèle horaire gratuit : les heures de pointe ralentissent les tournées, la moto y échappe en partie."
          >
            <FormGrid>
              <Field label="Profil de circulation">
                <Select
                  value={form.trafficProfile}
                  disabled={!canUpdate}
                  onChange={(event) => setForm({ ...form, trafficProfile: event.target.value as Settings['trafficProfile'] })}
                >
                  <option value="urbain">Urbain dense</option>
                  <option value="mixte">Mixte ville / route</option>
                  <option value="route">Route / interurbain</option>
                </Select>
              </Field>
              <Field label="Facteur aux heures de pointe" hint="1,4 = +40 % de temps aux pics (8 h, 18 h)">
                <Input
                  value={String(form.trafficPeakFactor ?? 1.4)}
                  disabled={!canUpdate}
                  onChange={(event) => setForm({ ...form, trafficPeakFactor: Number(event.target.value) })}
                />
              </Field>
              <FormRow>
                <Field label="Service de géocodage" hint="Nominatim (OpenStreetMap), gratuit et sans clé API.">
                  <Input
                    value={form.geocodeBaseUrl ?? ''}
                    disabled={!canUpdate}
                    onChange={(event) => setForm({ ...form, geocodeBaseUrl: event.target.value })}
                  />
                </Field>
              </FormRow>
            </FormGrid>

            <div className="mt-4 rounded-xl border border-line p-3">
              <p className="mb-2 text-xs font-semibold text-ink">Imprévus en cours</p>
              {(incidents ?? []).length === 0 ? (
                <p className="text-[11px] text-muted">Aucun imprévu déclaré. Ajoutez un accident ou une rue barrée pour allonger les trajets concernés.</p>
              ) : (
                <div className="space-y-1.5">
                  {(incidents ?? []).map((incident) => (
                    <div key={incident.id} className="flex items-center justify-between gap-2 rounded-lg border border-line px-2.5 py-1.5 text-[11px]">
                      <span className="min-w-0">
                        <span className="font-medium text-ink">{incident.label}</span>
                        <span className="ml-2 text-muted">
                          +{incident.delayMin} min · rayon {incident.radiusM} m
                          {incident.activeFrom || incident.activeTo ? ` · ${incident.activeFrom || '00:00'}–${incident.activeTo || '23:59'}` : ''}
                        </span>
                      </span>
                      <Button size="sm" variant="ghost" icon="trash" className="text-red-600 hover:bg-red-50" onClick={() => removeIncident.mutate(incident.id)}>
                        Retirer
                      </Button>
                    </div>
                  ))}
                </div>
              )}

              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                {incidentError && (
                  <div className="sm:col-span-2">
                    <ErrorBox message={incidentError} />
                  </div>
                )}
                <Field label="Libellé de l'imprévu">
                  <Input
                    value={incidentForm.label}
                    onChange={(event) => setIncidentForm({ ...incidentForm, label: event.target.value })}
                    placeholder="Travaux avenue Hassan II"
                  />
                </Field>
                <Field label="Retard ajouté (minutes)">
                  <Input
                    value={incidentForm.delayMin}
                    onChange={(event) => setIncidentForm({ ...incidentForm, delayMin: event.target.value })}
                    inputMode="numeric"
                  />
                </Field>
                <Field label="Latitude">
                  <Input value={incidentForm.lat} onChange={(event) => setIncidentForm({ ...incidentForm, lat: event.target.value })} inputMode="decimal" />
                </Field>
                <Field label="Longitude">
                  <Input value={incidentForm.lng} onChange={(event) => setIncidentForm({ ...incidentForm, lng: event.target.value })} inputMode="decimal" />
                </Field>
                <Field label="Rayon concerné (mètres)">
                  <Input
                    value={incidentForm.radiusM}
                    onChange={(event) => setIncidentForm({ ...incidentForm, radiusM: event.target.value })}
                    inputMode="numeric"
                  />
                </Field>
                <div className="grid grid-cols-2 gap-2">
                  <Field label="Actif de">
                    <Input type="time" value={incidentForm.activeFrom} onChange={(event) => setIncidentForm({ ...incidentForm, activeFrom: event.target.value })} />
                  </Field>
                  <Field label="à">
                    <Input type="time" value={incidentForm.activeTo} onChange={(event) => setIncidentForm({ ...incidentForm, activeTo: event.target.value })} />
                  </Field>
                </div>
              </div>
              <div className="mt-2 flex justify-end">
                <Button
                  size="sm"
                  icon="plus"
                  disabled={!canUpdate || !incidentForm.label || !incidentForm.lat || !incidentForm.lng}
                  loading={addIncident.isPending}
                  onClick={() => addIncident.mutate()}
                >
                  Ajouter l'imprévu
                </Button>
              </div>
            </div>
          </Card>
        </div>
      )}

      {tab === 'permissions' && (
        <Card
          title="Matrice des permissions"
          subtitle="Chaque case est appliquée côté serveur sur les routes de l'API."
          action={
            <Select value={role} onChange={(event) => setRole(event.target.value)} className="w-auto">
              {ROLES.map((key) => (
                <option key={key} value={key}>
                  {ROLE_LABELS[key]}
                </option>
              ))}
            </Select>
          }
          bodyClassName="p-0"
        >
          {!permissions ? (
            <EmptyState icon="settings" title="Accès restreint" message="Votre rôle ne permet pas de consulter les permissions." />
          ) : (
            <Table className="rounded-none border-0">
              <THead>
                <TRow className="hover:bg-transparent">
                  <TH>Module</TH>
                  {ACTIONS.map((action) => (
                    <TH key={action.key} className="text-center">
                      {action.label}
                    </TH>
                  ))}
                </TRow>
              </THead>
              <tbody>
                {modules.map((module) => (
                  <TRow key={module.key}>
                    <TD>
                      <span className="flex items-center gap-2 text-xs font-medium text-ink">
                        <Icon name={module.icon} size={14} className="text-slate-400" />
                        {module.label}
                      </span>
                    </TD>
                    {ACTIONS.map((action) => {
                      const allowed = Boolean(permissions.matrix?.[role]?.[module.permissionModule]?.[action.key]);
                      return (
                        <TD key={action.key} className="text-center">
                          <input
                            type="checkbox"
                            className="h-4 w-4 accent-[#FF7A00] disabled:opacity-40"
                            checked={role === 'admin' ? true : allowed}
                            disabled={!canUpdate || role === 'admin'}
                            onChange={(event) =>
                              togglePermission.mutate({ role, module: module.permissionModule, action: action.key, allowed: event.target.checked })
                            }
                          />
                        </TD>
                      );
                    })}
                  </TRow>
                ))}
              </tbody>
            </Table>
          )}
          <div className="border-t border-line px-3 py-2 text-[11px] text-muted">
            Le rôle Administrateur conserve tous les droits. Modifier une permission prend effet à la requête suivante de l'utilisateur
            concerné.
          </div>
        </Card>
      )}

      {tab === 'automatisations' && (
        <Card title="Journal des automatisations" subtitle="Chaque automatisation est idempotente : une clé unique empêche toute action en double.">
          {!automations ? (
            <Loading />
          ) : automations.length === 0 ? (
            <EmptyState icon="spark" title="Aucune automatisation déclenchée" message="Validez une commande pour générer sa livraison." />
          ) : (
            <div className="space-y-1.5">
              {automations.map((entry) => (
                <div key={entry.id} className="flex items-start justify-between gap-2 rounded-lg border border-line px-3 py-2 text-[11px]">
                  <span className="min-w-0">
                    <Badge tone="brand">{entry.kind}</Badge>
                    <span className="ml-2 text-slate-600">{entry.detail}</span>
                  </span>
                  <span className="shrink-0 text-slate-400">{dateTimeFr(entry.createdAt)}</span>
                </div>
              ))}
            </div>
          )}
          <div className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-[11px] text-muted">
            Automatisations actives : commande validée → livraison ; livraison planifiée → tâche chauffeur ; livraison terminée → statut de la
            commande ; devis accepté → proposition de conversion ; échéances et retards → notifications.
          </div>
        </Card>
      )}
    </div>
  );
}
