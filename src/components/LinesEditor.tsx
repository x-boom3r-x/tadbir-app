import { useMemo, useRef, useState } from 'react';
import { cx, money } from '../lib/format';
import { Button, Field, IconButton, Input, Table, TD, TH, THead, TRow } from './ui';
import { Icon } from './Icons';
import type { Lookups, Product } from '../lib/types';

export type LineDraft = {
  key: string;
  productId: string | null;
  reference: string;
  label: string;
  unit: string;
  quantity: string;
  unitPrice: string;
  discountPct: string;
  vatRate: string;
};

export function newDraft(partial: Partial<LineDraft> = {}): LineDraft {
  return {
    key: Math.random().toString(36).slice(2, 9),
    productId: null,
    reference: '',
    label: '',
    unit: 'unité',
    quantity: '1',
    unitPrice: '0',
    discountPct: '0',
    vatRate: '20',
    ...partial,
  };
}

export function draftsFromLines(lines: { productId?: string | null; reference?: string | null; label: string; unit?: string | null; quantity: number; unitPrice: number; discountPct: number; vatRate: number }[]): LineDraft[] {
  return lines.map((line) =>
    newDraft({
      productId: line.productId ?? null,
      reference: line.reference ?? '',
      label: line.label,
      unit: line.unit ?? 'unité',
      quantity: String(line.quantity),
      unitPrice: String(line.unitPrice),
      discountPct: String(line.discountPct ?? 0),
      vatRate: String(line.vatRate ?? 20),
    }),
  );
}

export function draftsToPayload(drafts: LineDraft[]) {
  return drafts
    .filter((draft) => draft.label.trim() !== '')
    .map((draft) => ({
      productId: draft.productId,
      reference: draft.reference || null,
      label: draft.label.trim(),
      unit: draft.unit || 'unité',
      quantity: Number(String(draft.quantity).replace(',', '.')) || 0,
      unitPrice: Number(String(draft.unitPrice).replace(',', '.')) || 0,
      discountPct: Number(String(draft.discountPct).replace(',', '.')) || 0,
      vatRate: Number(String(draft.vatRate).replace(',', '.')) || 0,
    }));
}

export function computeDraftTotals(drafts: LineDraft[]) {
  let ht = 0;
  let vat = 0;
  for (const draft of drafts) {
    const quantity = Number(String(draft.quantity).replace(',', '.')) || 0;
    const price = Number(String(draft.unitPrice).replace(',', '.')) || 0;
    const discount = Number(String(draft.discountPct).replace(',', '.')) || 0;
    const rate = Number(String(draft.vatRate).replace(',', '.')) || 0;
    const net = quantity * price * (1 - discount / 100);
    ht += net;
    vat += net * (rate / 100);
  }
  const round = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;
  return { ht: round(ht), vat: round(vat), ttc: round(ht + vat) };
}

function draftFromProduct(product: Product): LineDraft {
  return newDraft({
    productId: product.id,
    reference: product.reference,
    label: product.name,
    unit: product.unit,
    unitPrice: String(product.price),
    vatRate: String(product.vatRate),
  });
}

