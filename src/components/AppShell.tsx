import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import { SortableContext, arrayMove, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { api } from '../lib/api';
import { MODULES, type ModuleDef } from '../lib/modules';
import { useMe, usePerm, usePrefs } from '../lib/hooks';
import { cx, dateTimeFr, ROLE_LABELS } from '../lib/format';
import { Avatar, Badge, Button, Field, IconButton, Input, Modal, Spinner } from './ui';
import { Icon } from './Icons';
import { useUi } from '../store/ui';
import type { Notification, Prefs } from '../lib/types';

/* --------------------------------- sidebar -------------------------------- */

function SortableModule({ module, onNavigate }: { module: ModuleDef; onNavigate?: () => void }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: module.key });
  const style = transform
    ? {
        transform: `translate3d(${Math.round(transform.x)}px, ${Math.round(transform.y)}px, 0)`,
        transition,
      }
    : { transition };

  return (
    <div ref={setNodeRef} style={style} className={cx('group relative flex items-center', isDragging && 'z-10 opacity-90')}>
      <NavLink
        to={module.path}
        end={module.path === '/'}
        onClick={onNavigate}
        className={({ isActive }) =>
          cx(
            'flex min-w-0 flex-1 items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm transition',
            isActive ? 'bg-brand text-white shadow-sm' : 'text-white/70 hover:bg-white/10 hover:text-white',
          )
        }
      >
        <Icon name={module.icon} size={17} className="shrink-0" />
        <span className="truncate">{module.label}</span>
      </NavLink>
      <button
        type="button"
        {...attributes}
        {...listeners}
        aria-label={`Réorganiser ${module.label}`}
        className="absolute right-1 flex h-6 w-6 cursor-grab items-center justify-center rounded text-white/25 opacity-0 transition hover:bg-white/10 hover:text-white group-hover:opacity-100 active:cursor-grabbing"
      >
        <Icon name="grip" size={14} />
      </button>
    </div>
  );
}

