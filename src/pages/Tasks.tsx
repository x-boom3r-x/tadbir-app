import { useEffect, useMemo, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DndContext, PointerSensor, closestCenter, useDroppable, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { SortableContext, arrayMove, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { api } from '../lib/api';
import { useLookups, usePerm } from '../lib/hooks';
import {
  cx,
  dateFr,
  dayMonth,
  prettyField,
  prettyValue,
  relativeDays,
  TASK_PRIORITY_LABELS,
  TASK_STATUS_LABELS,
} from '../lib/format';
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
  FormRow,
  IconButton,
  Input,
  Loading,
  PageHeader,
  Select,
  StatusBadge,
  Tabs,
  THead,
  Table,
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
import type { Task, TaskPriority, TaskStatus } from '../lib/types';

const STATUSES: TaskStatus[] = ['a_faire', 'en_cours', 'en_revue', 'terminee'];
const PRIORITIES: TaskPriority[] = ['basse', 'normale', 'haute', 'urgente'];

const dotTone: Record<string, string> = {
  done: 'bg-emerald-500',
  green: 'bg-emerald-500',
  yellow: 'bg-amber-400',
  orange: 'bg-orange-500',
  late: 'bg-red-500',
};

const priorityTone: Record<string, 'neutral' | 'blue' | 'orange' | 'red'> = {
  basse: 'neutral',
  normale: 'blue',
  haute: 'orange',
  urgente: 'red',
};

type FormState = {
  title: string;
  description: string;
  assigneeId: string;
  collaboratorIds: string[];
  dueDate: string;
  priority: TaskPriority;
  status: TaskStatus;
  category: string;
};

const emptyForm: FormState = {
  title: '',
  description: '',
  assigneeId: '',
  collaboratorIds: [],
  dueDate: '',
  priority: 'normale',
  status: 'a_faire',
  category: '',
};

function KanbanCard({ task, onOpen }: { task: Task; onOpen: () => void }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: task.id });
  const style = transform ? { transform: `translate3d(${Math.round(transform.x)}px, ${Math.round(transform.y)}px, 0)`, transition } : { transition };
  return (
    <article
      ref={setNodeRef}
      style={style}
      className={cx('rounded-lg border border-line bg-white p-2.5 shadow-sm transition hover:border-brand/40', isDragging && 'z-10 opacity-90 ring-2 ring-brand/30')}
    >
      <div className="flex items-start gap-1">
        <button type="button" {...attributes} {...listeners} className="cursor-grab pt-1 text-slate-300 hover:text-slate-500 active:cursor-grabbing" aria-label="Déplacer">
          <Icon name="grip" size={12} />
        </button>
        <button type="button" onClick={onOpen} className="min-w-0 flex-1 text-left">
          <p className="text-xs font-medium leading-snug text-ink">{task.title}</p>
          {task.category && <p className="mt-1 text-[10px] uppercase tracking-wide text-slate-400">{task.category}</p>}
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <Badge tone={priorityTone[task.priority]}>{TASK_PRIORITY_LABELS[task.priority]}</Badge>
            {task.dueDate && (
              <span className="inline-flex items-center gap-1 text-[10px] text-muted">
                <span className={cx('h-1.5 w-1.5 rounded-full', dotTone[task.deadlineState ?? 'green'])} />
                {dayMonth(task.dueDate)}
              </span>
            )}
          </div>
          <div className="mt-2 flex items-center justify-between">
            <Avatar name={task.assigneeName ?? '—'} size="xs" />
            {task.collaborators && task.collaborators.length > 0 && (
              <span className="text-[10px] text-slate-400">+{task.collaborators.length}</span>
            )}
          </div>
        </button>
      </div>
    </article>
  );
}

