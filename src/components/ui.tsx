import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import { create } from 'zustand';
import { Icon, type IconName } from './Icons';
import { cx, initials, statusTone, type Tone } from '../lib/format';
import { useUi } from '../store/ui';

/* -------------------------------- buttons -------------------------------- */

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'dark' | 'success';

const buttonVariants: Record<ButtonVariant, string> = {
  primary: 'bg-brand text-white hover:bg-brand-600 shadow-sm',
  secondary: 'bg-white text-ink border border-line hover:bg-slate-50',
  ghost: 'text-slate-600 hover:bg-slate-100',
  danger: 'bg-red-600 text-white hover:bg-red-700',
  dark: 'bg-ink text-white hover:bg-ink-700',
  success: 'bg-emerald-600 text-white hover:bg-emerald-700',
};

export function Button({
  variant = 'primary',
  size = 'md',
  icon,
  loading,
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: 'sm' | 'md';
  icon?: IconName;
  loading?: boolean;
}) {
  return (
    <button
      className={cx(
        'inline-flex items-center justify-center gap-1.5 rounded-lg font-medium transition disabled:cursor-not-allowed disabled:opacity-50',
        size === 'sm' ? 'h-8 px-2.5 text-xs' : 'h-9 px-3.5 text-sm',
        buttonVariants[variant],
        className,
      )}
      {...rest}
      disabled={rest.disabled || loading}
    >
      {loading ? <Spinner /> : icon ? <Icon name={icon} size={size === 'sm' ? 14 : 16} /> : null}
      {children}
    </button>
  );
}

export function IconButton({
  icon,
  label,
  className,
  tone,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { icon: IconName; label: string; tone?: 'danger' | 'default' }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      className={cx(
        'inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-ink',
        tone === 'danger' && 'hover:bg-red-50 hover:text-red-600',
        className,
      )}
      {...rest}
    >
      <Icon name={icon} size={16} />
    </button>
  );
}

export function Spinner({ className }: { className?: string }) {
  return (
    <svg className={cx('h-4 w-4 animate-spin', className)} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
      <path d="M21 12a9 9 0 00-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

/* --------------------------------- inputs -------------------------------- */

export function Field({
  label,
  hint,
  error,
  children,
  className,
  required,
}: {
  label?: string;
  hint?: string;
  error?: string;
  children: ReactNode;
  className?: string;
  required?: boolean;
}) {
  return (
    <label className={cx('block', className)}>
      {label && (
        <span className="mb-1.5 flex items-center gap-1 text-xs font-medium text-slate-600">
          {label}
          {required && <span className="text-brand">*</span>}
        </span>
      )}
      {children}
      {hint && !error && <span className="mt-1 block text-[11px] text-muted">{hint}</span>}
      {error && <span className="mt-1 block text-[11px] text-red-600">{error}</span>}
    </label>
  );
}

export function Input({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cx('tadbir-input', className)} {...rest} />;
}

export function Textarea({ className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cx('tadbir-input min-h-20 resize-y', className)} {...rest} />;
}

export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={cx('tadbir-input cursor-pointer appearance-none bg-[url("data:image/svg+xml;utf8,<svg xmlns=\'http://www.w3.org/2000/svg\' width=\'12\' height=\'12\' viewBox=\'0 0 24 24\' fill=\'none\' stroke=\'%236b7280\' stroke-width=\'2.5\'><path d=\'M6 9l6 6 6-6\'/></svg>")] bg-[right_0.6rem_center] bg-no-repeat pr-8', className)} {...rest}>
      {children}
    </select>
  );
}

export function Checkbox({
  label,
  checked,
  onChange,
  disabled,
}: {
  label: ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label className={cx('flex cursor-pointer items-center gap-2 text-sm', disabled && 'cursor-not-allowed opacity-60')}>
      <input
        type="checkbox"
        className="h-4 w-4 rounded border-line text-brand accent-[#FF7A00]"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      {label}
    </label>
  );
}

/* --------------------------------- display -------------------------------- */

const toneBadge: Record<Tone, string> = {
  green: 'bg-emerald-50 text-emerald-700 ring-emerald-100',
  yellow: 'bg-amber-50 text-amber-700 ring-amber-100',
  orange: 'bg-orange-50 text-orange-700 ring-orange-100',
  red: 'bg-red-50 text-red-700 ring-red-100',
  blue: 'bg-blue-50 text-blue-700 ring-blue-100',
  brand: 'bg-brand-soft text-brand-600 ring-orange-100',
  neutral: 'bg-slate-100 text-slate-600 ring-slate-200',
};

