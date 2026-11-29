import { useQuery } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../lib/api';
import { useMe } from '../lib/hooks';
import { dateFr, money, ORDER_STATUS_LABELS } from '../lib/format';
import { Button, Loading } from '../components/ui';
import type { Order } from '../lib/types';

export default function OrderPrint() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { data: me } = useMe();
  const currency = me?.settings.currency ?? 'MAD';

  const { data: order, isLoading, isError } = useQuery({
    queryKey: ['order', id],
    queryFn: () => api.get<Order>(`/orders/${id}`),
    enabled: Boolean(id),
  });

  if (isLoading) return <Loading />;
  if (isError || !order) {
    return (
      <div className="p-10">
        <p className="text-sm text-red-600">Commande introuvable.</p>
        <Button className="mt-3" variant="secondary" onClick={() => navigate('/commandes')}>
          Retour aux commandes
        </Button>
      </div>
    );
  }

  const settings = me?.settings;

  return (
    <div className="min-h-screen bg-canvas px-4 py-6 print:bg-white">
      <div className="no-print mx-auto mb-4 flex max-w-3xl flex-wrap items-center justify-between gap-2">
        <Button variant="secondary" icon="chevronLeft" onClick={() => navigate('/commandes')}>
          Retour
        </Button>
        <div className="flex items-center gap-2">
          <Button variant="secondary" onClick={() => window.close()}>
            Fermer
          </Button>
          <Button icon="print" onClick={() => window.print()}>
            Imprimer / Enregistrer en PDF
          </Button>
        </div>
      </div>

      <article className="print-page mx-auto max-w-3xl rounded-2xl border border-line bg-white p-8 shadow-sm print:border-0 print:shadow-none">
        <header className="flex flex-wrap items-start justify-between gap-6 border-b border-line pb-5">
          <div>
            <div className="flex items-center gap-2">
              <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand text-base font-bold text-white print:bg-brand">T</span>
              <div>
                <p className="text-base font-semibold text-ink">{settings?.companyName ?? 'Tadbir'}</p>
                <p className="text-[11px] text-muted">{settings?.companyLegalName}</p>
              </div>
            </div>
            <div className="mt-3 space-y-0.5 text-[11px] text-slate-500">
              <p>{settings?.companyAddress}</p>
              <p>{settings?.companyCity}</p>
              <p>{settings?.companyPhone} · {settings?.companyEmail}</p>
              <p>{settings?.companyTaxId}</p>
            </div>
          </div>
          <div className="text-right">
            <p className="text-lg font-semibold tracking-tight text-ink">Commande</p>
            <p className="font-mono text-sm text-slate-600">{order.number}</p>
            <p className="mt-2 text-[11px] text-muted">Date : {dateFr(order.orderDate)}</p>
            <p className="text-[11px] text-muted">Prévue : {dateFr(order.expectedDate)}</p>
            <p className="mt-1 inline-block rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
              {ORDER_STATUS_LABELS[order.status]}
            </p>
          </div>
        </header>

        <section className="grid gap-6 py-5 sm:grid-cols-2">
          <div>
            <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">Client</p>
            <p className="text-sm font-medium text-ink">{order.client?.name ?? order.clientName}</p>
            <p className="text-[11px] text-slate-500">{order.client?.code}</p>
            <p className="mt-1 text-[11px] text-slate-500">{order.client?.address}</p>
            <p className="text-[11px] text-slate-500">{order.client?.city}</p>
            <p className="mt-1 text-[11px] text-slate-500">
              {order.client?.contactName ?? ''} {order.client?.phone ? `· ${order.client.phone}` : ''}
            </p>
          </div>
          <div>
            <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">Adresse de livraison</p>
            <p className="text-[11px] text-slate-600">{order.deliveryAddress ?? '—'}</p>
            <p className="mt-2 text-[10px] font-semibold uppercase tracking-wide text-slate-400">Commercial</p>
            <p className="text-[11px] text-slate-600">{order.salesRepName ?? '—'}</p>
          </div>
        </section>

        <table className="w-full border-collapse text-[11px]">
          <thead>
            <tr className="border-y border-line bg-slate-50 text-left text-[10px] uppercase tracking-wide text-slate-500">
              <th className="px-2 py-2 font-medium">Réf.</th>
              <th className="px-2 py-2 font-medium">Désignation</th>
              <th className="px-2 py-2 text-right font-medium">Qté</th>
              <th className="px-2 py-2 text-right font-medium">P.U.</th>
              <th className="px-2 py-2 text-right font-medium">Rem.</th>
              <th className="px-2 py-2 text-right font-medium">TVA</th>
              <th className="px-2 py-2 text-right font-medium">Total HT</th>
            </tr>
          </thead>
          <tbody>
            {(order.lines ?? []).map((line) => {
              const net = line.quantity * line.unitPrice * (1 - (line.discountPct ?? 0) / 100);
              return (
                <tr key={line.id} className="border-b border-line/70">
                  <td className="px-2 py-1.5 font-mono text-[10px] text-slate-500">{line.reference ?? '—'}</td>
                  <td className="px-2 py-1.5 text-ink">
                    {line.label}
                    {line.unit ? <span className="text-slate-400"> ({line.unit})</span> : null}
                  </td>
                  <td className="px-2 py-1.5 text-right tabular-nums">{line.quantity}</td>
                  <td className="px-2 py-1.5 text-right tabular-nums">{money(line.unitPrice, currency)}</td>
                  <td className="px-2 py-1.5 text-right tabular-nums">{line.discountPct ? `${line.discountPct} %` : '—'}</td>
                  <td className="px-2 py-1.5 text-right tabular-nums">{line.vatRate} %</td>
                  <td className="px-2 py-1.5 text-right font-medium tabular-nums">{money(net, currency)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>

        <div className="mt-4 flex justify-end">
          <div className="w-56 space-y-1 text-[11px]">
            <div className="flex justify-between">
              <span className="text-slate-500">Total HT</span>
              <span className="font-medium tabular-nums">{money(order.totalHt, currency)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">TVA</span>
              <span className="font-medium tabular-nums">{money(order.totalVat, currency)}</span>
            </div>
            <div className="flex justify-between border-t border-line pt-1 text-sm">
              <span className="font-semibold text-ink">Total TTC</span>
              <span className="font-semibold tabular-nums text-brand-600">{money(order.totalTtc, currency)}</span>
            </div>
          </div>
        </div>

        {order.notes && (
          <section className="mt-5 rounded-lg bg-slate-50 px-3 py-2.5">
            <p className="mb-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400">Notes</p>
            <p className="text-[11px] text-slate-600">{order.notes}</p>
          </section>
        )}

        <footer className="mt-8 grid gap-6 border-t border-line pt-5 text-[10px] text-slate-500 sm:grid-cols-2">
          <div>
            <p className="mb-6 font-medium text-slate-600">Signature client</p>
            <div className="border-b border-dashed border-slate-300" />
          </div>
          <div>
            <p className="mb-6 font-medium text-slate-600">Cachet et signature {settings?.companyName}</p>
            <div className="border-b border-dashed border-slate-300" />
          </div>
        </footer>
        <p className="mt-5 text-center text-[9px] text-slate-400">
          Document généré par Tadbir le {dateFr(new Date().toISOString())} — {order.number}
        </p>
      </article>
    </div>
  );
}
