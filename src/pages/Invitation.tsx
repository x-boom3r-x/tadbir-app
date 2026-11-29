import { useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import { Button, ErrorBox, Field, Input, Loading } from '../components/ui';
import { Icon } from '../components/Icons';
import { dateFr } from '../lib/format';

type InvitationInfo = {
  valid: boolean;
  state: 'active' | 'utilisee' | 'expiree' | 'revoquee';
  email: string;
  role: string;
  roleLabel: string;
  employeeName: string | null;
  jobTitle: string | null;
  companyName: string;
  expiresAt: string;
};

const STATE_MESSAGES: Record<string, string> = {
  utilisee: 'Cette invitation a déjà été utilisée. Connectez-vous avec votre compte.',
  expiree: 'Cette invitation a expiré. Demandez un nouveau lien au responsable.',
  revoquee: "Cette invitation a été révoquée par l'entreprise.",
};

export default function Invitation() {
  const { token = '' } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const { data, isLoading, isError } = useQuery({
    queryKey: ['invitation', token],
    queryFn: () => api.get<InvitationInfo>(`/invitations/${token}`),
    retry: false,
    enabled: Boolean(token),
  });

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (name.trim().length < 2) {
      setError('Indiquez votre nom complet.');
      return;
    }
    if (password.length < 8) {
      setError('Le mot de passe doit contenir au moins 8 caractères.');
      return;
    }
    if (password !== repeat) {
      setError('Les deux mots de passe ne correspondent pas.');
      return;
    }
    setSubmitting(true);
    try {
      await api.post(`/invitations/${token}/accept`, { name: name.trim(), password });
      await queryClient.invalidateQueries({ queryKey: ['me'] });
      navigate('/', { replace: true });
    } catch (err: any) {
      setError(err?.message ?? 'Création du compte impossible.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas px-4 py-10">
      <div className="w-full max-w-md">
        <div className="mb-5 flex items-center gap-2.5">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand text-lg font-semibold text-white">T</span>
          <div>
            <p className="text-base font-semibold tracking-tight text-ink">Tadbir</p>
            <p className="text-[11px] text-muted">{data?.companyName ? data.companyName : "Gestion d'entreprise"}</p>
          </div>
        </div>

        <div className="rounded-2xl border border-line bg-white p-5 shadow-[0_1px_2px_rgba(16,24,39,0.06)]">
          {isLoading ? (
            <Loading label="Vérification de l'invitation…" />
          ) : isError || !data ? (
            <div className="space-y-3">
              <ErrorBox message="Invitation introuvable ou lien incomplet." />
              <Button variant="secondary" onClick={() => navigate('/')}>
                Aller à la connexion
              </Button>
            </div>
          ) : !data.valid ? (
            <div className="space-y-3">
              <ErrorBox message={STATE_MESSAGES[data.state] ?? "Cette invitation n'est plus valable."} />
              <Button variant="secondary" onClick={() => navigate('/')}>
                Aller à la connexion
              </Button>
            </div>
          ) : (
            <form onSubmit={submit} className="space-y-3.5">
              <div>
                <h1 className="text-lg font-semibold tracking-tight text-ink">Rejoindre l'équipe</h1>
                <p className="mt-1 text-xs text-muted">
                  {data.employeeName ? `Invitation pour ${data.employeeName}` : `Invitation pour ${data.email}`} · rôle{' '}
                  <strong className="text-slate-700">{data.roleLabel}</strong>
                </p>
              </div>

              <div className="rounded-lg bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
                <p className="flex items-center gap-1.5">
                  <Icon name="mail" size={12} className="text-slate-400" />
                  {data.email}
                </p>
                {data.jobTitle && <p className="mt-1 text-muted">{data.jobTitle}</p>}
                <p className="mt-1 text-muted">Lien valable jusqu'au {dateFr(data.expiresAt)}</p>
              </div>

              {error && <ErrorBox message={error} />}

              <Field label="Nom complet" required>
                <Input value={name} onChange={(event) => setName(event.target.value)} placeholder="Prénom et nom" autoComplete="name" />
              </Field>
              <Field label="Mot de passe" required hint="8 caractères minimum">
                <Input
                  type="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  autoComplete="new-password"
                />
              </Field>
              <Field label="Confirmer le mot de passe" required>
                <Input
                  type="password"
                  value={repeat}
                  onChange={(event) => setRepeat(event.target.value)}
                  autoComplete="new-password"
                />
              </Field>

              <Button type="submit" className="w-full" icon="check" loading={submitting}>
                Créer mon compte
              </Button>
              <p className="text-center text-[11px] text-muted">
                Votre rôle dans Tadbir est défini par l'invitation ; il peut être ajusté ensuite par le responsable.
              </p>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