export function Badge({
  children,
  tone = 'neutral',
  className,
  dot,
}: {
  children: ReactNode;
  tone?: Tone;
  className?: string;
  dot?: boolean;
}) {
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 whitespace-nowrap',
        toneBadge[tone],
        className,
      )}
    >
      {dot && <span className="h-1.5 w-1.5 rounded-full bg-current" />}
      {children}
    </span>
  );
}

export function StatusBadge({ status, label }: { status: string; label?: string }) {
  return (
    <Badge tone={statusTone(status)} dot>
      {label ?? status}
    </Badge>
  );
}

export function Avatar({ name, size = 'md', tone }: { name: string | null | undefined; size?: 'xs' | 'sm' | 'md' | 'lg'; tone?: 'brand' | 'dark' }) {
  const sizes = {
    xs: 'h-6 w-6 text-[10px]',
    sm: 'h-8 w-8 text-[11px]',
    md: 'h-9 w-9 text-xs',
    lg: 'h-12 w-12 text-sm',
  };
  return (
    <span
      className={cx(
        'inline-flex shrink-0 items-center justify-center rounded-full font-semibold',
        sizes[size],
        tone === 'dark' ? 'bg-white/10 text-white' : tone === 'brand' ? 'bg-brand-soft text-brand-600' : 'bg-slate-100 text-slate-600',
      )}
      title={name ?? ''}
    >
      {initials(name)}
    </span>
  );
}

export function Card({
  title,
  subtitle,
  action,
  children,
  className,
  bodyClassName,
}: {
  title?: ReactNode;
  subtitle?: ReactNode;
  action?: ReactNode;
  children?: ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <section className={cx('rounded-xl border border-line bg-white shadow-[0_1px_2px_rgba(16,24,39,0.04)]', className)}>
      {(title || action) && (
        <header className="flex items-start justify-between gap-3 border-b border-line/70 px-4 py-3">
          <div className="min-w-0">
            {title && <h2 className="truncate text-sm font-semibold text-ink">{title}</h2>}
            {subtitle && <p className="mt-0.5 text-xs text-muted">{subtitle}</p>}
          </div>
          {action}
        </header>
      )}
      <div className={cx('p-4', bodyClassName)}>{children}</div>
    </section>
  );
}

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-ink sm:text-2xl">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function EmptyState({
  icon = 'info',
  title,
  message,
  action,
}: {
  icon?: IconName;
  title: string;
  message?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-6 py-12 text-center">
      <span className="flex h-11 w-11 items-center justify-center rounded-full bg-slate-100 text-slate-400">
        <Icon name={icon} size={20} />
      </span>
      <p className="text-sm font-medium text-ink">{title}</p>
      {message && <p className="max-w-sm text-xs text-muted">{message}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

/* --------------------------------- tables -------------------------------- */

export function Table({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cx('overflow-x-auto rounded-xl border border-line bg-white', className)}>
      <table className="w-full border-collapse text-sm">{children}</table>
    </div>
  );
}

export function THead({ children }: { children: ReactNode }) {
  return (
    <thead className="bg-slate-50/80 text-left text-[11px] font-medium uppercase tracking-wide text-muted">
      {children}
    </thead>
  );
}

export function TH({ children, className, ...rest }: React.ThHTMLAttributes<HTMLTableCellElement>) {
  return (
    <th className={cx('whitespace-nowrap px-3 py-2.5 font-medium', className)} {...rest}>
      {children}
    </th>
  );
}

export function TD({ children, className, ...rest }: React.TdHTMLAttributes<HTMLTableCellElement>) {
  return (
    <td className={cx('px-3 py-2.5 align-middle', className)} {...rest}>
      {children}
    </td>
  );
}

export function TRow({ children, className, ...rest }: React.HTMLAttributes<HTMLTableRowElement>) {
  return (
    <tr className={cx('border-t border-line/70 transition hover:bg-slate-50/70', className)} {...rest}>
      {children}
    </tr>
  );
}

/* -------------------------------- overlays -------------------------------- */

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  width = 'max-w-lg',
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  subtitle?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  width?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 p-0 backdrop-blur-[2px] sm:items-center sm:p-6">
      <div className={cx('flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl', width)}>
        <header className="flex items-start justify-between gap-3 border-b border-line px-5 py-3.5">
          <div>
            <h2 className="text-sm font-semibold text-ink">{title}</h2>
            {subtitle && <p className="mt-0.5 text-xs text-muted">{subtitle}</p>}
          </div>
          <IconButton icon="close" label="Fermer" onClick={onClose} />
        </header>
        <div className="tadbir-scroll flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && <footer className="flex flex-wrap justify-end gap-2 border-t border-line bg-slate-50/60 px-5 py-3">{footer}</footer>}
      </div>
    </div>
  );
}

