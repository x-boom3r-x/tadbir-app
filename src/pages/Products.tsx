import { useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, downloadCsv } from '../lib/api';
import { useCurrency, usePerm } from '../lib/hooks';
import { money } from '../lib/format';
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
  Table,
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
import type { Product } from '../lib/types';

type FormState = {
  reference: string;
  name: string;
  unit: string;
  price: string;
  vatRate: string;
  description: string;
};

const emptyForm: FormState = {
  reference: '',
  name: '',
  unit: 'unité',
  price: '0',
  vatRate: '20',
  description: '',
};

export default function Products() {
  const queryClient = useQueryClient();
  const pushToast = useUi((state) => state.pushToast);
  const confirm = useConfirm();
  const currency = useCurrency();
  const canCreate = usePerm('products', 'create');
  const canUpdate = usePerm('products', 'update');
  const canDelete = usePerm('products', 'delete');
  const { menu, open: openMenu, close: closeMenu } = useContextMenu();

  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [error, setError] = useState<string | null>(null);
  const [importReport, setImportReport] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const { data: products, isLoading } = useQuery({
    queryKey: ['products', search],
    queryFn: () => api.get<Product[]>(`/products?search=${encodeURIComponent(search)}`),
  });

  const openCreate = () => {
    setEditingId(null);
    setForm(emptyForm);
    setError(null);
    setOpen(true);
  };

  const openEdit = (product: Product) => {
    setEditingId(product.id);
    setForm({
      reference: product.reference,
      name: product.name,
      unit: product.unit,
      price: String(product.price),
      vatRate: String(product.vatRate),
      description: product.description ?? '',
    });
    setError(null);
    setOpen(true);
  };

  const save = useMutation({
    mutationFn: () => {
      const payload = { ...form, description: form.description || null };
      return editingId ? api.patch(`/products/${editingId}`, payload) : api.post('/products', payload);
    },
    onSuccess: () => {
      pushToast(editingId ? 'Produit mis à jour.' : 'Produit créé.');
      queryClient.invalidateQueries({ queryKey: ['products'] });
      queryClient.invalidateQueries({ queryKey: ['lookups'] });
      setOpen(false);
    },
    onError: (err: any) => setError(err?.message ?? 'Enregistrement impossible.'),
  });

  const remove = useMutation({
    mutationFn: (id: string) => api.del(`/products/${id}`),
    onSuccess: () => {
      pushToast('Produit supprimé.');
      queryClient.invalidateQueries({ queryKey: ['products'] });
      queryClient.invalidateQueries({ queryKey: ['lookups'] });
      setOpen(false);
    },
  });

  const openProductMenu = (event: ReactMouseEvent, product: Product) => {
    const items: ContextMenuEntry[] = [
      { kind: 'label', label: `${product.reference}` },
      { label: 'Ouvrir la fiche', icon: 'eye', onClick: () => openEdit(product) },
      { kind: 'separator' },
      {
        label: 'Supprimer le produit',
        icon: 'trash',
        danger: true,
        hidden: !canDelete,
        onClick: async () => {
          if (await confirm({ title: 'Supprimer ce produit ?', danger: true, confirmLabel: 'Supprimer' })) remove.mutate(product.id);
        },
      },
    ];
    openMenu(event, items);
  };

  const importCsv = useMutation({
    mutationFn: (csv: string) =>
      api.post<{ writtenCount: number; readCount: number; skippedCount: number; conflicts: any[]; errors: string[] }>('/products/import', { csv }),
    onSuccess: (result) => {
      const parts = [`${result.writtenCount} enregistrement(s) écrit(s) sur ${result.readCount} ligne(s)`];
      if (result.skippedCount) parts.push(`${result.skippedCount} inchangé(s)`);
      if (result.conflicts.length) parts.push(`${result.conflicts.length} conflit(s) de version`);
      if (result.errors.length) parts.push(`${result.errors.length} erreur(s)`);
      setImportReport(parts.join(' · '));
      pushToast('Import du catalogue terminé.');
      queryClient.invalidateQueries({ queryKey: ['products'] });
      queryClient.invalidateQueries({ queryKey: ['lookups'] });
    },
    onError: (err: any) => setImportReport(err?.message ?? 'Import impossible.'),
  });

  return (
    <div>
      <PageHeader
        title="Catalogue produits"
        subtitle="Références utilisées pour saisir les commandes — prix, unité et TVA uniquement, aucune quantité en stock."
        actions={
          <>
            <Button variant="secondary" icon="download" onClick={() => downloadCsv('/products/export', 'tadbir-produits.csv')}>
              Exporter CSV
            </Button>
            {canCreate && (
              <Button variant="secondary" icon="upload" onClick={() => fileRef.current?.click()}>
                Importer CSV
              </Button>
            )}
            {canCreate && (
              <Button icon="plus" onClick={openCreate}>
                Nouveau produit
              </Button>
            )}
            <input
              ref={fileRef}
              type="file"
              accept=".csv,text/csv,text/plain"
              className="hidden"
              onChange={async (event) => {
                const file = event.target.files?.[0];
                if (!file) return;
                const text = await file.text();
                importCsv.mutate(text);
                event.target.value = '';
              }}
            />
          </>
        }
      />

      {importReport && (
        <div className="mb-3 flex items-start gap-2 rounded-xl border border-line bg-white px-3 py-2.5 text-xs text-slate-600">
          <Icon name="info" size={14} className="mt-0.5 shrink-0 text-brand" />
          <div className="flex-1">{importReport}</div>
          <button type="button" onClick={() => setImportReport(null)} aria-label="Fermer">
            <Icon name="close" size={13} />
          </button>
        </div>
      )}

      <div className="mb-3 max-w-xs">
        <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Référence, désignation…" />
      </div>

      {isLoading ? (
        <Loading />
      ) : (products ?? []).length === 0 ? (
        <Card>
          <EmptyState
            icon="products"
            title="Catalogue vide"
            message="Ajoutez des produits ou importez un fichier CSV (colonnes reference;name;unit;price;vatRate;description)."
          />
        </Card>
      ) : (
        <Table>
          <THead>
            <TRow className="hover:bg-transparent">
              <TH>Référence</TH>
              <TH>Désignation</TH>
              <TH>Unité</TH>
              <TH className="text-right">Prix de vente</TH>
              <TH className="text-right">TVA</TH>
              <TH>Description</TH>
              <TH />
            </TRow>
          </THead>
          <tbody>
            {(products ?? []).map((product) => (
              <TRow
                key={product.id}
                onClick={() => openEdit(product)}
                onContextMenu={(event) => openProductMenu(event, product)}
                className="cursor-pointer"
              >
                <TD className="whitespace-nowrap font-mono text-[11px] text-slate-500">{product.reference}</TD>
                <TD className="font-medium text-ink">{product.name}</TD>
                <TD className="text-xs">{product.unit}</TD>
                <TD className="text-right text-xs font-medium">{money(product.price, currency)}</TD>
                <TD className="text-right text-xs">
                  <Badge tone="neutral">{product.vatRate} %</Badge>
                </TD>
                <TD className="max-w-[240px] truncate text-xs text-muted">{product.description ?? '—'}</TD>
                <TD>
                  <IconButton icon="chevronRight" label="Ouvrir" onClick={(event) => { event.stopPropagation(); openEdit(product); }} />
                </TD>
              </TRow>
            ))}
          </tbody>
        </Table>
      )}

      <ContextMenu menu={menu} onClose={closeMenu} />

      <Drawer
        open={open}
        onClose={() => setOpen(false)}
        title={editingId ? form.reference || 'Produit' : 'Nouveau produit'}
        subtitle="Le catalogue sert à faciliter la saisie des commandes et des devis."
        footer={
          <>
            {editingId && canDelete && (
              <Button
                variant="ghost"
                icon="trash"
                className="mr-auto text-red-600 hover:bg-red-50"
                onClick={async () => {
                  if (await confirm({ title: 'Supprimer ce produit ?', danger: true, confirmLabel: 'Supprimer' })) remove.mutate(editingId);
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
            <Field label="Référence" required>
              <Input value={form.reference} onChange={(event) => setForm({ ...form, reference: event.target.value })} />
            </Field>
            <Field label="Désignation" required>
              <Input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
            </Field>
            <Field label="Unité">
              <Input value={form.unit} onChange={(event) => setForm({ ...form, unit: event.target.value })} placeholder="bouteille, carton, heure…" />
            </Field>
            <Field label="Prix de vente">
              <Input value={form.price} onChange={(event) => setForm({ ...form, price: event.target.value })} inputMode="decimal" />
            </Field>
            <Field label="TVA applicable (%)">
              <Input value={form.vatRate} onChange={(event) => setForm({ ...form, vatRate: event.target.value })} inputMode="decimal" />
            </Field>
            <FormRow>
              <Field label="Description facultative">
                <Textarea value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} />
              </Field>
            </FormRow>
          </FormGrid>
          <p className="rounded-lg bg-slate-50 px-3 py-2 text-[11px] text-muted">
            Aucun champ de quantité disponible, d'inventaire ou de mouvement n'est présent : Tadbir ne gère pas de stock.
          </p>
        </div>
      </Drawer>
    </div>
  );
}
