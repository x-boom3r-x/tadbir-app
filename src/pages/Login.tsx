import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '../lib/api';
import { Button, ErrorBox, Field, Input } from '../components/ui';
import { Icon } from '../components/Icons';

const DEMO_ACCOUNTS = [
  { email: 'admin@tadbir.ma', role: 'Administrateur' },
  { email: 'gerant@tadbir.ma', role: 'Gérant' },
  { email: 'commercial@tadbir.ma', role: 'Commercial' },
  { email: 'livreur@tadbir.ma', role: 'Responsable livraisons' },
  { email: 'employe@tadbir.ma', role: 'Employé' },
];

export default function Login() {
  const queryClient = useQueryClient();
  const [email, setEmail] = useState('admin@tadbir.ma');
  const [password, setPassword] = useState('tadbir123');
  const [error, setError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: () => api.post('/auth/login', { email, password }),
    onSuccess: () => {
      queryClient.invalidateQueries();
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Connexion impossible.'),
  });

  return (
    <div className="grid min-h-screen bg-canvas lg:grid-cols-[1.05fr_1fr]">
      <div className="relative hidden flex-col justify-between overflow-hidden bg-ink p-10 text-white lg:flex">
        <div className="flex items-center gap-2.5">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand text-lg font-bold">T</span>
          <span className="text-lg font-semibold tracking-tight">Tadbir</span>
        </div>
        <div className="relative z-10 max-w-md">
          <h1 className="text-3xl font-semibold leading-tight tracking-tight">
            L'organisation quotidienne de votre entreprise, au même endroit.
          </h1>
          <p className="mt-4 text-sm leading-relaxed text-white/65">
            Tâches, personnel, clients, fournisseurs, devis, commandes, livraisons et tournées — reliés entre eux, avec un
            journal de chaque action.
          </p>
          <ul className="mt-8 space-y-3 text-sm text-white/75">
            {[
              ['tasks', 'Échéances colorées et vues liste, kanban, calendrier'],
              ['orders', 'Saisie de commandes type tableur, totaux calculés'],
              ['deliveries', 'Livraisons fractionnées et confirmation chauffeur'],
              ['routes', 'Tournées optimisées sur carte, ordre modifiable'],
            ].map(([icon, label]) => (
              <li key={label} className="flex items-center gap-2.5">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-white/10 text-brand">
                  <Icon name={icon as any} size={15} />
                </span>
                {label}
              </li>
            ))}
          </ul>
        </div>
        <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs text-white/40">
          <span>Aucune gestion de stock</span>
          <span>Aucune photo — initiales uniquement</span>
          <span>Données locales SQLite</span>
        </div>
        <div className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-brand/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-32 left-10 h-80 w-80 rounded-full bg-brand/10 blur-3xl" />
      </div>

      <div className="flex items-center justify-center px-5 py-10">
        <div className="w-full max-w-sm">
          <div className="mb-7 flex items-center gap-2.5 lg:hidden">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand text-lg font-bold text-white">T</span>
            <span className="text-lg font-semibold tracking-tight text-ink">Tadbir</span>
          </div>
          <h2 className="text-xl font-semibold tracking-tight text-ink">Connexion</h2>
          <p className="mt-1 text-sm text-muted">Accédez à votre espace de gestion.</p>

          <form
            className="mt-6 space-y-3"
            onSubmit={(event) => {
              event.preventDefault();
              setError(null);
              mutation.mutate();
            }}
          >
            <Field label="Adresse e-mail" required>
              <Input
                type="email"
                autoComplete="username"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="vous@entreprise.ma"
                required
              />
            </Field>
            <Field label="Mot de passe" required>
              <Input
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="••••••••"
                required
              />
            </Field>
            {error && <ErrorBox message={error} />}
            <Button type="submit" className="w-full" loading={mutation.isPending} icon="arrowRight">
              Se connecter
            </Button>
          </form>

          <div className="mt-7 rounded-xl border border-line bg-white p-3.5">
            <p className="mb-2 flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-muted">
              <Icon name="info" size={13} /> Comptes de démonstration · mot de passe tadbir123
            </p>
            <div className="space-y-1">
              {DEMO_ACCOUNTS.map((account) => (
                <button
                  key={account.email}
                  type="button"
                  onClick={() => {
                    setEmail(account.email);
                    setPassword('tadbir123');
                  }}
                  className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition hover:bg-slate-50"
                >
                  <span className="truncate font-medium text-ink">{account.role}</span>
                  <span className="shrink-0 text-[10px] text-slate-400">{account.email}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
