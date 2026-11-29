import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, downloadCsv } from '../lib/api';
import { useMe, usePerm } from '../lib/hooks';
import { cx, dateTimeFr } from '../lib/format';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorBox,
  Field,
  Input,
  Loading,
  Modal,
  PageHeader,
  Table,
  Tabs,
  THead,
  TD,
  TH,
  TRow,
  useConfirm,
} from '../components/ui';
import { Icon } from '../components/Icons';
import { useUi } from '../store/ui';
import type { SyncJournalEntry, SyncSheet } from '../lib/types';

type SheetsResponse = {
  sheets: SyncSheet[];
  connector: { configured: boolean; url: string; tokenMasked: string; autoEnabled: boolean; intervalMinutes: number; lastSyncAt: string | null };
};

type MirrorStatus = { configured: boolean; enabled: boolean; lastMirrorAt: string | null };

export default function SyncPage() {
  const { data: me } = useMe();
  const queryClient = useQueryClient();
  const pushToast = useUi((state) => state.pushToast);
  const canRead = usePerm('sync', 'read');
  const canWrite = usePerm('sync', 'update');
  const confirm = useConfirm();
  const [tab, setTab] = useState('sheets');
  const [report, setReport] = useState<string | null>(null);
  const [scriptOpen, setScriptOpen] = useState(false);
  const [connector, setConnector] = useState({ url: '', token: '', autoEnabled: false, intervalMinutes: '30' });
  const fileInputs = useRef<Record<string, HTMLInputElement | null>>({});

  const { data, isLoading } = useQuery({
    queryKey: ['sync-sheets'],
    queryFn: () => api.get<SheetsResponse>('/sync/sheets'),
    enabled: canRead,
  });

  const { data: journal } = useQuery({
    queryKey: ['sync-journal'],
    queryFn: () => api.get<SyncJournalEntry[]>('/sync/journal'),
    enabled: canRead,
  });

  const { data: mirrorStatus } = useQuery({
    queryKey: ['mirror-status'],
    queryFn: () => api.get<MirrorStatus>('/mirror/status'),
    enabled: canRead,
  });

  const saveMirror = useMutation({
    mutationFn: (enabled: boolean) => api.patch('/settings', { sheetsMirrorEnabled: enabled }),
    onSuccess: (_data, enabled) => {
      pushToast(enabled ? 'Miroir Google Sheets activé.' : 'Miroir Google Sheets désactivé.');
      queryClient.invalidateQueries({ queryKey: ['mirror-status'] });
      queryClient.invalidateQueries({ queryKey: ['me'] });
    },
    onError: (err: any) => pushToast(err?.message ?? 'Enregistrement impossible.', 'error'),
  });

  const mirrorPush = useMutation({
    mutationFn: () => api.post<{ counts: Record<string, number> }>('/mirror/push'),
    onSuccess: (result) => {
      const total = Object.values(result.counts ?? {}).reduce((sum, value) => sum + Number(value ?? 0), 0);
      pushToast(`Base publiée : ${total} ligne(s) dans Google Sheets.`);
      queryClient.invalidateQueries({ queryKey: ['mirror-status'] });
      queryClient.invalidateQueries({ queryKey: ['sync-journal'] });
    },
    onError: (err: any) => pushToast(err?.message ?? 'Publication impossible.', 'error'),
  });

  const mirrorRestore = useMutation({
    mutationFn: () => api.post<{ total: number; details: { sheet: string; rows: number }[] }>('/mirror/restore', { confirm: true }),
    onSuccess: (result) => {
      pushToast(`Base restaurée depuis la feuille : ${result.total} enregistrement(s).`);
      queryClient.invalidateQueries();
    },
    onError: (err: any) => pushToast(err?.message ?? 'Restauration impossible.', 'error'),
  });

  const { data: script } = useQuery({
    queryKey: ['sync-script'],
    queryFn: () => api.get<{ filename: string; content: string }>('/sync/script'),
    enabled: scriptOpen,
  });

  const importSheet = useMutation({
    mutationFn: ({ sheet, csv }: { sheet: string; csv: string }) =>
      api.post<{ writtenCount: number; readCount: number; skippedCount: number; conflicts: { reason: string }[]; errors: string[] }>(
        `/sync/import/${sheet}`,
        { csv },
      ),
    onSuccess: (result, variables) => {
      const parts = [`${variables.sheet} : ${result.writtenCount} écrit(s) sur ${result.readCount} ligne(s)`];
      if (result.skippedCount) parts.push(`${result.skippedCount} inchangé(s)`);
      if (result.conflicts.length) parts.push(`${result.conflicts.length} conflit(s) : ${result.conflicts[0]?.reason ?? ''}`);
      if (result.errors.length) parts.push(`${result.errors.length} erreur(s)`);
      setReport(parts.join(' · '));
      pushToast('Import terminé.');
      queryClient.invalidateQueries();
    },
    onError: (err: any) => setReport(err?.message ?? 'Import impossible.'),
  });

  const saveConnector = useMutation({
    mutationFn: () =>
      api.put('/sync/connector', {
        url: connector.url || data?.connector.url || '',
        token: connector.token || undefined,
        autoEnabled: connector.autoEnabled,
        intervalMinutes: Number(connector.intervalMinutes) || 30,
      }),
    onSuccess: () => {
      pushToast('Connecteur enregistré.');
      setConnector({ ...connector, token: '' });
      queryClient.invalidateQueries({ queryKey: ['sync-sheets'] });
      queryClient.invalidateQueries({ queryKey: ['sync-connector'] });
    },
    onError: (err: any) => pushToast(err?.message ?? 'Enregistrement impossible.', 'error'),
  });

  const pushToSheets = useMutation({
    mutationFn: () => api.post<{ counts: Record<string, number> }>('/sync/push'),
    onSuccess: (result) => {
      const total = Object.values(result.counts ?? {}).reduce((sum, value) => sum + Number(value ?? 0), 0);
      pushToast(`${total} ligne(s) envoyée(s) vers Google Sheets.`);
      setReport(`Export vers Google Sheets : ${total} ligne(s) écrites par le script.`);
      queryClient.invalidateQueries({ queryKey: ['sync-journal'] });
    },
    onError: (err: any) => setReport(err?.message ?? 'Envoi impossible.'),
  });

  const pullFromSheets = useMutation({
    mutationFn: () => api.post<{ written: number; conflicts: number }>('/sync/pull'),
    onSuccess: (result) => {
      pushToast(`Import terminé : ${result.written} écrit(s), ${result.conflicts} conflit(s).`);
      setReport(`Import depuis Google Sheets : ${result.written} enregistrement(s) écrit(s), ${result.conflicts} conflit(s) détecté(s).`);
      queryClient.invalidateQueries();
    },
    onError: (err: any) => setReport(err?.message ?? 'Import impossible.'),
  });

  if (!canRead) {
    return (
      <Card>
        <EmptyState icon="sync" title="Accès restreint" message="Votre rôle ne permet pas de consulter la synchronisation." />
      </Card>
    );
  }

  return (
    <div>
      <PageHeader
        title="Synchronisation Google Sheets"
        subtitle="Export et import par enregistrement (id + version), détection des conflits et journal complet."
        actions={
          <Badge tone={data?.connector.configured ? 'green' : 'neutral'} dot>
            {data?.connector.configured ? 'Connecteur configuré' : 'Connecteur non configuré'}
          </Badge>
        }
      />

      <div className="mb-4">
        <Tabs
          value={tab}
          onChange={setTab}
          items={[
            { value: 'sheets', label: 'Feuilles & CSV', icon: 'file' },
            { value: 'connector', label: 'Connecteur Apps Script', icon: 'sync' },
            { value: 'base', label: 'Base de données Sheets', icon: 'file' },
            { value: 'journal', label: 'Journal', icon: 'clock' },
          ]}
        />
      </div>

      {report && (
        <div className="mb-3 flex items-start gap-2 rounded-xl border border-line bg-white px-3 py-2.5 text-xs text-slate-700">
          <Icon name="info" size={14} className="mt-0.5 shrink-0 text-brand" />
          <span className="flex-1">{report}</span>
          <button type="button" onClick={() => setReport(null)} aria-label="Fermer">
            <Icon name="close" size={13} />
          </button>
        </div>
      )}

      {isLoading ? (
        <Loading />
      ) : tab === 'sheets' ? (
        <Card
          title="Feuilles distinctes"
          subtitle="Chaque export contient id, createdAt, updatedAt, version et deletedAt pour un import sans doublon."
          bodyClassName="p-0"
        >
          <Table className="rounded-none border-0">
            <THead>
              <TRow className="hover:bg-transparent">
                <TH>Feuille</TH>
                <TH>Colonnes</TH>
                <TH className="text-center">Enregistrements</TH>
                <TH className="text-right">Actions</TH>
              </TRow>
            </THead>
            <tbody>
              {(data?.sheets ?? []).map((sheet) => (
                <TRow key={sheet.key}>
                  <TD className="whitespace-nowrap">
                    <p className="text-xs font-medium text-ink">{sheet.label}</p>
                    <p className="font-mono text-[10px] text-slate-400">{sheet.key}</p>
                  </TD>
                  <TD className="max-w-[320px]">
                    <p className="truncate font-mono text-[10px] text-slate-500">{sheet.columns.join(' · ')}</p>
                  </TD>
                  <TD className="text-center text-xs font-medium tabular-nums">{sheet.count}</TD>
                  <TD>
                    <div className="flex justify-end gap-1.5">
                      <Button size="sm" variant="secondary" icon="download" onClick={() => downloadCsv(`/sync/export/${sheet.key}`, `tadbir-${sheet.key}.csv`)}>
                        CSV
                      </Button>
                      {canWrite && (
                        <>
                          <Button size="sm" variant="secondary" icon="upload" onClick={() => fileInputs.current[sheet.key]?.click()}>
                            Importer
                          </Button>
                          <input
                            ref={(node) => {
                              fileInputs.current[sheet.key] = node;
                            }}
                            type="file"
                            accept=".csv,text/csv,text/plain"
                            className="hidden"
                            onChange={async (event) => {
                              const file = event.target.files?.[0];
                              if (!file) return;
                              const csv = await file.text();
                              importSheet.mutate({ sheet: sheet.key, csv });
                              event.target.value = '';
                            }}
                          />
                        </>
                      )}
                    </div>
                  </TD>
                </TRow>
              ))}
            </tbody>
          </Table>
          <div className="border-t border-line px-3 py-2 text-[11px] text-muted">
            L'import ne remplace jamais une feuille entière : chaque ligne est rapprochée par <code className="font-mono">id</code> (ou par sa
            clé naturelle : code, référence, numéro) puis contrôlée par <code className="font-mono">version</code>.
          </div>
        </Card>
      ) : tab === 'connector' ? (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
          <Card title="Connexion au script Google Apps Script" subtitle="L'URL et le jeton sont stockés uniquement côté serveur.">
            <div className="space-y-3">
              <Field label="URL de déploiement Apps Script" hint="Termine par /exec">
                <Input
                  value={connector.url || data?.connector.url || ''}
                  onChange={(event) => setConnector({ ...connector, url: event.target.value })}
                  placeholder="https://script.google.com/macros/s/…/exec"
                  disabled={!canWrite}
                />
              </Field>
              <Field label="Jeton partagé" hint={data?.connector.tokenMasked ? `Jeton enregistré : ${data.connector.tokenMasked}` : 'Défini dans le script'}>
                <Input
                  type="password"
                  value={connector.token}
                  onChange={(event) => setConnector({ ...connector, token: event.target.value })}
                  placeholder="Laisser vide pour conserver le jeton actuel"
                  disabled={!canWrite}
                />
              </Field>
              <div className="flex flex-wrap gap-3">
                <label className="flex items-center gap-2 text-xs text-slate-600">
                  <input
                    type="checkbox"
                    checked={connector.autoEnabled || data?.connector.autoEnabled || false}
                    onChange={(event) => setConnector({ ...connector, autoEnabled: event.target.checked })}
                    className="h-4 w-4 accent-[#FF7A00]"
                    disabled={!canWrite}
                  />
                  Synchronisation automatique (intervalle)
                </label>
                <Input
                  className="w-24"
                  value={connector.intervalMinutes}
                  onChange={(event) => setConnector({ ...connector, intervalMinutes: event.target.value })}
                  disabled={!canWrite}
                  inputMode="numeric"
                />
                <span className="self-center text-xs text-muted">minutes</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {canWrite && (
                  <Button icon="save" loading={saveConnector.isPending} onClick={() => saveConnector.mutate()}>
                    Enregistrer
                  </Button>
                )}
                {canWrite && (
                  <Button variant="secondary" icon="upload" loading={pushToSheets.isPending} disabled={!data?.connector.configured} onClick={() => pushToSheets.mutate()}>
                    Envoyer vers Sheets
                  </Button>
                )}
                {canWrite && (
                  <Button variant="secondary" icon="download" loading={pullFromSheets.isPending} disabled={!data?.connector.configured} onClick={() => pullFromSheets.mutate()}>
                    Importer depuis Sheets
                  </Button>
                )}
                <Button variant="ghost" icon="file" onClick={() => setScriptOpen(true)}>
                  Voir le script
                </Button>
              </div>
              {!data?.connector.configured && (
                <ErrorBox message="Aucun connecteur actif : la synchronisation directe est désactivée. Déployez le script fourni puis collez son URL et son jeton — l'export/import CSV reste disponible immédiatement." />
              )}
              <p className="text-[11px] text-muted">Dernière synchronisation : {data?.connector.lastSyncAt ? dateTimeFr(data.connector.lastSyncAt) : 'jamais'}</p>
            </div>
          </Card>

          <Card title="Mise en place" subtitle="4 étapes, une seule fois">
            <ol className="space-y-2.5 text-[11px] text-slate-600">
              {[
                'Ouvrez script.google.com et créez un nouveau projet.',
                'Collez le contenu du fichier Code.gs fourni (bouton « Voir le script ») et remplacez SHARED_TOKEN par une valeur longue et aléatoire.',
                'Déployez en « Application web », exécuter en tant que vous, accès « Toute personne ».',
                'Collez l\'URL /exec ci-contre avec le même jeton, enregistrez, puis lancez un envoi de test.',
              ].map((step, index) => (
                <li key={step} className="flex gap-2">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-ink text-[10px] font-semibold text-white">{index + 1}</span>
                  <span>{step}</span>
                </li>
              ))}
            </ol>
            <p className="mt-3 rounded-lg bg-slate-50 px-2.5 py-2 text-[10px] text-muted">
              Tadbir n'invente jamais un état de synchronisation : le résultat affiché provient de la réponse réelle du script.
            </p>
          </Card>
        </div>
      ) : tab === 'base' ? (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
          <Card
            title="Google Sheets comme base de données"
            subtitle="Une feuille par entité (Clients, Commandes, Tâches, Tournées…) et un onglet paramètres, dans le classeur de l'entreprise."
          >
            <div className="space-y-3">
              <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-line px-3 py-2.5">
                <input
                  type="checkbox"
                  checked={mirrorStatus?.enabled ?? false}
                  disabled={!canWrite || !mirrorStatus?.configured}
                  onChange={(event) => saveMirror.mutate(event.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-[#FF7A00] disabled:opacity-40"
                />
                <span>
                  <span className="block text-xs font-medium text-ink">Répliquer la base après chaque modification</span>
                  <span className="block text-[11px] text-muted">
                    Le serveur envoie la base complète dans la feuille 4 secondes après la dernière écriture (jamais de donnée inventée).
                  </span>
                </span>
              </label>
              <div className="flex flex-wrap gap-2">
                <Button icon="upload" loading={mirrorPush.isPending} disabled={!canWrite || !mirrorStatus?.configured} onClick={() => mirrorPush.mutate()}>
                  Publier toute la base
                </Button>
                <Button
                  variant="secondary"
                  icon="download"
                  loading={mirrorRestore.isPending}
                  disabled={!canWrite || !mirrorStatus?.configured}
                  onClick={async () => {
                    if (
                      await confirm({
                        title: 'Remplacer la base locale ?',
                        message: 'Toutes les données locales seront remplacées par le contenu de la feuille Google. Les comptes et mots de passe ne sont pas concernés.',
                        danger: true,
                        confirmLabel: 'Restaurer',
                      })
                    ) {
                      mirrorRestore.mutate();
                    }
                  }}
                >
                  Restaurer depuis la feuille
                </Button>
              </div>
              <p className="text-[11px] text-muted">
                Dernière réplication : {mirrorStatus?.lastMirrorAt ? dateTimeFr(mirrorStatus.lastMirrorAt) : 'jamais'} · Connecteur :{' '}
                {mirrorStatus?.configured ? 'configuré' : 'non configuré'}
              </p>
              {!mirrorStatus?.configured && (
                <ErrorBox message="Configurez d'abord l'URL et le jeton du script Apps Script dans l'onglet « Connecteur », puis revenez ici." />
              )}
              <div className="rounded-lg bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
                <p className="font-medium text-ink">Ce que contient la feuille</p>
                <p className="mt-1">
                  13 onglets métier (clients, fournisseurs, employés, produits, commandes, lignes, devis, livraisons, tournées, arrêts, tâches) plus un
                  onglet <code className="font-mono">settings</code> pour l'identité de l'entreprise, les horaires et le dépôt. Le jeton du connecteur n'est
                  jamais écrit dans la feuille.
                </p>
              </div>
            </div>
          </Card>
          <Card title="Hébergement sans disque" subtitle="Cloudflare / Vercel effacent les fichiers entre deux requêtes.">
            <p className="text-[11px] leading-relaxed text-slate-600">
              Sur ce type d'hébergement, la base SQLite locale est temporaire : la feuille Google est la seule source durable. Activez le miroir,
              puis utilisez « Restaurer depuis la feuille » au démarrage. En local, les données restent dans <code className="font-mono">data/tadbir.db</code>
              et la feuille sert de sauvegarde partagée.
            </p>
          </Card>
        </div>
      ) : (
        <Card title="Journal des synchronisations" subtitle="Export, import, envoi et réception, avec conflits et erreurs." bodyClassName="p-0">
          {(journal ?? []).length === 0 ? (
            <EmptyState icon="clock" title="Aucune synchronisation" message="Exportez une feuille ou lancez un envoi vers Google Sheets." />
          ) : (
            <Table className="rounded-none border-0">
              <THead>
                <TRow className="hover:bg-transparent">
                  <TH>Date</TH>
                  <TH>Sens</TH>
                  <TH>Feuille</TH>
                  <TH>Mode</TH>
                  <TH>Statut</TH>
                  <TH className="text-center">Lu</TH>
                  <TH className="text-center">Écrit</TH>
                  <TH className="text-center">Conflits</TH>
                  <TH>Message</TH>
                </TRow>
              </THead>
              <tbody>
                {(journal ?? []).map((entry) => (
                  <TRow key={entry.id}>
                    <TD className="whitespace-nowrap text-[11px]">{dateTimeFr(entry.at)}</TD>
                    <TD className="text-[11px]">{entry.direction}</TD>
                    <TD className="font-mono text-[10px]">{entry.entity}</TD>
                    <TD className="text-[11px]">{entry.mode}</TD>
                    <TD>
                      <Badge tone={entry.status === 'succes' ? 'green' : entry.status === 'partiel' ? 'yellow' : 'red'}>{entry.status}</Badge>
                    </TD>
                    <TD className="text-center text-[11px] tabular-nums">{entry.readCount}</TD>
                    <TD className="text-center text-[11px] tabular-nums">{entry.writtenCount}</TD>
                    <TD className={cx('text-center text-[11px] tabular-nums', entry.conflictCount > 0 && 'font-semibold text-red-600')}>{entry.conflictCount}</TD>
                    <TD className="max-w-[260px] truncate text-[11px] text-muted">{entry.message ?? '—'}</TD>
                  </TRow>
                ))}
              </tbody>
            </Table>
          )}
        </Card>
      )}

      <Modal open={scriptOpen} onClose={() => setScriptOpen(false)} title="Code.gs — connecteur Google Sheets" subtitle="À coller dans un projet Apps Script" width="max-w-3xl">
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <p className="text-xs text-muted">Fichier {script?.filename ?? 'Code.gs'} du dépôt.</p>
            <Button
              size="sm"
              variant="secondary"
              icon="copy"
              onClick={async () => {
                if (!script) return;
                await navigator.clipboard.writeText(script.content);
                pushToast('Script copié dans le presse-papiers.');
              }}
            >
              Copier
            </Button>
          </div>
          <pre className="max-h-[50vh] overflow-auto rounded-lg bg-ink p-3 text-[10px] leading-relaxed text-white/80">
            {script?.content ?? 'Chargement…'}
          </pre>
          <p className="text-[10px] text-muted">
            Le jeton de sécurité (<code className="font-mono">SHARED_TOKEN</code>) doit être identique à celui saisi dans Tadbir. Il n'est
            jamais renvoyé au navigateur par l'API.
          </p>
        </div>
      </Modal>
    </div>
  );
}
