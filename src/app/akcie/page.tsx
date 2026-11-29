'use client';

import { useEffect, useState } from 'react';
import { api, dateSk, eur } from '@/lib/client';
import { DEAL_VIEWS, offerOf, type DealSummary, type DealTrend, type DealView, type DealsResponse, type TrendItem } from '@/lib/price-trend';
import { STORES, STORE_LABEL, type Store } from '@/lib/types';

const STORE_STYLE: Record<Store, string> = { kaufland: 'bg-red-50 text-red-700', lidl: 'bg-blue-50 text-blue-700', billa: 'bg-yellow-50 text-yellow-800', tesco: 'bg-sky-50 text-sky-800' };

/** Label, badge style and chart colour of a product's real price move. */
function verdictOf(item: TrendItem): { label: string; badge: string; color: string; text: string } {
  const deal = offerOf(item) !== null;
  switch (item.trend.verdict) {
    case 'real': return { label: deal ? 'Skutočná zľava' : 'Zlacnelo', badge: 'bg-emerald-50 text-emerald-800', color: '#059669', text: 'text-emerald-700' };
    case 'up': return { label: deal ? 'Falošná akcia' : 'Zdraželo', badge: 'bg-red-50 text-red-700', color: '#dc2626', text: 'text-red-700' };
    case 'same': return { label: deal ? 'Ako minule' : 'Bez zmeny', badge: 'bg-amber-50 text-amber-800', color: '#d97706', text: 'text-amber-800' };
    default: return { label: 'Bez histórie', badge: 'bg-stone-100 text-stone-600', color: '#a8a29e', text: 'text-stone-500' };
  }
}

const CARD: Record<Store, string> = { kaufland: 'Kaufland Card', lidl: 'Lidl Plus', billa: 'Clubkarta', tesco: 'Clubcard' };

const pct = (value: number): string => `${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(Math.round(value * 100))} %`;
const shortDate = (iso: string): string => { const [, m, d] = iso.split('-'); return `${Number(d)}. ${Number(m)}.`; };

/** Step chart of the price paid over time, up to today. */
function Sparkline({ trend, color }: { trend: DealTrend; color: string }) {
  const today = new Date().toISOString().slice(0, 10);
  const points = trend.points.length ? trend.points : [{ date: today, price: trend.now }];
  const t = (iso: string) => new Date(`${iso}T12:00:00Z`).getTime();
  const x0 = t(points[0].date);
  const x1 = Math.max(t(today), x0 + 86400000);
  const prices = points.map((p) => p.price);
  const lo = Math.min(...prices);
  const hi = Math.max(...prices);
  const W = 200;
  const H = 40;
  const x = (iso: string) => 3 + ((t(iso) - x0) / (x1 - x0)) * (W - 6);
  const y = (price: number) => (hi === lo ? H / 2 : 4 + ((hi - price) / (hi - lo)) * (H - 8));
  let path = `M${x(points[0].date)},${y(points[0].price)}`;
  for (const p of points.slice(1)) path += ` H${x(p.date)} V${y(p.price)}`;
  path += ` H${W - 3}`;
  return (
    <figure className="mt-2">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-10 w-full" role="img" aria-label={`Vývoj ceny od ${shortDate(points[0].date)}: ${points.map((p) => eur(p.price)).join(', ')}`}>
        <path d={path} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        <circle cx={W - 3} cy={y(trend.now)} r="3" fill={color} />
      </svg>
      <figcaption className="flex justify-between text-[10px] text-stone-400">
        <span>{shortDate(points[0].date)}{hi !== lo ? ` · ${eur(lo)}–${eur(hi)}` : ''}</span><span>dnes</span>
      </figcaption>
    </figure>
  );
}

function DealCard({ item }: { item: TrendItem }) {
  const { trend } = item;
  const verdict = verdictOf(item);
  return (
    <li className="card flex flex-col p-3">
      <div className="mb-1.5 flex items-center justify-between gap-1">
        <span className={`badge ${STORE_STYLE[item.store]}`}>{STORE_LABEL[item.store]}</span>
        <span className={`badge ${verdict.badge}`}>{verdict.label}</span>
      </div>
      <div className="flex items-start gap-2">
        {item.image && <img src={item.image} alt="" loading="lazy" className="h-12 w-12 shrink-0 object-contain" />}
        <div className="min-w-0">
          <a href={item.sourceUrl} target="_blank" rel="noopener noreferrer" className="block text-sm font-medium leading-snug hover:underline">{item.name}</a>
          <p className="text-xs text-stone-500">{[item.brand, item.packText].filter(Boolean).join(' · ')}</p>
        </div>
      </div>
      <div className="mt-auto pt-2">
        <p className="flex items-baseline justify-between gap-2">
          <span className="text-2xl font-bold tracking-tight">{eur(trend.now)}</span>
          {offerOf(item) !== null && <span className="text-xs text-stone-400 line-through">{eur(item.price)}</span>}
        </p>
        {item.cardPrice !== null && (item.dealPrice === null
          ? <p className="text-xs font-semibold text-violet-700">Len s kartou {CARD[item.store]}, bez nej {eur(item.price)}</p>
          : <p className="text-xs font-semibold text-violet-700">S kartou {CARD[item.store]}: {eur(item.cardPrice)}</p>)}
        {trend.stated !== null && <p className="text-xs text-stone-500">Uvádzaná zľava {pct(-trend.stated)}</p>}
        <p className={`text-xs font-semibold ${verdict.text}`}>
          {trend.change === null || trend.reference === null
            ? 'Zatiaľ bez cien z minulých týždňov'
            : `${trend.verdict === 'same' ? 'Rovnako' : pct(trend.change)} oproti ${eur(trend.reference)} (${shortDate(trend.referenceDate as string)})`}
        </p>
        <Sparkline trend={trend} color={verdict.color} />
        <p className="mt-1 text-[11px] text-stone-400">
          {item.unitPrice !== null ? `${eur(item.unitPrice)}/kg·l` : ''}{item.validTo ? `${item.unitPrice !== null ? ' · ' : ''}do ${dateSk(item.validTo)}` : ''}
          {item.ingredient ? ` · ${item.ingredient}` : ''}
        </p>
      </div>
    </li>
  );
}