export function Drawer({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  width = 'max-w-2xl',
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  subtitle?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  width?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-ink/40 backdrop-blur-[2px]">
      <aside className={cx('flex h-full w-full flex-col bg-white shadow-2xl', width)}>
        <header className="flex items-start justify-between gap-3 border-b border-line px-5 py-3.5">
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold text-ink">{title}</h2>
            {subtitle && <p className="mt-0.5 truncate text-xs text-muted">{subtitle}</p>}
          </div>
          <IconButton icon="close" label="Fermer" onClick={onClose} />
        </header>
        <div className="tadbir-scroll flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && <footer className="flex flex-wrap justify-end gap-2 border-t border-line bg-slate-50/60 px-5 py-3">{footer}</footer>}
      </aside>
    </div>
  );
}

/* -------------------------------- confirms -------------------------------- */

type ConfirmRequest = {
  title: string;
  message?: string;
  confirmLabel?: string;
  danger?: boolean;
  resolve: (value: boolean) => void;
};

const useConfirmStore = create<{ request: ConfirmRequest | null; setRequest: (value: ConfirmRequest | null) => void }>((set) => ({
  request: null,
  setRequest: (request) => set({ request }),
}));

export function useConfirm() {
  const setRequest = useConfirmStore((state) => state.setRequest);
  return (options: { title: string; message?: string; confirmLabel?: string; danger?: boolean }) =>
    new Promise<boolean>((resolve) => {
      setRequest({ ...options, resolve });
    });
}

export function ConfirmHost() {
  const { request, setRequest } = useConfirmStore();
  if (!request) return null;
  const close = (value: boolean) => {
    request.resolve(value);
    setRequest(null);
  };
  return (
    <Modal
      open
      onClose={() => close(false)}
      title={request.title}
      width="max-w-md"
      footer={
        <>
          <Button variant="secondary" onClick={() => close(false)}>
            Annuler
          </Button>
          <Button variant={request.danger ? 'danger' : 'primary'} onClick={() => close(true)}>
            {request.confirmLabel ?? 'Confirmer'}
          </Button>
        </>
      }
    >
      <p className="text-sm text-slate-600">{request.message ?? 'Cette action est irréversible.'}</p>
    </Modal>
  );
}

/* --------------------------------- toasts -------------------------------- */

