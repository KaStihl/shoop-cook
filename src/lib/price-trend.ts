import { STORES, type DealItem, type Store } from './types';

/**
 * How a product's price really moved: the price paid now against what it cost in the weeks before, so a "deal" whose
 * crossed-out price was never charged shows up for what it is.
 */
export type Verdict = 'real' | 'same' | 'up' | 'new';

/** One recorded price: [date, shelf price, deal price or null, loyalty-card price or null]. Stored only when a price changed. */
export type HistoryRow = [string, number, number | null, (number | null)?];

export interface PricePoint { date: string; price: number }

export interface DealTrend {
  /** What a shopper pays now: the deal price, else the loyalty-card price, else the shelf price. */
  now: number;
  /** Lowest price paid in the weeks before the current price started; null without history. */
  reference: number | null;
  referenceDate: string | null;
  /** now / reference − 1, e.g. −0.15 = 15 % cheaper than before. */
  change: number | null;
  /** Discount the store states: 1 − deal / crossed price. */
  stated: number | null;
  verdict: Verdict;
  /** Daily prices for the chart, oldest first. */
  points: PricePoint[];
}

export interface DealRow extends DealItem { validFrom: string | null; mapped: boolean; history: HistoryRow[] }
export interface TrendItem extends DealItem { trend: DealTrend }

export type DealView = 'deals' | 'real' | 'fake' | 'up' | 'all';
export const DEAL_VIEWS: [DealView, string][] = [['deals', 'Všetky akcie'], ['real', 'Skutočne lacnejšie'], ['fake', 'Falošné akcie'], ['up', 'Zdraželo'], ['all', 'Všetky produkty']];

export interface DealSummary {
  deals: number;
  real: number;
  fake: number;
  /** Average change against the earlier price over deals with history, and the average discount the stores state. */
  realDiscount: number | null;
  statedDiscount: number | null;
  stores: Store[];
  since: string | null;
}

export interface DealsResponse { items: TrendItem[]; total: number; pageSize: number; summary: DealSummary }

/** Weeks of earlier prices a deal is compared with. */
const WINDOW_DAYS = 35;
/** Differences under 2 % (rounding, a cent here and there) count as the same price. */
const TOLERANCE = 0.02;
export const PAGE = 48;

const shift = (date: string, days: number): string => {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
const paid = (row: HistoryRow): number => row[2] ?? row[3] ?? row[1];
/** The offer price: a deal for everyone, or one only with the store's card (Kaufland Card, Clubcard). */
export const offerOf = (item: { dealPrice: number | null; cardPrice: number | null }): number | null => item.dealPrice ?? item.cardPrice;

export function trendOf(history: HistoryRow[], price: number, offer: number | null): DealTrend {
  const now = offer ?? price;
  const stated = offer !== null && price > 0 ? 1 - offer / price : null;
  // The last price of each day, oldest first.
  const byDay = new Map<string, number>();
  for (const row of [...history].sort((a, b) => a[0].localeCompare(b[0]))) byDay.set(row[0].slice(0, 10), paid(row));
  const days = [...byDay.entries()];
  // The current price started on the last day it changed; everything before that is what it cost earlier.
  let start = days.length;
  while (start > 0 && Math.abs(days[start - 1][1] - now) < 0.005) start--;
  const earlier = days.slice(0, start);
  const from = earlier.length ? shift(earlier[earlier.length - 1][0], -WINDOW_DAYS) : '';
  // Prices inside the window, plus the one that was valid when the window opened.
  const inWindow = earlier.filter(([d]) => d >= from);
  const opening = earlier.filter(([d]) => d < from).pop();
  const compared = opening ? [opening, ...inWindow] : inWindow;
  let reference: number | null = null;
  let referenceDate: string | null = null;
  for (const [d, p] of compared) if (reference === null || p < reference) { reference = p; referenceDate = d < from ? from : d; }
  const change = reference ? now / reference - 1 : null;
  const verdict: Verdict = change === null ? 'new' : change < -TOLERANCE ? 'real' : change > TOLERANCE ? 'up' : 'same';
  return { now, reference, referenceDate, change, stated, verdict, points: days.map(([date, p]) => ({ date, price: p })) };
}

const isFake = (item: TrendItem): boolean => offerOf(item) !== null && (item.trend.verdict === 'same' || item.trend.verdict === 'up');
const mean = (values: number[]): number | null => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null);

/** Filters, summarises and pages the current offer; shared by the API route and the static (GitHub Pages) build. */
export function dealBoard(rows: DealRow[], params: URLSearchParams, day: string, normalize: (s: string) => string): DealsResponse {
  const q = normalize(params.get('q') ?? '');
  const store = params.get('store');
  const view = (DEAL_VIEWS.find(([v]) => v === params.get('view'))?.[0] ?? 'deals') as DealView;
  const offset = Math.max(0, Number(params.get('offset')) || 0);
  const scoped = rows
    .filter((r) => (!r.validTo || r.validTo >= day)
      && (!q || normalize(`${r.name} ${r.brand ?? ''}`).includes(q))
      && (!STORES.includes(store as Store) || r.store === store)
      && (params.get('mapped') !== '1' || r.mapped))
    .map(({ history, validFrom: _from, mapped: _mapped, ...item }): TrendItem => ({ ...item, trend: trendOf(history, item.price, offerOf(item)) }));

  const deals = scoped.filter((i) => offerOf(i) !== null);
  const compared = deals.filter((i) => i.trend.change !== null);
  const summary: DealSummary = {
    deals: deals.length,
    real: deals.filter((i) => i.trend.verdict === 'real').length,
    fake: deals.filter(isFake).length,
    realDiscount: mean(compared.map((i) => i.trend.change as number)),
    statedDiscount: mean(compared.map((i) => -(i.trend.stated ?? 0))),
    stores: [...new Set(scoped.map((i) => i.store))],
    since: rows.reduce<string | null>((min, r) => r.history.reduce<string | null>((m, h) => (!m || h[0] < m ? h[0].slice(0, 10) : m), min), null),
  };

  const picked = view === 'all' ? scoped
    : view === 'deals' ? deals
    : view === 'real' ? scoped.filter((i) => i.trend.verdict === 'real')
    : view === 'fake' ? deals.filter(isFake)
    : scoped.filter((i) => i.trend.verdict === 'up');
  // Biggest real drop first (biggest rise for "Zdraželo"); products without history last.
  const sign = view === 'up' ? -1 : 1;
  picked.sort((a, b) => (a.trend.change === null ? 1 : 0) - (b.trend.change === null ? 1 : 0)
    || sign * ((a.trend.change ?? 0) - (b.trend.change ?? 0)) || a.name.localeCompare(b.name, 'sk'));
  return { items: picked.slice(offset, offset + PAGE), total: picked.length, pageSize: PAGE, summary };
}