function Kpi({ label, value, note, tone }: { label: string; value: string; note: string; tone?: string }) {
  return (
    <div className="card p-3">
      <p className="text-xs font-medium text-stone-500">{label}</p>
      <p className={`text-2xl font-bold tracking-tight ${tone ?? ''}`}>{value}</p>
      <p className="text-[11px] text-stone-500">{note}</p>
    </div>
  );
}

function Summary({ summary }: { summary: DealSummary }) {
  const stores = summary.stores.map((s) => STORE_LABEL[s]).join(', ') || '–';
  return (
    <section className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label="Súhrn akcií">
      <Kpi label="Akcie teraz" value={summary.deals.toLocaleString('sk-SK')} note={stores} />
      <Kpi label="Skutočne lacnejšie" value={summary.real.toLocaleString('sk-SK')} note="pod cenou z minulých týždňov" tone="text-emerald-700" />
      <Kpi label="Falošné akcie" value={summary.fake.toLocaleString('sk-SK')} note="nie lacnejšie než predtým" tone="text-red-700" />
      <Kpi label="Priemerná reálna zmena" value={summary.realDiscount === null ? '–' : pct(summary.realDiscount)}
        note={summary.statedDiscount === null ? 'zatiaľ bez histórie' : `obchody uvádzajú ${pct(summary.statedDiscount)}`} />
    </section>
  );
}

export default function DealsPage() {
  const [query, setQuery] = useState('');
  const [store, setStore] = useState<Store | ''>('');
  const [view, setView] = useState<DealView>('deals');
  const [mappedOnly, setMappedOnly] = useState(false);
  const [data, setData] = useState<DealsResponse | null>(null);
  const [items, setItems] = useState<TrendItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const url = (offset: number) =>
    `/api/deals?${new URLSearchParams({ q: query, store, view, mapped: mappedOnly ? '1' : '0', offset: String(offset) })}`;

  useEffect(() => {
    setLoading(true);
    const timer = setTimeout(() => {
      api<DealsResponse>(url(0))
        .then((next) => { setData(next); setItems(next.items); setError(null); })
        .catch((e: Error) => setError(e.message))
        .finally(() => setLoading(false));
    }, 250);
    return () => clearTimeout(timer);
    // `url` is derived from exactly these filters.
  }, [query, store, view, mappedOnly]);

  const more = async () => {
    setLoading(true);
    try {
      const next = await api<DealsResponse>(url(items.length));
      setItems((prev) => [...prev, ...next.items]);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Načítanie zlyhalo.');
    }
    setLoading(false);
  };

  return (
    <div className="space-y-4">
      <section className="card space-y-3 p-4">
        <div>
          <h1 className="text-lg font-bold">Akcie a vývoj cien</h1>
          <p className="text-xs text-stone-500">
            Cena v akcii sa porovnáva s najnižšou cenou, za ktorú sa produkt predával v 5 týždňoch predtým – nie s prečiarknutou cenou obchodu.
            {data?.summary.since ? ` Ceny sledujeme od ${dateSk(data.summary.since)}.` : ''}
          </p>
        </div>
        <input className="input" type="search" placeholder="Hľadať produkt, napr. maslo" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Hľadať produkt" />
        <div className="flex flex-wrap gap-2">
          {DEAL_VIEWS.map(([value, label]) => (
            <button key={value} type="button" aria-pressed={view === value} className={`chip ${view === value ? 'chip-on' : ''}`} onClick={() => setView(value)}>{label}</button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={`chip ${store === '' ? 'chip-on' : ''}`} onClick={() => setStore('')}>Všetky obchody</button>
          {STORES.map((s) => <button key={s} type="button" className={`chip ${store === s ? 'chip-on' : ''}`} onClick={() => setStore(s)}>{STORE_LABEL[s]}</button>)}
          <button type="button" aria-pressed={mappedOnly} className={`chip ${mappedOnly ? 'chip-on' : ''}`} onClick={() => setMappedOnly(!mappedOnly)}>Len suroviny na varenie</button>
        </div>
      </section>

      {data && <Summary summary={data.summary} />}

      {error && <div role="alert" className="card border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</div>}
      <p className="text-xs text-stone-500" aria-live="polite">{loading ? 'Načítavam…' : `${data?.total ?? 0} produktov`}</p>

      {loading && !items.length ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">{Array.from({ length: 8 }, (_, i) => <div key={i} className="skeleton h-56" />)}</div>
      ) : !items.length && !error ? (
        <section className="card px-6 py-12 text-center text-sm text-stone-600">Nič sa nenašlo. Skúste iný výraz alebo iný filter.</section>
      ) : (
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
          {items.map((item) => <DealCard key={item.id} item={item} />)}
        </ul>
      )}

      {data && items.length < data.total && (
        <div className="text-center">
          <button type="button" className="btn btn-ghost" disabled={loading} onClick={() => void more()}>{loading ? 'Načítavam…' : 'Načítať ďalšie'}</button>
        </div>
      )}
    </div>
  );
}