export function ToastHost() {
  const { toasts, dismissToast } = useUi();
  return (
    <div className="pointer-events-none fixed bottom-4 left-1/2 z-[60] flex w-full max-w-md -translate-x-1/2 flex-col gap-2 px-4">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={cx(
            'pointer-events-auto flex items-start gap-2 rounded-xl px-3.5 py-2.5 text-sm shadow-lg ring-1',
            toast.tone === 'error'
              ? 'bg-red-600 text-white ring-red-700'
              : toast.tone === 'info'
                ? 'bg-ink text-white ring-ink-700'
                : 'bg-emerald-600 text-white ring-emerald-700',
          )}
        >
          <Icon name={toast.tone === 'error' ? 'warning' : toast.tone === 'info' ? 'info' : 'checkCircle'} size={16} className="mt-0.5 shrink-0" />
          <span className="flex-1 leading-snug">{toast.message}</span>
          <button onClick={() => dismissToast(toast.id)} aria-label="Fermer" className="opacity-70 hover:opacity-100">
            <Icon name="close" size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}

/* ---------------------------------- misc --------------------------------- */

export function Tabs({
  items,
  value,
  onChange,
  size = 'md',
}: {
  items: { value: string; label: string; icon?: IconName; count?: number }[];
  value: string;
  onChange: (value: string) => void;
  size?: 'sm' | 'md';
}) {
  return (
    <div className="inline-flex flex-wrap gap-1 rounded-lg border border-line bg-white p-1">
      {items.map((item) => (
        <button
          key={item.value}
          type="button"
          onClick={() => onChange(item.value)}
          className={cx(
            'inline-flex items-center gap-1.5 rounded-md font-medium transition',
            size === 'sm' ? 'h-7 px-2 text-xs' : 'h-8 px-3 text-sm',
            value === item.value ? 'bg-ink text-white' : 'text-slate-600 hover:bg-slate-100',
          )}
        >
          {item.icon && <Icon name={item.icon} size={14} />}
          {item.label}
          {item.count !== undefined && (
            <span className={cx('rounded px-1 text-[10px]', value === item.value ? 'bg-white/15' : 'bg-slate-100 text-slate-500')}>
              {item.count}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}

export function Metric({ label, value, hint, tone = 'neutral' }: { label: string; value: ReactNode; hint?: string; tone?: Tone }) {
  return (
    <div className="rounded-xl border border-line bg-white px-4 py-3">
      <p className="text-xs text-muted">{label}</p>
      <p className={cx('mt-1 text-xl font-semibold', tone === 'red' ? 'text-red-600' : tone === 'green' ? 'text-emerald-600' : tone === 'brand' ? 'text-brand-600' : 'text-ink')}>
        {value}
      </p>
      {hint && <p className="mt-0.5 text-[11px] text-muted">{hint}</p>}
    </div>
  );
}

export function Loading({ label = 'Chargement…' }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted">
      <Spinner /> {label}
    </div>
  );
}

export function ErrorBox({ message }: { message: string }) {
  return (
    <div className="flex items-start gap-2 rounded-lg border border-red-100 bg-red-50 px-3 py-2.5 text-sm text-red-700">
      <Icon name="warning" size={16} className="mt-0.5 shrink-0" />
      <span>{message}</span>
    </div>
  );
}

const FormContext = createContext<{ columns: string }>({ columns: 'sm:grid-cols-2' });

export function FormGrid({ children, columns = 'sm:grid-cols-2' }: { children: ReactNode; columns?: string }) {
  return (
    <FormContext.Provider value={{ columns }}>
      <div className={cx('grid grid-cols-1 gap-3', columns)}>{children}</div>
    </FormContext.Provider>
  );
}

export function FormRow({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx('sm:col-span-2', className)}>{children}</div>;
}

/* ------------------------------ menu contextuel --------------------------- */

export type ContextMenuEntry =
  | { kind?: 'item'; label: string; icon?: IconName; onClick: () => void; danger?: boolean; disabled?: boolean; hidden?: boolean }
  | { kind: 'separator' }
  | { kind: 'label'; label: string };

export type ContextMenuState = { x: number; y: number; items: ContextMenuEntry[] } | null;

export function useContextMenu() {
  const [menu, setMenu] = useState<ContextMenuState>(null);
  const open = useCallback((event: ReactMouseEvent, items: ContextMenuEntry[]) => {
    event.preventDefault();
    event.stopPropagation();
    setMenu({ x: event.clientX, y: event.clientY, items });
  }, []);
  const close = useCallback(() => setMenu(null), []);
  return { menu, open, close };
}

export function ContextMenu({ menu, onClose }: { menu: ContextMenuState; onClose: () => void }) {
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menu) return;
    const onPointer = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) onClose();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', onClose);
    window.addEventListener('scroll', onClose, true);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onClose);
      window.removeEventListener('scroll', onClose, true);
    };
  }, [menu, onClose]);

  if (!menu) return null;
  const top = Math.min(menu.y, Math.max(8, window.innerHeight - 40 - menu.items.length * 34));
  const left = Math.min(menu.x, Math.max(8, window.innerWidth - 232));
  return (
    <div
      ref={ref}
      role="menu"
      style={{ top, left }}
      className="fixed z-[70] w-56 overflow-hidden rounded-xl border border-line bg-white py-1 shadow-xl"
    >
      {menu.items.map((entry, index) => {
        if (entry.kind === 'separator') return <div key={`sep-${index}`} className="my-1 h-px bg-line" />;
        if (entry.kind === 'label') {
          return (
            <p key={`label-${index}`} className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
              {entry.label}
            </p>
          );
        }
        if (entry.hidden) return null;
        return (
          <button
            key={entry.label + index}
            type="button"
            role="menuitem"
            disabled={entry.disabled}
            onClick={() => {
              onClose();
              entry.onClick();
            }}
            className={cx(
              'flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs transition disabled:cursor-not-allowed disabled:opacity-40',
              entry.danger ? 'text-red-600 hover:bg-red-50' : 'text-slate-700 hover:bg-slate-100',
            )}
          >
            {entry.icon && <Icon name={entry.icon} size={14} className={entry.danger ? 'text-red-500' : 'text-slate-400'} />}
            {entry.label}
          </button>
        );
      })}
    </div>
  );
}

export function useClickOutside<T extends HTMLElement>(onOutside: () => void) {
  const ref = useRef<T | null>(null);
  useEffect(() => {
    const handler = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) onOutside();
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [onOutside]);
  return ref;
}

export { useContext };
