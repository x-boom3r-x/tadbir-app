import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import { usePerm } from '../lib/hooks';
import { dateFr } from '../lib/format';
import {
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
  PageHeader,
  Table,
  THead,
  TD,
  Textarea,
  TH,
  TRow,
  useConfirm,
} from '../components/ui';
import { useUi } from '../store/ui';
import type { Supplier } from '../lib/types';

type FormState = {
  code: string;
  name: string;
  address: string;
  city: string;
  area: string;
  phone: string;
  email: string;
  contactName: string;
  notes: string;
};

const emptyForm: FormState = {
  code: '',
  name: '',
  address: '',
  city: '',
  area: '',
  phone: '',
  email: '',
  contactName: '',
  notes: '',
};

export default function Suppliers() {
  const queryClient = useQueryClient();
  const pushToast = useUi((state) => state.pushToast);
  const confirm = useConfirm();
  const canCreate = usePerm('suppliers', 'create');
  const canUpdate = usePerm('suppliers', 'update');
  const canDelete = usePerm('suppliers', 'delete');

  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [error, setError] = useState<string | null>(null);
  const [createdAt, setCreatedAt] = useState<string | null>(null);

  const { data: suppliers, isLoading } = useQuery({
    queryKey: ['suppliers', search],
    queryFn: () => api.get<Supplier[]>(`/suppliers?search=${encodeURIComponent(search)}`),
  });

  const openCreate = () => {
    setEditingId(null);
    setForm({ ...emptyForm, code: `FRN-${String((suppliers?.length ?? 0) + 1).padStart(3, '0')}` });
    setCreatedAt(null);
    setError(null);
    setOpen(true);
  };

  const openEdit = (supplier: Supplier & { createdAt?: string }) => {
    setEditingId(supplier.id);
    setCreatedAt(supplier.createdAt ?? null);
    setForm({
      code: supplier.code,
      name: supplier.name,
      address: supplier.address ?? '',
      city: supplier.city ?? '',
      area: supplier.area ?? '',
      phone: supplier.phone ?? '',
      email: supplier.email ?? '',
      contactName: supplier.contactName ?? '',
      notes: supplier.notes ?? '',
    });
    setError(null);
    setOpen(true);
  };

  const save = useMutation({
    mutationFn: () => {
      const payload = {
        ...form,
        address: form.address || null,
        city: form.city || null,
        area: form.area || null,
        phone: form.phone || null,
        email: form.email || null,
        contactName: form.contactName || null,
        notes: form.notes || null,
      };
      return editingId ? api.patch(`/suppliers/${editingId}`, payload) : api.post('/suppliers', payload);
    },
    onSuccess: () => {
      pushToast(editingId ? 'Fournisseur mis à jour.' : 'Fournisseur créé.');
      queryClient.invalidateQueries({ queryKey: ['suppliers'] });
      setOpen(false);
    },
    onError: (err: any) => setError(err?.message ?? 'Enregistrement impossible.'),
  });

  const remove = useMutation({
    mutationFn: (id: string) => api.del(`/suppliers/${id}`),
    onSuccess: () => {
      pushToast('Fournisseur supprimé.');
      queryClient.invalidateQueries({ queryKey: ['suppliers'] });
      setOpen(false);
    },
  });

  return (
    <div>
      <PageHeader
        title="Fournisseurs"
        subtitle="Suivi des relations commerciales et des demandes de prix — sans gestion de stock ni d'approvisionnement."
        actions={canCreate && <Button icon="plus" onClick={openCreate}>Nouveau fournisseur</Button>}
      />

      <div className="mb-3 max-w-xs">
        <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Rechercher un fournisseur…" />
      </div>

      {isLoading ? (
        <Loading />
      ) : (suppliers ?? []).length === 0 ? (
        <Card>
          <EmptyState icon="suppliers" title="Aucun fournisseur" message="Ajoutez vos partenaires pour suivre les demandes de prix." />
        </Card>
      ) : (
        <Table>
          <THead>
            <TRow className="hover:bg-transparent">
              <TH>Code</TH>
              <TH>Fournisseur</TH>
              <TH>Ville / secteur</TH>
              <TH>Contact</TH>
              <TH>Coordonnées</TH>
              <TH />
            </TRow>
          </THead>
          <tbody>
            {(suppliers ?? []).map((supplier) => (
              <TRow key={supplier.id} onClick={() => openEdit(supplier)} className="cursor-pointer">
                <TD className="whitespace-nowrap font-mono text-[11px] text-slate-500">{supplier.code}</TD>
                <TD>
                  <p className="font-medium text-ink">{supplier.name}</p>
                  <p className="text-[11px] text-muted">{supplier.address ?? '—'}</p>
                </TD>
                <TD className="text-xs">
                  <p>{supplier.city ?? '—'}</p>
                  <p className="text-[11px] text-muted">{supplier.area ?? ''}</p>
                </TD>
                <TD className="text-xs">{supplier.contactName ?? '—'}</TD>
                <TD className="text-xs">
                  <p>{supplier.phone ?? '—'}</p>
                  <p className="text-[11px] text-muted">{supplier.email ?? ''}</p>
                </TD>
                <TD>
                  <IconButton icon="chevronRight" label="Ouvrir" onClick={(event) => { event.stopPropagation(); openEdit(supplier); }} />
                </TD>
              </TRow>
            ))}
          </tbody>
        </Table>
      )}

      <Drawer
        open={open}
        onClose={() => setOpen(false)}
        title={editingId ? form.name || 'Fournisseur' : 'Nouveau fournisseur'}
        subtitle={editingId ? `Code ${form.code}${createdAt ? ` · créé le ${dateFr(createdAt)}` : ''}` : 'Coordonnées et contact principal'}
        footer={
          <>
            {editingId && canDelete && (
              <Button
                variant="ghost"
                icon="trash"
                className="mr-auto text-red-600 hover:bg-red-50"
                onClick={async () => {
                  if (await confirm({ title: 'Supprimer ce fournisseur ?', danger: true, confirmLabel: 'Supprimer' })) remove.mutate(editingId);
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
            <Field label="Code fournisseur" required>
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
            <Field label="Secteur">
              <Input value={form.area} onChange={(event) => setForm({ ...form, area: event.target.value })} />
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
            <FormRow>
              <Field label="Informations complémentaires">
                <Textarea value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} />
              </Field>
            </FormRow>
          </FormGrid>
        </div>
      </Drawer>
    </div>
  );
}