function KanbanColumn({
  status,
  tasks,
  onOpen,
}: {
  status: TaskStatus;
  tasks: Task[];
  onOpen: (id: string) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: `col:${status}` });
  return (
    <div className="flex min-w-[240px] flex-1 flex-col">
      <div className="mb-2 flex items-center justify-between px-1">
        <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
          <span className={cx('h-2 w-2 rounded-full', status === 'terminee' ? 'bg-emerald-500' : status === 'en_revue' ? 'bg-blue-500' : status === 'en_cours' ? 'bg-orange-400' : 'bg-slate-300')} />
          {TASK_STATUS_LABELS[status]}
        </h3>
        <span className="rounded bg-slate-100 px-1.5 text-[10px] font-medium text-slate-500">{tasks.length}</span>
      </div>
      <div
        ref={setNodeRef}
        className={cx(
          'flex min-h-[180px] flex-1 flex-col gap-2 rounded-xl border border-dashed p-2 transition',
          isOver ? 'border-brand bg-brand-soft/50' : 'border-line bg-slate-50/60',
        )}
      >
        <SortableContext items={tasks.map((task) => task.id)} strategy={verticalListSortingStrategy}>
          {tasks.map((task) => (
            <KanbanCard key={task.id} task={task} onOpen={() => onOpen(task.id)} />
          ))}
        </SortableContext>
        {tasks.length === 0 && <p className="px-2 py-6 text-center text-[11px] text-slate-400">Déposez une tâche ici</p>}
      </div>
    </div>
  );
}

function TaskListRow({
  task,
  onOpen,
  onMenu,
  canDrag,
}: {
  task: Task;
  onOpen: () => void;
  onMenu: (event: ReactMouseEvent) => void;
  canDrag: boolean;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: task.id, disabled: !canDrag });
  const style = transform
    ? { transform: `translate3d(${Math.round(transform.x)}px, ${Math.round(transform.y)}px, 0)`, transition }
    : { transition };
  return (
    <tr
      ref={setNodeRef}
      style={style}
      onClick={onOpen}
      onContextMenu={onMenu}
      className={cx('cursor-pointer border-t border-line/70 transition hover:bg-slate-50/70', isDragging && 'relative z-20 bg-white shadow-lg')}
    >
      <TD className="w-12">
        <span className="flex items-center gap-1">
          {canDrag && (
            <button
              type="button"
              {...attributes}
              {...listeners}
              onClick={(event) => event.stopPropagation()}
              className="cursor-grab text-slate-300 hover:text-slate-500 active:cursor-grabbing"
              aria-label="Glisser pour réordonner"
              title="Glisser pour réordonner"
            >
              <Icon name="grip" size={12} />
            </button>
          )}
          <span className={cx('block h-2 w-2 rounded-full', dotTone[task.deadlineState ?? 'green'])} title={`Échéance : ${task.deadlineState}`} />
        </span>
      </TD>
      <TD>
        <p className="font-medium text-ink">{task.title}</p>
        {task.category && <p className="text-[11px] uppercase tracking-wide text-slate-400">{task.category}</p>}
      </TD>
      <TD>
        <span className="flex items-center gap-1.5">
          <Avatar name={task.assigneeName ?? '—'} size="xs" />
          <span className="whitespace-nowrap text-xs">{task.assigneeName ?? '—'}</span>
        </span>
      </TD>
      <TD>
        <span className="whitespace-nowrap text-xs">{task.dueDate ? dateFr(task.dueDate) : '—'}</span>
        {task.dueDate && <span className="ml-1 text-[10px] text-muted">({relativeDays(task.dueDate)})</span>}
      </TD>
      <TD>
        <Badge tone={priorityTone[task.priority]}>{TASK_PRIORITY_LABELS[task.priority]}</Badge>
      </TD>
      <TD>
        <StatusBadge status={task.status} label={TASK_STATUS_LABELS[task.status]} />
      </TD>
      <TD className="w-8">
        <IconButton
          icon="chevronRight"
          label="Ouvrir"
          onClick={(event) => {
            event.stopPropagation();
            onOpen();
          }}
        />
      </TD>
    </tr>
  );
}