export function LinesEditor({
  drafts,
  onChange,
  products,
  currency,
  mode,
}: {
  drafts: LineDraft[];
  onChange: (drafts: LineDraft[]) => void;
  products: Lookups['products'];
  currency: string;
  mode: 'grid' | 'form';
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [search, setSearch] = useState('');
  const [manual, setManual] = useState({ label: '', unit: 'unité', quantity: '1', unitPrice: '0', vatRate: '20' });

  const totals = useMemo(() => computeDraftTotals(drafts), [drafts]);

  const update = (key: string, patch: Partial<LineDraft>) => {
    onChange(drafts.map((draft) => (draft.key === key ? { ...draft, ...patch } : draft)));
  };

  const remove = (key: string) => onChange(drafts.filter((draft) => draft.key !== key));

  const matches = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return [];
    return products
      .filter((product) => `${product.reference} ${product.name}`.toLowerCase().includes(term))
      .slice(0, 8);
  }, [search, products]);

  const addProduct = (product: Product) => {
    onChange([...drafts, draftFromProduct(product)]);
    setSearch('');
  };

  const addEmpty = () => onChange([...drafts, newDraft({ label: '', quantity: '1', unitPrice: '0' })]);

  const focusCell = (row: number, col: number) => {
    const node = containerRef.current?.querySelector<HTMLInputElement>(`[data-cell="${row}-${col}"]`);
    node?.focus();
    node?.select();
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>, rowIndex: number, colIndex: number) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      if (rowIndex === drafts.length - 1) {
        addEmpty();
        setTimeout(() => focusCell(rowIndex + 1, 0), 30);
      } else {
        focusCell(rowIndex + 1, colIndex);
      }
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      focusCell(Math.min(rowIndex + 1, drafts.length - 1), colIndex);
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      focusCell(Math.max(rowIndex - 1, 0), colIndex);
    }
  };

  /** Collage de plusieurs lignes depuis Excel : désignation ; unité ; quantité ; PU ; remise ; TVA */
  const handlePaste = (event: React.ClipboardEvent) => {
    const text = event.clipboardData.getData('text/plain');
    if (!text.includes('\n') && !text.includes('\t')) return;
    event.preventDefault();
    const rows = text
      .split(/\r?\n/)
      .map((line) => line.split('\t').map((cell) => cell.trim()))
      .filter((cells) => cells.some((cell) => cell !== ''));
    const parsed: LineDraft[] = rows.map((cells) => {
      const [label = '', unit = 'unité', quantity = '1', price = '0', discount = '0', vat = '20'] = cells;
      const product = products.find((entry) => entry.reference.toLowerCase() === label.toLowerCase() || entry.name.toLowerCase() === label.toLowerCase());
      return newDraft({
        productId: product?.id ?? null,
        reference: product?.reference ?? '',
        label: product?.name ?? label,
        unit: (product?.unit ?? unit) || 'unité',
        quantity: product ? quantity || '1' : quantity || '1',
        unitPrice: product && (!price || price === '0') ? String(product.price) : price || '0',
        discountPct: discount || '0',
        vatRate: product && (!vat || vat === '20') ? String(product.vatRate) : vat || '20',
      });
    });
    onChange([...drafts.filter((draft) => draft.label.trim() !== ''), ...parsed]);
  };

  if (mode === 'form') {
    return (
      <div className="space-y-3" onPaste={handlePaste}>
        <div className="rounded-xl border border-line bg-slate-50/60 p-3">
          <p className="mb-2 text-xs font-semibold text-ink">Ajouter une ligne</p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-12">
            <div className="col-span-2 sm:col-span-4">
              <Field label="Désignation">
                <Input value={manual.label} onChange={(event) => setManual({ ...manual, label: event.target.value })} list="manual-products" placeholder="Produit ou prestation libre" />
                <datalist id="manual-products">
                  {products.map((product) => (
                    <option key={product.id} value={product.name}>
                      {product.reference}
                    </option>
                  ))}
                </datalist>
              </Field>
            </div>
            <div className="sm:col-span-2">
              <Field label="Unité">
                <Input value={manual.unit} onChange={(event) => setManual({ ...manual, unit: event.target.value })} />
              </Field>
            </div>
            <div className="sm:col-span-1">
              <Field label="Qté">
                <Input value={manual.quantity} onChange={(event) => setManual({ ...manual, quantity: event.target.value })} inputMode="decimal" />
              </Field>
            </div>
            <div className="sm:col-span-2">
              <Field label="Prix unitaire">
                <Input value={manual.unitPrice} onChange={(event) => setManual({ ...manual, unitPrice: event.target.value })} inputMode="decimal" />
              </Field>
            </div>
            <div className="sm:col-span-1">
              <Field label="TVA %">
                <Input value={manual.vatRate} onChange={(event) => setManual({ ...manual, vatRate: event.target.value })} inputMode="decimal" />
              </Field>
            </div>
            <div className="col-span-2 flex items-end sm:col-span-2">
              <Button
                className="w-full"
                icon="plus"
                variant="secondary"
                disabled={!manual.label.trim()}
                onClick={() => {
                  const product = products.find((entry) => entry.name.toLowerCase() === manual.label.trim().toLowerCase());
                  onChange([
                    ...drafts,
                    newDraft({
                      productId: product?.id ?? null,
                      reference: product?.reference ?? '',
                      label: product?.name ?? manual.label.trim(),
                      unit: product?.unit ?? manual.unit,
                      quantity: manual.quantity || '1',
                      unitPrice: manual.unitPrice || '0',
                      vatRate: product ? String(product.vatRate) : manual.vatRate || '20',
                    }),
                  ]);
                  setManual({ label: '', unit: 'unité', quantity: '1', unitPrice: '0', vatRate: '20' });
                }}
              >
                Ajouter
              </Button>
            </div>
          </div>
          <p className="mt-2 text-[10px] text-muted">
            Une ligne libre est acceptée sans référence produit. Le collage de plusieurs lignes depuis Excel fonctionne aussi ici.
          </p>
        </div>

        <Table>
          <THead>
            <TRow className="hover:bg-transparent">
              <TH>Désignation</TH>
              <TH className="text-right">Qté</TH>
              <TH className="text-right">PU</TH>
              <TH className="text-right">Remise</TH>
              <TH className="text-right">TVA</TH>
              <TH className="text-right">Total HT</TH>
              <TH className="w-10" />
            </TRow>
          </THead>
          <tbody>
            {drafts.map((draft) => {
              const quantity = Number(draft.quantity) || 0;
              const price = Number(draft.unitPrice) || 0;
              const discount = Number(draft.discountPct) || 0;
              const net = quantity * price * (1 - discount / 100);
              return (
                <TRow key={draft.key}>
                  <TD>
                    <p className="text-xs font-medium text-ink">{draft.label || '—'}</p>
                    {draft.reference && <p className="font-mono text-[10px] text-slate-400">{draft.reference}</p>}
                  </TD>
                  <TD className="text-right text-xs">{draft.quantity}</TD>
                  <TD className="text-right text-xs">{money(price, currency)}</TD>
                  <TD className="text-right text-xs">{discount ? `${discount} %` : '—'}</TD>
                  <TD className="text-right text-xs">{draft.vatRate} %</TD>
                  <TD className="text-right text-xs font-medium">{money(net, currency)}</TD>
                  <TD>
                    <IconButton icon="trash" label="Retirer" tone="danger" onClick={() => remove(draft.key)} />
                  </TD>
                </TRow>
              );
            })}
            {drafts.length === 0 && (
              <TRow>
                <TD colSpan={7} className="py-6 text-center text-xs text-muted">
                  Aucune ligne — ajoutez un produit ou une ligne libre.
                </TD>
              </TRow>
            )}
          </tbody>
        </Table>
        <Totals totals={totals} currency={currency} />
      </div>
    );
  }

  return (
    <div className="space-y-2" ref={containerRef} onPaste={handlePaste}>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[240px] flex-1 sm:max-w-sm">
          <Icon name="search" size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && matches[0]) {
                event.preventDefault();
                addProduct(matches[0]);
              }
            }}
            placeholder="Rechercher un produit puis Entrée…"
            className="pl-8"
          />
          {matches.length > 0 && (
            <div className="absolute left-0 right-0 top-10 z-20 max-h-56 overflow-y-auto rounded-lg border border-line bg-white p-1 shadow-xl">
              {matches.map((product) => (
                <button
                  key={product.id}
                  type="button"
                  onClick={() => addProduct(product)}
                  className="flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left text-xs hover:bg-slate-50"
                >
                  <span className="min-w-0">
                    <span className="block truncate font-medium text-ink">{product.name}</span>
                    <span className="block font-mono text-[10px] text-slate-400">{product.reference}</span>
                  </span>
                  <span className="shrink-0 text-muted">{money(product.price, currency)}</span>
                </button>
              ))}
            </div>
          )}
        </div>
        <Button variant="secondary" size="sm" icon="plus" onClick={addEmpty}>
          Ligne libre
        </Button>
        <span className="text-[10px] text-muted">Flèches ↑ ↓ pour naviguer · Entrée pour ajouter · collez plusieurs lignes depuis Excel</span>
      </div>

      <div className="overflow-x-auto rounded-xl border border-line">
        <table className="w-full min-w-[760px] text-sm">
          <thead className="bg-slate-50/80 text-left text-[11px] font-medium uppercase tracking-wide text-muted">
            <tr>
              <th className="px-2 py-2">Réf.</th>
              <th className="px-2 py-2">Désignation</th>
              <th className="px-2 py-2">Unité</th>
              <th className="px-2 py-2 text-right">Quantité</th>
              <th className="px-2 py-2 text-right">Prix unitaire</th>
              <th className="px-2 py-2 text-right">Remise %</th>
              <th className="px-2 py-2 text-right">TVA %</th>
              <th className="px-2 py-2 text-right">Total HT</th>
              <th className="w-8 px-2 py-2" />
            </tr>
          </thead>
          <tbody>
            {drafts.map((draft, rowIndex) => {
              const quantity = Number(String(draft.quantity).replace(',', '.')) || 0;
              const price = Number(String(draft.unitPrice).replace(',', '.')) || 0;
              const discount = Number(String(draft.discountPct).replace(',', '.')) || 0;
              const net = quantity * price * (1 - discount / 100);
              return (
                <tr key={draft.key} className="border-t border-line/70">
                  <td className="px-2 py-1">
                    <input
                      data-cell={`${rowIndex}-0`}
                      value={draft.reference}
                      onChange={(event) => update(draft.key, { reference: event.target.value })}
                      onKeyDown={(event) => handleKeyDown(event, rowIndex, 0)}
                      className="w-20 rounded border border-transparent px-1 py-1 font-mono text-[11px] text-slate-500 hover:border-line focus:border-brand focus:outline-none"
                      placeholder="réf."
                    />
                  </td>
                  <td className="px-2 py-1">
                    <input
                      data-cell={`${rowIndex}-1`}
                      value={draft.label}
                      onChange={(event) => {
                        const value = event.target.value;
                        const product = products.find(
                          (entry) => entry.reference.toLowerCase() === value.toLowerCase() || entry.name.toLowerCase() === value.toLowerCase(),
                        );
                        if (product) update(draft.key, { label: product.name, productId: product.id, reference: product.reference, unit: product.unit, unitPrice: String(product.price), vatRate: String(product.vatRate) });
                        else update(draft.key, { label: value, productId: null });
                      }}
                      onKeyDown={(event) => handleKeyDown(event, rowIndex, 1)}
                      className="w-full min-w-[200px] rounded border border-transparent px-1 py-1 text-sm text-ink hover:border-line focus:border-brand focus:outline-none"
                      placeholder="Désignation (produit du catalogue ou libre)"
                    />
                  </td>
                  <td className="px-2 py-1">
                    <input
                      data-cell={`${rowIndex}-2`}
                      value={draft.unit}
                      onChange={(event) => update(draft.key, { unit: event.target.value })}
                      onKeyDown={(event) => handleKeyDown(event, rowIndex, 2)}
                      className="w-16 rounded border border-transparent px-1 py-1 text-xs hover:border-line focus:border-brand focus:outline-none"
                    />
                  </td>
                  {(['quantity', 'unitPrice', 'discountPct', 'vatRate'] as const).map((field, index) => (
                    <td key={field} className="px-2 py-1 text-right">
                      <input
                        data-cell={`${rowIndex}-${index + 3}`}
                        value={draft[field]}
                        onChange={(event) => update(draft.key, { [field]: event.target.value } as Partial<LineDraft>)}
                        onKeyDown={(event) => handleKeyDown(event, rowIndex, index + 3)}
                        inputMode="decimal"
                        className="w-16 rounded border border-transparent px-1 py-1 text-right text-sm tabular-nums hover:border-line focus:border-brand focus:outline-none"
                      />
                    </td>
                  ))}
                  <td className="px-2 py-1 text-right text-xs font-medium tabular-nums">{money(net, currency)}</td>
                  <td className="px-1 py-1">
                    <IconButton icon="trash" label="Retirer" tone="danger" onClick={() => remove(draft.key)} />
                  </td>
                </tr>
              );
            })}
            {drafts.length === 0 && (
              <tr>
                <td colSpan={9} className="px-3 py-8 text-center text-xs text-muted">
                  Aucune ligne — cherchez un produit ci-dessus ou ajoutez une ligne libre.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <Totals totals={totals} currency={currency} />
    </div>
  );
}

function Totals({ totals, currency }: { totals: { ht: number; vat: number; ttc: number }; currency: string }) {
  return (
    <div className="ml-auto w-full max-w-xs rounded-xl border border-line bg-white p-3 text-xs">
      <div className="flex items-center justify-between py-0.5">
        <span className="text-muted">Total HT</span>
        <span className="font-medium tabular-nums text-ink">{money(totals.ht, currency)}</span>
      </div>
      <div className="flex items-center justify-between py-0.5">
        <span className="text-muted">TVA</span>
        <span className="font-medium tabular-nums text-ink">{money(totals.vat, currency)}</span>
      </div>
      <div className="mt-1 flex items-center justify-between border-t border-line pt-1.5">
        <span className="font-semibold text-ink">Total TTC</span>
        <span className="text-sm font-semibold tabular-nums text-brand-600">{money(totals.ttc, currency)}</span>
      </div>
      <p className={cx('mt-1 text-[10px] text-muted')}>Les totaux sont recalculés côté serveur à l'enregistrement.</p>
    </div>
  );
}