function SidebarContent({ onNavigate }: { onNavigate?: () => void }) {
  const { data: me } = useMe();
  const { data: prefs } = usePrefs();
  const queryClient = useQueryClient();
  const [order, setOrder] = useState<string[]>(MODULES.map((module) => module.key));

  useEffect(() => {
    if (!prefs?.moduleOrder?.length) return;
    const known = prefs.moduleOrder.filter((key) => MODULES.some((module) => module.key === key));
    const missing = MODULES.map((module) => module.key).filter((key) => !known.includes(key));
    setOrder([...known, ...missing]);
  }, [prefs?.moduleOrder]);

  const reorder = useMutation({
    mutationFn: (moduleOrder: string[]) => api.put<Prefs>('/prefs', { moduleOrder }),
    onSuccess: (data) => queryClient.setQueryData(['prefs'], data),
  });

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));

  const visible = useMemo(() => {
    const permissions = me?.permissions ?? {};
    return order
      .map((key) => MODULES.find((module) => module.key === key))
      .filter((module): module is ModuleDef => Boolean(module))
      .filter((module) => Boolean(permissions[module.permissionModule]?.read));
  }, [order, me]);

  const onDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = order.indexOf(String(active.id));
    const newIndex = order.indexOf(String(over.id));
    if (oldIndex === -1 || newIndex === -1) return;
    const next = arrayMove(order, oldIndex, newIndex);
    setOrder(next);
    reorder.mutate(next);
  };

  const groups: { label: string; modules: ModuleDef[] }[] = [];
  for (const module of visible) {
    const group = groups.find((entry) => entry.label === module.group);
    if (group) group.modules.push(module);
    else groups.push({ label: module.group, modules: [module] });
  }

  return (
    <div className="flex h-full flex-col">
      <Link to="/" onClick={onNavigate} className="flex items-center gap-2.5 px-4 py-4">
        <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand text-base font-bold text-white">T</span>
        <span className="min-w-0">
          <span className="block text-sm font-semibold leading-tight text-white">Tadbir</span>
          <span className="block truncate text-[11px] text-white/40">{me?.settings.companyName ?? 'Gestion d\'entreprise'}</span>
        </span>
      </Link>

      <div className="px-3 pb-1.5 pt-1 text-[10px] font-medium uppercase tracking-widest text-white/25">
        Modules · glisser pour réorganiser
      </div>

      <nav className="tadbir-scroll flex-1 overflow-y-auto px-2">
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
          <SortableContext items={order} strategy={verticalListSortingStrategy}>
            {groups.map((group) => (
              <div key={group.label} className="mb-2">
                <p className="px-2.5 pb-1 pt-1.5 text-[10px] font-medium uppercase tracking-wider text-white/25">{group.label}</p>
                <div className="space-y-0.5">
                  {group.modules.map((module) => (
                    <SortableModule key={module.key} module={module} onNavigate={onNavigate} />
                  ))}
                </div>
              </div>
            ))}
          </SortableContext>
        </DndContext>
      </nav>

      <div className="border-t border-white/10 p-3">
        <Link
          to="/livraisons/chauffeur"
          onClick={onNavigate}
          className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-white/70 transition hover:bg-white/10 hover:text-white"
        >
          <Icon name="deliveries" size={17} />
          Espace chauffeur
        </Link>
        <div className="mt-1 flex items-center gap-2 rounded-lg px-2.5 py-2">
          <Avatar name={me?.user.name} size="sm" tone="brand" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-medium text-white">{me?.user.name}</p>
            <p className="truncate text-[10px] text-white/40">{me ? ROLE_LABELS[me.user.role] : ''}</p>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------- global search ----------------------------- */

type SearchGroup = { label: string; link: string; items: { id: string; title: string; subtitle: string; link: string }[] };

function GlobalSearch({ compact = false }: { compact?: boolean }) {
  const [term, setTerm] = useState('');
  const [open, setOpen] = useState(false);
  const [debounced, setDebounced] = useState('');
  const navigate = useNavigate();
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(term.trim()), 220);
    return () => clearTimeout(timer);
  }, [term]);

  useEffect(() => {
    const handler = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const { data, isFetching } = useQuery({
    queryKey: ['search', debounced],
    queryFn: () => api.get<{ groups: SearchGroup[] }>(`/search?q=${encodeURIComponent(debounced)}`),
    enabled: debounced.length >= 2,
    staleTime: 10_000,
  });

  const go = (link: string) => {
    setOpen(false);
    setTerm('');
    navigate(link);
  };

  const groups = data?.groups ?? [];

  return (
    <div ref={containerRef} className={cx('relative', compact ? 'w-full' : 'w-full max-w-md')}>
      <div className="relative">
        <Icon name="search" size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <input
          value={term}
          onChange={(event) => {
            setTerm(event.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') setOpen(false);
            if (event.key === 'Enter') {
              event.preventDefault();
              navigate(`/recherche?q=${encodeURIComponent(term)}`);
              setOpen(false);
            }
          }}
          placeholder="Rechercher un client, une commande, une tâche…"
          className="h-9 w-full rounded-lg border border-line bg-white pl-9 pr-16 text-sm placeholder:text-slate-400 focus:border-brand focus:outline-none"
        />
        <kbd className="pointer-events-none absolute right-2.5 top-1/2 hidden -translate-y-1/2 rounded border border-line px-1.5 py-0.5 text-[10px] text-slate-400 sm:block">
          Entrée
        </kbd>
      </div>

      {open && debounced.length >= 2 && (
        <div className="absolute left-0 right-0 top-11 z-40 max-h-[70vh] overflow-y-auto rounded-xl border border-line bg-white p-2 shadow-xl">
          {isFetching && (
            <div className="flex items-center gap-2 px-2 py-3 text-xs text-muted">
              <Spinner /> Recherche…
            </div>
          )}
          {!isFetching && groups.length === 0 && <p className="px-2 py-3 text-xs text-muted">Aucun résultat pour « {debounced} ».</p>}
          {groups.map((group) => (
            <div key={group.label} className="mb-1.5">
              <p className="px-2 py-1 text-[10px] font-medium uppercase tracking-wide text-slate-400">{group.label}</p>
              {group.items.map((item) => (
                <button
                  key={`${group.label}-${item.id}`}
                  type="button"
                  onClick={() => go(item.link)}
                  className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left transition hover:bg-slate-50"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-xs font-medium text-ink">{item.title}</span>
                    <span className="block truncate text-[11px] text-muted">{item.subtitle}</span>
                  </span>
                  <Icon name="chevronRight" size={13} className="shrink-0 text-slate-300" />
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ------------------------------ notifications ----------------------------- */

function NotificationsButton() {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const containerRef = useRef<HTMLDivElement | null>(null);

  const { data } = useQuery({
    queryKey: ['notifications'],
    queryFn: () => api.get<{ unread: number; items: Notification[] }>('/notifications'),
    refetchInterval: 60_000,
  });

  useEffect(() => {
    const handler = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const markAll = useMutation({
    mutationFn: () => api.post('/notifications/read-all'),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['notifications'] }),
  });

  const markOne = useMutation({
    mutationFn: (id: string) => api.post(`/notifications/${id}/read`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['notifications'] }),
  });

  const unread = data?.unread ?? 0;

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-label="Notifications"
        className="relative flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-ink"
      >
        <Icon name="bell" size={18} />
        {unread > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-brand px-1 text-[10px] font-semibold text-white">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>

      {open && (
        <div className="fixed inset-x-3 top-16 z-50 max-h-[75vh] overflow-hidden rounded-xl border border-line bg-white shadow-2xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-11 sm:w-96">
          <div className="flex items-center justify-between border-b border-line px-3.5 py-2.5">
            <p className="text-sm font-semibold text-ink">Notifications</p>
            <button
              type="button"
              onClick={() => markAll.mutate()}
              className="text-[11px] font-medium text-brand-600 hover:underline"
            >
              Tout marquer comme lu
            </button>
          </div>
          <div className="max-h-[60vh] overflow-y-auto">
            {(data?.items ?? []).length === 0 && <p className="px-3.5 py-6 text-center text-xs text-muted">Aucune notification.</p>}
            {(data?.items ?? []).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  markOne.mutate(item.id);
                  setOpen(false);
                  if (item.link) navigate(item.link);
                }}
                className={cx(
                  'flex w-full gap-2.5 border-b border-line/60 px-3.5 py-2.5 text-left transition hover:bg-slate-50',
                  !item.readAt && 'bg-brand-soft/40',
                )}
              >
                <span className={cx('mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full', item.readAt ? 'bg-slate-300' : 'bg-brand')} />
                <span className="min-w-0 flex-1">
                  <span className="block text-xs font-medium text-ink">{item.title}</span>
                  {item.body && <span className="mt-0.5 block text-[11px] leading-snug text-muted">{item.body}</span>}
                  <span className="mt-1 block text-[10px] text-slate-400">{dateTimeFr(item.createdAt)}</span>
                </span>
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              navigate('/notifications');
            }}
            className="flex w-full items-center justify-center gap-1 border-t border-line py-2 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
          >
            Toutes les notifications <Icon name="arrowRight" size={12} />
          </button>
        </div>
      )}
    </div>
  );
}

/* -------------------------------- profile --------------------------------- */

function ProfileMenu() {
  const { data: me } = useMe();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const handler = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const logout = useMutation({
    mutationFn: () => api.post('/auth/logout'),
    onSuccess: () => {
      queryClient.clear();
      window.location.href = '/';
    },
  });

  const changePassword = useMutation({
    mutationFn: () => api.post('/auth/password', { current, next }),
    onSuccess: () => {
      setPasswordOpen(false);
      setCurrent('');
      setNext('');
      setMessage(null);
    },
    onError: (error: any) => setMessage(error?.message ?? 'Échec du changement de mot de passe.'),
  });

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className="flex items-center gap-2 rounded-lg p-1 pr-2 transition hover:bg-slate-100"
      >
        <Avatar name={me?.user.name} size="sm" />
        <span className="hidden text-left sm:block">
          <span className="block text-xs font-medium leading-tight text-ink">{me?.user.name}</span>
          <span className="block text-[10px] leading-tight text-muted">{me ? ROLE_LABELS[me.user.role] : ''}</span>
        </span>
        <Icon name="chevronDown" size={14} className="hidden text-slate-400 sm:block" />
      </button>

      {open && (
        <div className="absolute right-0 top-11 z-50 w-60 overflow-hidden rounded-xl border border-line bg-white shadow-xl">
          <div className="border-b border-line px-3.5 py-3">
            <div className="flex items-center gap-2.5">
              <Avatar name={me?.user.name} />
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-ink">{me?.user.name}</p>
                <p className="truncate text-[11px] text-muted">{me?.user.email}</p>
              </div>
            </div>
            <div className="mt-2">
              <Badge tone="brand">{me ? ROLE_LABELS[me.user.role] : ''}</Badge>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              setPasswordOpen(true);
            }}
            className="flex w-full items-center gap-2 px-3.5 py-2 text-left text-xs text-slate-600 transition hover:bg-slate-50"
          >
            <Icon name="user" size={14} /> Changer mon mot de passe
          </button>
          <button
            type="button"
            onClick={() => logout.mutate()}
            className="flex w-full items-center gap-2 border-t border-line px-3.5 py-2 text-left text-xs text-red-600 transition hover:bg-red-50"
          >
            <Icon name="logout" size={14} /> Se déconnecter
          </button>
        </div>
      )}

      <Modal
        open={passwordOpen}
        onClose={() => setPasswordOpen(false)}
        title="Changer mon mot de passe"
        subtitle="8 caractères minimum"
        width="max-w-sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setPasswordOpen(false)}>
              Annuler
            </Button>
            <Button loading={changePassword.isPending} onClick={() => changePassword.mutate()}>
              Enregistrer
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="Mot de passe actuel">
            <Input type="password" value={current} onChange={(event) => setCurrent(event.target.value)} />
          </Field>
          <Field label="Nouveau mot de passe">
            <Input type="password" value={next} onChange={(event) => setNext(event.target.value)} />
          </Field>
          {message && <p className="text-xs text-red-600">{message}</p>}
        </div>
      </Modal>
    </div>
  );
}

/* --------------------------------- shell ---------------------------------- */

export default function AppShell() {
  const { sidebarOpen, setSidebarOpen } = useUi();
  const location = useLocation();
  const canDeliveries = usePerm('deliveries');

  useEffect(() => {
    setSidebarOpen(false);
  }, [location.pathname, setSidebarOpen]);

  return (
    <div className="min-h-screen bg-canvas">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 bg-ink lg:block">
        <SidebarContent />
      </aside>

      {sidebarOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-ink/50" onClick={() => setSidebarOpen(false)} />
          <aside className="absolute inset-y-0 left-0 flex w-64 flex-col bg-ink shadow-2xl">
            <SidebarContent onNavigate={() => setSidebarOpen(false)} />
          </aside>
        </div>
      )}

      <div className="lg:pl-60">
        <header className="sticky top-0 z-20 flex h-14 items-center gap-2 border-b border-line bg-white/90 px-3 backdrop-blur sm:px-5">
          <button
            type="button"
            onClick={() => setSidebarOpen(true)}
            aria-label="Ouvrir le menu"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 lg:hidden"
          >
            <Icon name="menu" size={18} />
          </button>

          <div className="hidden min-w-0 flex-1 sm:block">
            <GlobalSearch />
          </div>
          <Link to="/recherche" className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 sm:hidden" aria-label="Rechercher">
            <Icon name="search" size={18} />
          </Link>

          <div className="ml-auto flex items-center gap-1">
            {canDeliveries && (
              <Link
                to="/livraisons/chauffeur"
                className="mr-1 hidden items-center gap-1.5 rounded-lg border border-line px-2.5 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-50 md:flex"
              >
                <Icon name="truck" size={14} /> Espace chauffeur
              </Link>
            )}
            <NotificationsButton />
            <div className="mx-1 h-5 w-px bg-line" />
            <ProfileMenu />
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1440px] px-3 py-4 sm:px-5 sm:py-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