export default function Tasks() {
  const queryClient = useQueryClient();
  const pushToast = useUi((state) => state.pushToast);
  const confirm = useConfirm();
  const canCreate = usePerm('tasks', 'create');
  const canUpdate = usePerm('tasks', 'update');
  const canDelete = usePerm('tasks', 'delete');
  const { data: lookups } = useLookups();
  const { menu, open: openMenu, close: closeMenu } = useContextMenu();

  const [params, setParams] = useSearchParams();
  const [view, setView] = useState(params.get('view') === 'mine' ? 'mine' : 'list');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [assigneeFilter, setAssigneeFilter] = useState('');
  const [month, setMonth] = useState(() => new Date());

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [comment, setComment] = useState('');
  const [error, setError] = useState<string | null>(null);

  const queryParams = new URLSearchParams();
  queryParams.set('view', view === 'mine' ? 'mine' : 'all');
  if (search) queryParams.set('search', search);
  if (statusFilter) queryParams.set('status', statusFilter);
  if (categoryFilter) queryParams.set('category', categoryFilter);
  if (assigneeFilter) queryParams.set('assigneeId', assigneeFilter);

  const { data: tasks, isLoading } = useQuery({
    queryKey: ['tasks', queryParams.toString()],
    queryFn: () => api.get<Task[]>(`/tasks?${queryParams.toString()}`),
  });

  const { data: meta } = useQuery({
    queryKey: ['tasks-meta'],
    queryFn: () => api.get<{ categories: string[]; thresholds: { yellow: number; orange: number } }>('/tasks/meta'),
  });

  const { data: detail } = useQuery({
    queryKey: ['task', editingId],
    queryFn: () => api.get<Task>(`/tasks/${editingId}`),
    enabled: Boolean(editingId),
  });

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['tasks'] });
    queryClient.invalidateQueries({ queryKey: ['task'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    queryClient.invalidateQueries({ queryKey: ['notifications'] });
  };

  useEffect(() => {
    const taskId = params.get('task');
    if (taskId) {
      setEditingId(taskId);
      setDrawerOpen(true);
      const next = new URLSearchParams(params);
      next.delete('task');
      setParams(next, { replace: true });
    }
  }, [params, setParams]);

  useEffect(() => {
    if (!detail || !drawerOpen) return;
    setForm({
      title: detail.title,
      description: detail.description ?? '',
      assigneeId: detail.assigneeId ?? '',
      collaboratorIds: detail.collaborators?.map((collaborator) => collaborator.id) ?? [],
      dueDate: detail.dueDate ? detail.dueDate.slice(0, 10) : '',
      priority: detail.priority,
      status: detail.status,
      category: detail.category ?? '',
    });
  }, [detail, drawerOpen]);

  const save = useMutation({
    mutationFn: async () => {
      const payload = {
        title: form.title,
        description: form.description || null,
        assigneeId: form.assigneeId || null,
        collaboratorIds: form.collaboratorIds,
        dueDate: form.dueDate || null,
        priority: form.priority,
        status: form.status,
        category: form.category || null,
      };
      if (editingId) return api.patch(`/tasks/${editingId}`, payload);
      return api.post('/tasks', payload);
    },
    onSuccess: () => {
      pushToast(editingId ? 'Tâche mise à jour.' : 'Tâche créée.');
      invalidate();
      closeDrawer();
    },
    onError: (err: any) => setError(err?.message ?? 'Enregistrement impossible.'),
  });

  const changeStatus = useMutation({
    mutationFn: ({ id, status }: { id: string; status: TaskStatus }) => api.post(`/tasks/${id}/status`, { status }),
    onSuccess: () => invalidate(),
    onError: (err: any) => pushToast(err?.message ?? 'Déplacement impossible.', 'error'),
  });

  const remove = useMutation({
    mutationFn: (id: string) => api.del(`/tasks/${id}`),
    onSuccess: () => {
      pushToast('Tâche supprimée.');
      invalidate();
      closeDrawer();
    },
  });

  const reorder = useMutation({
    mutationFn: (ids: string[]) => api.patch('/tasks/reorder', { ids }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['tasks'] }),
    onError: (err: any) => pushToast(err?.message ?? 'Réordonnancement impossible.', 'error'),
  });

  const addComment = useMutation({
    mutationFn: () => api.post(`/tasks/${editingId}/comments`, { body: comment }),
    onSuccess: () => {
      setComment('');
      queryClient.invalidateQueries({ queryKey: ['task', editingId] });
    },
  });

  const closeDrawer = () => {
    setDrawerOpen(false);
    setEditingId(null);
    setForm(emptyForm);
    setError(null);
    setComment('');
  };

  const openCreate = () => {
    setEditingId(null);
    setForm(emptyForm);
    setError(null);
    setDrawerOpen(true);
  };

  const openEdit = (id: string) => {
    setEditingId(id);
    setError(null);
    setDrawerOpen(true);
  };

  const filtered = useMemo(() => {
    let rows = tasks ?? [];
    if (priorityFilter) rows = rows.filter((task) => task.priority === priorityFilter);
    return rows;
  }, [tasks, priorityFilter]);

  const openTaskMenu = (event: ReactMouseEvent, task: Task) => {
    const items: ContextMenuEntry[] = [
      { kind: 'label', label: task.title.slice(0, 44) },
      { label: 'Ouvrir la tâche', icon: 'eye', onClick: () => openEdit(task.id) },
      {
        label: 'Marquer terminée',
        icon: 'checkCircle',
        hidden: !canUpdate || task.status === 'terminee',
        onClick: () => changeStatus.mutate({ id: task.id, status: 'terminee' }),
      },
      {
        label: 'Remettre à faire',
        icon: 'clock',
        hidden: !canUpdate || task.status !== 'terminee',
        onClick: () => changeStatus.mutate({ id: task.id, status: 'a_faire' }),
      },
      { kind: 'separator' },
      {
        label: 'Supprimer la tâche',
        icon: 'trash',
        danger: true,
        hidden: !canDelete,
        onClick: async () => {
          if (await confirm({ title: 'Supprimer cette tâche ?', message: 'La tâche et son historique seront retirés des listes.', danger: true, confirmLabel: 'Supprimer' })) {
            remove.mutate(task.id);
          }
        },
      },
    ];
    openMenu(event, items);
  };

  /** Glisser-déposer dans la liste : enregistre le nouvel ordre côté serveur. */
  const onListDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const ids = filtered.map((task) => task.id);
    const from = ids.indexOf(String(active.id));
    const to = ids.indexOf(String(over.id));
    if (from < 0 || to < 0) return;
    const next = arrayMove(ids, from, to);
    queryClient.setQueryData(['tasks', queryParams.toString()], (current: Task[] | undefined) => {
      if (!current) return current;
      const byId = new Map(current.map((task) => [task.id, task]));
      return next.map((id) => byId.get(id)).filter((task): task is Task => Boolean(task));
    });
    reorder.mutate(next);
  };

  const onDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over) return;
    const task = filtered.find((item) => item.id === active.id);
    if (!task) return;
    const overId = String(over.id);
    let nextStatus: TaskStatus | null = null;
    if (overId.startsWith('col:')) nextStatus = overId.slice(4) as TaskStatus;
    else {
      const target = filtered.find((item) => item.id === overId);
      if (target) nextStatus = target.status;
    }
    if (nextStatus && nextStatus !== task.status) changeStatus.mutate({ id: task.id, status: nextStatus });
  };

  const days = useMemo(() => {
    const start = new Date(month.getFullYear(), month.getMonth(), 1);
    const end = new Date(month.getFullYear(), month.getMonth() + 1, 0);
    const offset = (start.getDay() + 6) % 7;
    const cells: { date: Date | null; iso: string }[] = [];
    for (let i = 0; i < offset; i++) cells.push({ date: null, iso: '' });
    for (let day = 1; day <= end.getDate(); day++) {
      const date = new Date(month.getFullYear(), month.getMonth(), day);
      cells.push({ date, iso: date.toISOString().slice(0, 10) });
    }
    return cells;
  }, [month]);

  const tasksByDay = useMemo(() => {
    const map = new Map<string, Task[]>();
    for (const task of filtered) {
      if (!task.dueDate) continue;
      const key = task.dueDate.slice(0, 10);
      const list = map.get(key) ?? [];
      list.push(task);
      map.set(key, list);
    }
    return map;
  }, [filtered]);

  const groupedByAssignee = useMemo(() => {
    const groups = new Map<string, { name: string; tasks: Task[] }>();
    for (const task of filtered) {
      const key = task.assigneeId ?? 'none';
      const group = groups.get(key) ?? { name: task.assigneeName ?? 'Non assignée', tasks: [] };
      group.tasks.push(task);
      groups.set(key, group);
    }
    return [...groups.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [filtered]);

  const taskRow = (task: Task) => (
    <TRow key={task.id} onClick={() => openEdit(task.id)} onContextMenu={(event) => openTaskMenu(event, task)} className="cursor-pointer">
      <TD className="w-8">
        <span className={cx('block h-2 w-2 rounded-full', dotTone[task.deadlineState ?? 'green'])} title={`Échéance : ${task.deadlineState}`} />
      </TD>
      <TD>
        <p className="font-medium text-ink">{task.title}</p>
        {task.category && <p className="text-[11px] uppercase tracking-wide text-slate-400">{task.category}</p>}
      </TD>
      <TD>
        <span className="flex items-center gap-1.5">
          <Avatar name={task.assigneeName ?? '—'} size="xs" />
          <span className="whitespace-nowrap text-xs">{task.assigneeName ?? '—'}</span>
        </span>
      </TD>
      <TD>
        <span className="whitespace-nowrap text-xs">{task.dueDate ? dateFr(task.dueDate) : '—'}</span>
        {task.dueDate && <span className="ml-1 text-[10px] text-muted">({relativeDays(task.dueDate)})</span>}
      </TD>
      <TD>
        <Badge tone={priorityTone[task.priority]}>{TASK_PRIORITY_LABELS[task.priority]}</Badge>
      </TD>
      <TD>
        <StatusBadge status={task.status} label={TASK_STATUS_LABELS[task.status]} />
      </TD>
      <TD className="w-8">
        <IconButton icon="chevronRight" label="Ouvrir" onClick={(event) => { event.stopPropagation(); openEdit(task.id); }} />
      </TD>
    </TRow>
  );

  return (
    <div>
      <PageHeader
        title="Tâches"
        subtitle={`${filtered.length} tâche(s) · seuils d'échéance : orange à ${meta?.thresholds.orange ?? 3} j, jaune à ${meta?.thresholds.yellow ?? 7} j (modifiables dans Paramètres)`}
        actions={
          canCreate && (
            <Button icon="plus" onClick={openCreate}>
              Nouvelle tâche
            </Button>
          )
        }
      />

      <div className="mb-3 flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
        <Tabs
          value={view}
          onChange={setView}
          items={[
            { value: 'list', label: 'Liste', icon: 'list' },
            { value: 'kanban', label: 'Kanban', icon: 'kanban' },
            { value: 'calendar', label: 'Calendrier', icon: 'calendar' },
            { value: 'mine', label: 'Mes tâches', icon: 'user' },
            { value: 'team', label: "Tâches de l'équipe", icon: 'people' },
          ]}
        />
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[180px] flex-1 lg:w-56 lg:flex-none">
            <Icon name="search" size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Rechercher…" className="pl-8" />
          </div>
          <Select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} className="w-auto">
            <option value="">Tous statuts</option>
            {STATUSES.map((status) => (
              <option key={status} value={status}>
                {TASK_STATUS_LABELS[status]}
              </option>
            ))}
          </Select>
          <Select value={priorityFilter} onChange={(event) => setPriorityFilter(event.target.value)} className="w-auto">
            <option value="">Priorités</option>
            {PRIORITIES.map((priority) => (
              <option key={priority} value={priority}>
                {TASK_PRIORITY_LABELS[priority]}
              </option>
            ))}
          </Select>
          <Select value={categoryFilter} onChange={(event) => setCategoryFilter(event.target.value)} className="w-auto">
            <option value="">Catégories</option>
            {(meta?.categories ?? []).map((category) => (
              <option key={category} value={category}>
                {category}
              </option>
            ))}
          </Select>
          <Select value={assigneeFilter} onChange={(event) => setAssigneeFilter(event.target.value)} className="w-auto">
            <option value="">Responsables</option>
            {(lookups?.employees ?? []).map((employee) => (
              <option key={employee.id} value={employee.id}>
                {employee.name}
              </option>
            ))}
          </Select>
        </div>
      </div>

      {isLoading ? (
        <Loading />
      ) : filtered.length === 0 ? (
        <Card>
          <EmptyState
            icon="tasks"
            title="Aucune tâche"
            message="Créez votre première tâche ou ajustez les filtres."
            action={canCreate ? <Button icon="plus" onClick={openCreate}>Nouvelle tâche</Button> : undefined}
          />
        </Card>
      ) : view === 'kanban' ? (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
          <div className="flex gap-3 overflow-x-auto pb-2">
            {STATUSES.map((status) => (
              <KanbanColumn key={status} status={status} tasks={filtered.filter((task) => task.status === status)} onOpen={openEdit} />
            ))}
          </div>
        </DndContext>
      ) : view === 'calendar' ? (
        <Card
          title={month.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })}
          action={
            <div className="flex items-center gap-1">
              <IconButton icon="chevronLeft" label="Mois précédent" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))} />
              <button type="button" onClick={() => setMonth(new Date())} className="rounded px-2 py-1 text-xs text-slate-600 hover:bg-slate-100">
                Aujourd'hui
              </button>
              <IconButton icon="chevronRight" label="Mois suivant" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))} />
            </div>
          }
          bodyClassName="p-2 sm:p-3"
        >
          <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-medium uppercase tracking-wide text-slate-400">
            {['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'].map((day) => (
              <div key={day} className="py-1">
                {day}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1">
            {days.map((cell, index) => {
              if (!cell.date) return <div key={`empty-${index}`} className="min-h-[86px] rounded-lg bg-slate-50/40" />;
              const dayTasks = tasksByDay.get(cell.iso) ?? [];
              const isToday = cell.iso === new Date().toISOString().slice(0, 10);
              return (
                <div
                  key={cell.iso}
                  className={cx('min-h-[86px] rounded-lg border p-1 text-left', isToday ? 'border-brand/50 bg-brand-soft/40' : 'border-line bg-white')}
                >
                  <div className="mb-0.5 flex items-center justify-between px-0.5">
                    <span className={cx('text-[11px]', isToday ? 'font-semibold text-brand-600' : 'text-slate-500')}>{cell.date.getDate()}</span>
                    {dayTasks.length > 0 && <span className="text-[9px] text-slate-400">{dayTasks.length}</span>}
                  </div>
                  <div className="space-y-0.5">
                    {dayTasks.slice(0, 3).map((task) => (
                      <button
                        key={task.id}
                        type="button"
                        onClick={() => openEdit(task.id)}
                        className="flex w-full items-center gap-1 rounded px-1 py-0.5 text-left transition hover:bg-slate-100"
                      >
                        <span className={cx('h-1.5 w-1.5 shrink-0 rounded-full', dotTone[task.deadlineState ?? 'green'])} />
                        <span className="truncate text-[10px] text-ink">{task.title}</span>
                      </button>
                    ))}
                    {dayTasks.length > 3 && <p className="px-1 text-[9px] text-muted">+{dayTasks.length - 3} autre(s)</p>}
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      ) : view === 'team' ? (
        <div className="space-y-4">
          {groupedByAssignee.map((group) => (
            <Card key={group.name} title={group.name} subtitle={`${group.tasks.length} tâche(s)`} bodyClassName="p-0">
              <Table className="rounded-none border-0">
                <THead>
                  <TRow className="hover:bg-transparent">
                    <TH className="w-8" />
                    <TH>Tâche</TH>
                    <TH>Responsable</TH>
                    <TH>Échéance</TH>
                    <TH>Priorité</TH>
                    <TH>Statut</TH>
                    <TH />
                  </TRow>
                </THead>
                <tbody>{group.tasks.map(taskRow)}</tbody>
              </Table>
            </Card>
          ))}
        </div>
      ) : (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onListDragEnd}>
          <Table>
            <THead>
              <TRow className="hover:bg-transparent">
                <TH className="w-12" />
                <TH>Tâche</TH>
                <TH>Responsable</TH>
                <TH>Échéance</TH>
                <TH>Priorité</TH>
                <TH>Statut</TH>
                <TH />
              </TRow>
            </THead>
            <tbody>
              <SortableContext items={filtered.map((task) => task.id)} strategy={verticalListSortingStrategy}>
                {filtered.map((task) => (
                  <TaskListRow
                    key={task.id}
                    task={task}
                    canDrag={canUpdate}
                    onOpen={() => openEdit(task.id)}
                    onMenu={(event) => openTaskMenu(event, task)}
                  />
                ))}
              </SortableContext>
            </tbody>
          </Table>
        </DndContext>
      )}

      <ContextMenu menu={menu} onClose={closeMenu} />

      <Drawer
        open={drawerOpen}
        onClose={closeDrawer}
        title={editingId ? detail?.title ?? 'Tâche' : 'Nouvelle tâche'}
        subtitle={editingId ? `Créée le ${dateFr(detail?.createdAt)}` : 'Titre, responsable, échéance et catégorie'}
        footer={
          <>
            {editingId && canDelete && (
              <Button
                variant="ghost"
                icon="trash"
                className="mr-auto text-red-600 hover:bg-red-50"
                onClick={async () => {
                  if (await confirm({ title: 'Supprimer cette tâche ?', message: 'La tâche et son historique seront retirés des listes.', danger: true, confirmLabel: 'Supprimer' })) {
                    remove.mutate(editingId);
                  }
                }}
              >
                Supprimer
              </Button>
            )}
            <Button variant="secondary" onClick={closeDrawer}>
              Fermer
            </Button>
            {canUpdate && (
              <Button icon="save" loading={save.isPending} onClick={() => save.mutate()}>
                Enregistrer
              </Button>
            )}
          </>
        }
      >
        <div className="space-y-4">
          {error && <ErrorBox message={error} />}
          <Field label="Titre" required>
            <Input value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} placeholder="Relancer le devis…" />
          </Field>
          <Field label="Description">
            <Textarea value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} />
          </Field>
          <FormGrid>
            <Field label="Responsable">
              <Select value={form.assigneeId} onChange={(event) => setForm({ ...form, assigneeId: event.target.value })}>
                <option value="">Non assignée</option>
                {(lookups?.employees ?? []).map((employee) => (
                  <option key={employee.id} value={employee.id}>
                    {employee.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Date limite">
              <Input type="date" value={form.dueDate} onChange={(event) => setForm({ ...form, dueDate: event.target.value })} />
            </Field>
            <Field label="Priorité">
              <Select value={form.priority} onChange={(event) => setForm({ ...form, priority: event.target.value as TaskPriority })}>
                {PRIORITIES.map((priority) => (
                  <option key={priority} value={priority}>
                    {TASK_PRIORITY_LABELS[priority]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Statut">
              <Select value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value as TaskStatus })}>
                {STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {TASK_STATUS_LABELS[status]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Catégorie" hint="Ex. Commercial, Livraisons, Administratif">
              <Input list="task-categories" value={form.category} onChange={(event) => setForm({ ...form, category: event.target.value })} />
              <datalist id="task-categories">
                {(meta?.categories ?? []).map((category) => (
                  <option key={category} value={category} />
                ))}
              </datalist>
            </Field>
          </FormGrid>

          <div>
            <p className="mb-1.5 text-xs font-medium text-slate-600">Collaborateurs</p>
            <div className="max-h-36 overflow-y-auto rounded-lg border border-line p-1.5">
              {(lookups?.employees ?? []).map((employee) => {
                const checked = form.collaboratorIds.includes(employee.id);
                return (
                  <label key={employee.id} className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-xs hover:bg-slate-50">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(event) =>
                        setForm({
                          ...form,
                          collaboratorIds: event.target.checked
                            ? [...form.collaboratorIds, employee.id]
                            : form.collaboratorIds.filter((id) => id !== employee.id),
                        })
                      }
                      className="h-3.5 w-3.5 accent-[#FF7A00]"
                    />
                    <Avatar name={employee.name} size="xs" />
                    {employee.name}
                  </label>
                );
              })}
            </div>
          </div>

          {editingId && detail && (
            <>
              <div className="rounded-lg border border-line">
                <div className="border-b border-line px-3 py-2 text-xs font-semibold text-ink">Commentaires ({detail.comments?.length ?? 0})</div>
                <div className="max-h-52 space-y-2 overflow-y-auto p-2.5">
                  {(detail.comments ?? []).length === 0 && <p className="text-[11px] text-muted">Aucun commentaire.</p>}
                  {(detail.comments ?? []).map((entry) => (
                    <div key={entry.id} className="flex gap-2">
                      <Avatar name={entry.authorName} size="xs" />
                      <div className="min-w-0 flex-1 rounded-lg bg-slate-50 px-2 py-1.5">
                        <p className="text-[10px] font-medium text-slate-500">
                          {entry.authorName} · {dateFr(entry.createdAt)}
                        </p>
                        <p className="text-xs text-ink">{entry.body}</p>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="flex gap-2 border-t border-line p-2">
                  <Input value={comment} onChange={(event) => setComment(event.target.value)} placeholder="Ajouter un commentaire…" onKeyDown={(event) => {
                    if (event.key === 'Enter' && comment.trim()) addComment.mutate();
                  }} />
                  <Button size="sm" icon="plus" disabled={!comment.trim()} loading={addComment.isPending} onClick={() => addComment.mutate()}>
                    Ajouter
                  </Button>
                </div>
              </div>

              <div>
                <p className="mb-1.5 text-xs font-semibold text-ink">Historique des modifications</p>
                <div className="space-y-1.5">
                  {(detail.history ?? []).length === 0 && <p className="text-[11px] text-muted">Aucune modification enregistrée.</p>}
                  {(detail.history ?? []).map((entry) => (
                    <div key={entry.id} className="flex items-start gap-2 rounded-lg border border-line px-2 py-1.5 text-[11px]">
                      <Icon name="clock" size={12} className="mt-0.5 shrink-0 text-slate-400" />
                      <span className="min-w-0 flex-1">
                        <span className="font-medium text-ink">{prettyField(entry.field)}</span>
                        <span className="text-muted">
                          {' '}: {prettyValue(entry.field, entry.oldValue)} → {prettyValue(entry.field, entry.newValue)}
                        </span>
                        <span className="block text-[10px] text-slate-400">
                          {entry.actorName} · {dateFr(entry.createdAt)}
                        </span>
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>
      </Drawer>
    </div>
  );
}
