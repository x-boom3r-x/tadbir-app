import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { Card, EmptyState, Input, Loading, PageHeader } from '../components/ui';
import { Icon } from '../components/Icons';

type Group = { label: string; link: string; items: { id: string; title: string; subtitle: string; link: string }[] };

export default function SearchPage() {
  const [params] = useSearchParams();
  const [term, setTerm] = useState(params.get('q') ?? '');
  const [debounced, setDebounced] = useState(term);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(term.trim()), 220);
    return () => clearTimeout(timer);
  }, [term]);

  const { data, isFetching } = useQuery({
    queryKey: ['search-page', debounced],
    queryFn: () => api.get<{ groups: Group[] }>(`/search?q=${encodeURIComponent(debounced)}`),
    enabled: debounced.length >= 2,
  });

  const groups = data?.groups ?? [];

  return (
    <div>
      <PageHeader title="Recherche globale" subtitle="Clients, commandes, devis, livraisons, tâches, personnel et produits." />

      <div className="mb-4 max-w-xl">
        <div className="relative">
          <Icon name="search" size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <Input value={term} onChange={(event) => setTerm(event.target.value)} placeholder="Saisissez au moins 2 caractères…" className="pl-9" autoFocus />
        </div>
      </div>

      {debounced.length < 2 ? (
        <Card>
          <EmptyState icon="search" title="Commencez à taper" message="La recherche couvre uniquement les modules auxquels votre rôle donne accès." />
        </Card>
      ) : isFetching ? (
        <Loading label="Recherche…" />
      ) : groups.length === 0 ? (
        <Card>
          <EmptyState icon="search" title={`Aucun résultat pour « ${debounced} »`} />
        </Card>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {groups.map((group) => (
            <Card key={group.label} title={group.label} subtitle={`${group.items.length} résultat(s)`} bodyClassName="p-2">
              <ul className="space-y-0.5">
                {group.items.map((item) => (
                  <li key={item.id}>
                    <Link to={item.link} className="flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 transition hover:bg-slate-50">
                      <span className="min-w-0">
                        <span className="block truncate text-xs font-medium text-ink">{item.title}</span>
                        <span className="block truncate text-[11px] text-muted">{item.subtitle}</span>
                      </span>
                      <Icon name="chevronRight" size={13} className="shrink-0 text-slate-300" />
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
