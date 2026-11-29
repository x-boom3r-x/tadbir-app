import { useState, type MouseEvent as ReactMouseEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import { usePerm } from '../lib/hooks';
import { cx, dateFr, EMPLOYEE_STATUS_LABELS, ROLE_LABELS } from '../lib/format';
import {
  Avatar,
  Badge,
  Button,
  Card,
  ContextMenu,
  Drawer,
  EmptyState,
  ErrorBox,
  Field,
  FormGrid,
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
  TH,
  TRow,
  useConfirm,
  useContextMenu,
  type ContextMenuEntry,
} from '../components/ui';
import { useUi } from '../store/ui';
import type { Employee, Invitation, Role } from '../lib/types';

const ROLES: Role[] = ['admin', 'gerant', 'commercial', 'livreur', 'employe'];

type FormState = {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  jobTitle: string;
  role: Role;
  managerId: string;
  status: 'actif' | 'absent' | 'desactive';
  hireDate: string;
  address: string;
};

const emptyForm: FormState = {
  firstName: '',
  lastName: '',
  email: '',
  phone: '',
  jobTitle: '',
  role: 'employe',
  managerId: '',
  status: 'actif',
  hireDate: '',
  address: '',
};

export default function Employees() {
  const queryClient = useQueryClient();
  const pushToast = useUi((state) => state.pushToast);
  const confirm = useConfirm();
  const canCreate = usePerm('employees', 'create');
  const canUpdate = usePerm('employees', 'update');
  const canDelete = usePerm('employees', 'delete');
  const canManageInvites = canCreate || canUpdate;
  const { menu, open: openMenu, close: closeMenu } = useContextMenu();
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteForm, setInviteForm] = useState({ email: '', role: 'employe' as Role, employeeId: '', expiresInDays: '7' });
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [createdInvite, setCreatedInvite] = useState<Invitation | null>(null);

  const [params] = useSearchParams();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(params.get('id'));
  const [form, setForm] = useState<FormState>(emptyForm);
  const [error, setError] = useState<string | null>(null);

  const employeeQuery = new URLSearchParams();
  if (search) employeeQuery.set('search', search);
  if (statusFilter) employeeQuery.set('status', statusFilter);
  if (roleFilter) employeeQuery.set('role', roleFilter);

  const { data: employees, isLoading } = useQuery({
    queryKey: ['employees', employeeQuery.toString()],
    queryFn: () => api.get<Employee[]>(`/employees?${employeeQuery.toString()}`),
  });

  const { data: detail } = useQuery({
    queryKey: ['employee', editingId],
    queryFn: () => api.get<Employee & { tasks: any[]; deliveries: any[]; subordinates: Employee[] }>(`/employees/${editingId}`),
    enabled: Boolean(editingId),
  });

  const openEdit = (employee: Employee) => {
    setEditingId(employee.id);
    setForm({
      firstName: employee.firstName,
      lastName: employee.lastName,
      email: employee.email ?? '',
      phone: employee.phone ?? '',
      jobTitle: employee.jobTitle ?? '',
      role: employee.role,
      managerId: employee.managerId ?? '',
      status: employee.status,
      hireDate: employee.hireDate ? employee.hireDate.slice(0, 10) : '',
      address: employee.address ?? '',
    });
    setOpen(true);
    setError(null);
  };

  const openCreate = () => {
    setEditingId(null);
    setForm(emptyForm);
    setError(null);
    setOpen(true);
  };

  const save = useMutation({
    mutationFn: () => {
      const payload = {
        ...form,
        email: form.email || null,
        phone: form.phone || null,
        jobTitle: form.jobTitle || null,
        managerId: form.managerId || null,
        hireDate: form.hireDate || null,
        address: form.address || null,
      };
      return editingId ? api.patch(`/employees/${editingId}`, payload) : api.post('/employees', payload);
    },
    onSuccess: async (data: any) => {
      pushToast(editingId ? 'Employé mis à jour.' : 'Employé créé.');
      await queryClient.invalidateQueries({ queryKey: ['employees'] });
      queryClient.invalidateQueries({ queryKey: ['lookups'] });
      queryClient.invalidateQueries({ queryKey: ['employee', editingId] });
      if (!editingId && data?.id) setEditingId(data.id);
      setOpen(false);
      setError(null);
    },
    onError: (err: any) => setError(err?.message ?? 'Enregistrement impossible.'),
  });

  const remove = useMutation({
    mutationFn: (id: string) => api.del(`/employees/${id}`),
    onSuccess: () => {
      pushToast('Employé désactivé et retiré des listes.');
      queryClient.invalidateQueries({ queryKey: ['employees'] });
      queryClient.invalidateQueries({ queryKey: ['lookups'] });
      setOpen(false);
    },
  });

  const { data: invitations } = useQuery({
    queryKey: ['invitations'],
    queryFn: () => api.get<Invitation[]>('/invitations'),
    enabled: canManageInvites,
  });

  const createInvite = useMutation({
    mutationFn: () =>
      api.post<Invitation>('/invitations', {
        email: inviteForm.email,
        role: inviteForm.role,
        employeeId: inviteForm.employeeId || null,
        expiresInDays: Number(inviteForm.expiresInDays) || 7,
      }),
    onSuccess: (data) => {
      setCreatedInvite(data);
      setInviteError(null);
      queryClient.invalidateQueries({ queryKey: ['invitations'] });
    },
    onError: (err: any) => setInviteError(err?.message ?? 'Création impossible.'),
  });

  const revokeInvite = useMutation({
    mutationFn: (id: string) => api.del(`/invitations/${id}`),
    onSuccess: () => {
      pushToast('Invitation révoquée.');
      queryClient.invalidateQueries({ queryKey: ['invitations'] });
    },
    onError: (err: any) => pushToast(err?.message ?? 'Révocation impossible.', 'error'),
  });

  const openInvite = (employee?: Employee) => {
    setCreatedInvite(null);
    setInviteError(null);
    setInviteForm({
      email: employee?.email ?? '',
      role: employee?.role ?? 'employe',
      employeeId: employee?.id ?? '',
      expiresInDays: '7',
    });
    setInviteOpen(true);
  };

  const inviteUrl = (invitation: Invitation) => `${window.location.origin}${invitation.link}`;

  const copyLink = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      pushToast('Lien d\'invitation copié.');
    } catch {
      pushToast('Copie automatique impossible : sélectionnez le lien manuellement.', 'error');
    }
  };

  const openEmployeeMenu = (event: ReactMouseEvent, employee: Employee) => {
    const items: ContextMenuEntry[] = [
      { kind: 'label', label: employee.name },
      { label: 'Ouvrir la fiche', icon: 'eye', onClick: () => openEdit(employee) },
      {
        label: 'Inviter à créer un compte',
        icon: 'mail',
        hidden: !canManageInvites || Boolean(employee.hasAccount) || !employee.email,
        onClick: () => openInvite(employee),
      },
      { kind: 'separator' },
      {
        label: 'Supprimer / désactiver',
        icon: 'trash',
        danger: true,
        hidden: !canDelete,
        onClick: async () => {
          if (await confirm({ title: 'Supprimer cet employé ?', message: 'Le compte sera désactivé et la fiche retirée des listes.', danger: true, confirmLabel: 'Supprimer' })) {
            remove.mutate(employee.id);
          }
        },
      },
    ];
    openMenu(event, items);
  };

  return (
    <div>
      <PageHeader
        title="Personnel"
        subtitle="Fiches employés, rôles Tadbir et charge de travail — les initiales remplacent toute photo."
        actions={
          <>
            {canManageInvites && (
              <Button variant="secondary" icon="mail" onClick={() => openInvite()}>
                Inviter par lien
              </Button>
            )}
            {canCreate && <Button icon="plus" onClick={openCreate}>Nouvel employé</Button>}
          </>
        }
      />

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1 sm:max-w-xs">
          <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Rechercher un employé…" />
        </div>
        <Select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} className="w-auto">
          <option value="">Tous statuts</option>
          {['actif', 'absent', 'desactive'].map((status) => (
            <option key={status} value={status}>
              {EMPLOYEE_STATUS_LABELS[status]}
            </option>
          ))}
        </Select>
        <Select value={roleFilter} onChange={(event) => setRoleFilter(event.target.value)} className="w-auto">
          <option value="">Tous rôles</option>
          {ROLES.map((role) => (
            <option key={role} value={role}>
              {ROLE_LABELS[role]}
            </option>
          ))}
        </Select>
      </div>

      {isLoading ? (
        <Loading />
      ) : (employees ?? []).length === 0 ? (
        <Card>
          <EmptyState icon="people" title="Aucun employé" message="Ajoutez un membre de l'équipe pour lui assigner des tâches et des livraisons." />
        </Card>
      ) : (
        <Table>
          <THead>
            <TRow className="hover:bg-transparent">
              <TH>Employé</TH>
              <TH>Fonction</TH>
              <TH>Rôle Tadbir</TH>
              <TH>Responsable</TH>
              <TH>Statut</TH>
              <TH className="text-center">Tâches</TH>
              <TH className="text-center">Livraisons</TH>
              <TH />
            </TRow>
          </THead>
          <tbody>
            {(employees ?? []).map((employee) => (
              <TRow
                key={employee.id}
                onClick={() => openEdit(employee)}
                onContextMenu={(event) => openEmployeeMenu(event, employee)}
                className="cursor-pointer"
              >
                <TD>
                  <span className="flex items-center gap-2">
                    <Avatar name={employee.name} />
                    <span>
                      <span className="block text-sm font-medium text-ink">{employee.name}</span>
                      <span className="block text-[11px] text-muted">{employee.email ?? employee.phone ?? '—'}</span>
                    </span>
                  </span>
                </TD>
                <TD className="text-xs">{employee.jobTitle ?? '—'}</TD>
                <TD>
                  <Badge tone="brand">{ROLE_LABELS[employee.role]}</Badge>
                </TD>
                <TD className="text-xs">{employee.managerName ?? '—'}</TD>
                <TD>
                  <StatusBadge status={employee.status} label={EMPLOYEE_STATUS_LABELS[employee.status]} />
                </TD>
                <TD className="text-center text-xs font-medium">{employee.openTasks ?? 0}</TD>
                <TD className="text-center text-xs font-medium">{employee.openDeliveries ?? 0}</TD>
                <TD>
                  <IconButton icon="chevronRight" label="Ouvrir" onClick={(event) => { event.stopPropagation(); openEdit(employee); }} />
                </TD>
              </TRow>
            ))}
          </tbody>
        </Table>
      )}

      {canManageInvites && (invitations ?? []).length > 0 && (
        <Card
          className="mt-4"
          title="Invitations par lien"
          subtitle="Chaque lien crée un compte avec le rôle choisi, puis se désactive après usage."
          bodyClassName="p-0"
        >
          <Table className="rounded-none border-0">
            <THead>
              <TRow className="hover:bg-transparent">
                <TH>E-mail</TH>
                <TH>Rôle</TH>
                <TH>État</TH>
                <TH>Expire le</TH>
                <TH className="text-right">Actions</TH>
              </TRow>
            </THead>
            <tbody>
              {(invitations ?? []).map((invitation) => (
                <TRow key={invitation.id}>
                  <TD className="text-xs">
                    <p className="font-medium text-ink">{invitation.email}</p>
                    {invitation.employeeName && <p className="text-[11px] text-muted">{invitation.employeeName}</p>}
                  </TD>
                  <TD>
                    <Badge tone="brand">{ROLE_LABELS[invitation.role]}</Badge>
                  </TD>
                  <TD>
                    <Badge
                      tone={
                        invitation.state === 'active'
                          ? 'green'
                          : invitation.state === 'utilisee'
                            ? 'blue'
                            : invitation.state === 'expiree'
                              ? 'yellow'
                              : 'neutral'
                      }
                    >
                      {invitation.state === 'active'
                        ? 'Active'
                        : invitation.state === 'utilisee'
                          ? 'Utilisée'
                          : invitation.state === 'expiree'
                            ? 'Expirée'
                            : 'Révoquée'}
                    </Badge>
                  </TD>
                  <TD className="whitespace-nowrap text-xs">{dateFr(invitation.expiresAt)}</TD>
                  <TD>
                    <div className="flex justify-end gap-1">
                      {invitation.state === 'active' && (
                        <Button size="sm" variant="secondary" icon="copy" onClick={() => copyLink(inviteUrl(invitation))}>
                          Copier le lien
                        </Button>
                      )}
                      {invitation.state === 'active' && (
                        <Button size="sm" variant="ghost" icon="trash" className="text-red-600 hover:bg-red-50" onClick={() => revokeInvite.mutate(invitation.id)}>
                          Révoquer
                        </Button>
                      )}
                    </div>
                  </TD>
                </TRow>
              ))}
            </tbody>
          </Table>
        </Card>
      )}

      <Modal
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
        title="Inviter un collaborateur"
        subtitle="Le lien est à usage unique : le collaborateur choisit lui-même son mot de passe."
        footer={
          <>
            <Button variant="secondary" onClick={() => setInviteOpen(false)}>
              Fermer
            </Button>
            {!createdInvite && (
              <Button icon="mail" loading={createInvite.isPending} onClick={() => createInvite.mutate()}>
                Générer le lien
              </Button>
            )}
          </>
        }
      >
        {createdInvite ? (
          <div className="space-y-3">
            <p className="text-xs text-slate-600">
              Invitation créée pour <strong>{createdInvite.email}</strong> avec le rôle{' '}
              <strong>{ROLE_LABELS[createdInvite.role]}</strong>. Transmettez ce lien : il expire le {dateFr(createdInvite.expiresAt)}.
            </p>
            <div className="flex gap-2">
              <Input readOnly value={inviteUrl(createdInvite)} onFocus={(event) => event.currentTarget.select()} />
              <Button variant="secondary" icon="copy" onClick={() => copyLink(inviteUrl(createdInvite))}>
                Copier
              </Button>
            </div>
            <p className="rounded-lg bg-slate-50 px-3 py-2 text-[11px] text-muted">
              Une invitation sur le même e-mail révoque automatiquement la précédente. Le rôle peut être modifié ensuite dans la fiche
              employé.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {inviteError && <ErrorBox message={inviteError} />}
            <Field label="E-mail du collaborateur" required>
              <Input
                type="email"
                value={inviteForm.email}
                onChange={(event) => setInviteForm({ ...inviteForm, email: event.target.value })}
                placeholder="prenom@entreprise.ma"
              />
            </Field>
            <FormGrid>
              <Field label="Rôle attribué">
                <Select value={inviteForm.role} onChange={(event) => setInviteForm({ ...inviteForm, role: event.target.value as Role })}>
                  {ROLES.map((role) => (
                    <option key={role} value={role}>
                      {ROLE_LABELS[role]}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Validité (jours)">
                <Input
                  value={inviteForm.expiresInDays}
                  onChange={(event) => setInviteForm({ ...inviteForm, expiresInDays: event.target.value })}
                  inputMode="numeric"
                />
              </Field>
            </FormGrid>
            <Field label="Fiche employé liée (facultatif)" hint="Un employé sans compte peut recevoir une invitation.">
              <Select value={inviteForm.employeeId} onChange={(event) => setInviteForm({ ...inviteForm, employeeId: event.target.value })}>
                <option value="">Créer une nouvelle fiche à l'acceptation</option>
                {(employees ?? [])
                  .filter((employee) => !employee.hasAccount)
                  .map((employee) => (
                    <option key={employee.id} value={employee.id}>
                      {employee.name} — {ROLE_LABELS[employee.role]}
                    </option>
                  ))}
              </Select>
            </Field>
          </div>
        )}
      </Modal>

      <ContextMenu menu={menu} onClose={closeMenu} />

      <Drawer
        open={open}
        onClose={() => setOpen(false)}
        title={editingId ? `${form.firstName} ${form.lastName}`.trim() || 'Employé' : 'Nouvel employé'}
        subtitle={editingId ? `Créé le ${dateFr(detail?.createdAt)}` : 'Informations et rôle dans Tadbir'}
        footer={
          <>
            {editingId && canDelete && (
              <Button
                variant="ghost"
                icon="trash"
                className="mr-auto text-red-600 hover:bg-red-50"
                onClick={async () => {
                  if (await confirm({ title: 'Supprimer cet employé ?', message: 'Le compte sera désactivé et la fiche retirée des listes.', danger: true, confirmLabel: 'Supprimer' })) {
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
            <Field label="Prénom" required>
              <Input value={form.firstName} onChange={(event) => setForm({ ...form, firstName: event.target.value })} />
            </Field>
            <Field label="Nom" required>
              <Input value={form.lastName} onChange={(event) => setForm({ ...form, lastName: event.target.value })} />
            </Field>
            <Field label="E-mail">
              <Input type="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} />
            </Field>
            <Field label="Téléphone">
              <Input value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} />
            </Field>
            <Field label="Fonction dans l'entreprise">
              <Input value={form.jobTitle} onChange={(event) => setForm({ ...form, jobTitle: event.target.value })} placeholder="Commerciale terrain" />
            </Field>
            <Field label="Rôle dans Tadbir">
              <Select value={form.role} onChange={(event) => setForm({ ...form, role: event.target.value as Role })}>
                {ROLES.map((role) => (
                  <option key={role} value={role}>
                    {ROLE_LABELS[role]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Responsable hiérarchique">
              <Select value={form.managerId} onChange={(event) => setForm({ ...form, managerId: event.target.value })}>
                <option value="">Aucun</option>
                {(employees ?? [])
                  .filter((employee) => employee.id !== editingId)
                  .map((employee) => (
                    <option key={employee.id} value={employee.id}>
                      {employee.name}
                    </option>
                  ))}
              </Select>
            </Field>
            <Field label="Statut">
              <Select value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value as FormState['status'] })}>
                {['actif', 'absent', 'desactive'].map((status) => (
                  <option key={status} value={status}>
                    {EMPLOYEE_STATUS_LABELS[status]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Date d'embauche">
              <Input type="date" value={form.hireDate} onChange={(event) => setForm({ ...form, hireDate: event.target.value })} />
            </Field>
            <Field label="Adresse">
              <Input value={form.address} onChange={(event) => setForm({ ...form, address: event.target.value })} />
            </Field>
          </FormGrid>

          {editingId && detail && (
            <div className="space-y-3">
              <div>
                <p className="mb-1.5 text-xs font-semibold text-ink">Tâches assignées ({detail.tasks?.length ?? 0})</p>
                <div className="space-y-1">
                  {(detail.tasks ?? []).slice(0, 8).map((task: any) => (
                    <div key={task.id} className="flex items-center justify-between rounded-lg border border-line px-2 py-1.5 text-[11px]">
                      <span className={cx('truncate', task.status === 'terminee' && 'text-slate-400 line-through')}>{task.title}</span>
                      <span className="shrink-0 text-slate-400">{task.dueDate ? dateFr(task.dueDate) : '—'}</span>
                    </div>
                  ))}
                  {(detail.tasks ?? []).length === 0 && <p className="text-[11px] text-muted">Aucune tâche assignée.</p>}
                </div>
              </div>
              <div>
                <p className="mb-1.5 text-xs font-semibold text-ink">Livraisons attribuées ({detail.deliveries?.length ?? 0})</p>
                <div className="space-y-1">
                  {(detail.deliveries ?? []).slice(0, 8).map((delivery: any) => (
                    <div key={delivery.id} className="flex items-center justify-between rounded-lg border border-line px-2 py-1.5 text-[11px]">
                      <span className="truncate">
                        {delivery.number} — {delivery.clientName ?? ''}
                      </span>
                      <StatusBadge status={delivery.status} />
                    </div>
                  ))}
                  {(detail.deliveries ?? []).length === 0 && <p className="text-[11px] text-muted">Aucune livraison attribuée.</p>}
                </div>
              </div>
              {(detail.subordinates ?? []).length > 0 && (
                <div>
                  <p className="mb-1.5 text-xs font-semibold text-ink">Collaborateurs directs</p>
                  <div className="flex flex-wrap gap-1.5">
                    {(detail.subordinates ?? []).map((subordinate) => (
                      <Badge key={subordinate.id} tone="neutral">
                        {subordinate.name}
                      </Badge>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </Drawer>
    </div>
  );
}
