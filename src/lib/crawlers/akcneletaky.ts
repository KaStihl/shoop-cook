import * as cheerio from 'cheerio';
import type { RawProduct } from '../ingest';
import { Fetcher } from './http';

/**
 * Leaflet offers of chains whose own sites refuse automated access (Kaufland, Tesco), read from akcneletaky.sk, a
 * public leaflet aggregator that lists every leaflet item with its validity and prices. Its robots.txt allows the
 * /akcie/ listing; the Fetcher checks that, waits between requests and never retries a refusal.
 */
type LeafletStore = 'kaufland' | 'tesco';

const MAX_PAGES = 60;

const money = (text: string): number => Number(text.replace(/[^\d,.]/g, '').replace(',', '.'));
const clean = (text: string): string => text.replace(/\s+/g, ' ').trim();
/** Pack size written in the item name, e.g. "Tuková nátierka Flora 400 g" -> "400 g", "Hrušky, cena za kg" -> "1 kg". */
function packOf(name: string): string | null {
  if (/cena za kg/i.test(name)) return '1 kg';
  const sizes = [...name.matchAll(/(\d+(?:[,.]\d+)?)\s?(kg|g|ml|l|ks|kus(?:y|ov)?)(?![\p{L}])/giu)];
  const last = sizes[sizes.length - 1];
  if (!last) return null;
  return `${last[1]} ${/^kus/i.test(last[2]) ? 'ks' : last[2].toLowerCase()}`;
}

/** "Platnosť: 26. 11. - 2. 12. 2026" -> ['2026-11-26', '2026-12-02']; the year is written only once, at the end. */
export function validity(text: string): [string | null, string | null] {
  const dates = [...text.matchAll(/(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})?/g)];
  if (!dates.length) return [null, null];
  const lastYear = Number(dates[dates.length - 1][3]) || new Date().getFullYear();
  const iso = (m: RegExpMatchArray, year: number) => `${year}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  const end = dates[dates.length - 1];
  const start = dates.length > 1 ? dates[0] : null;
  // A leaflet from late December to January starts in the previous year.
  const startYear = start && Number(start[2]) > Number(end[2]) ? lastYear - 1 : lastYear;
  return [start ? iso(start, Number(start[3]) || startYear) : null, iso(end, lastYear)];
}

export function parseListing(html: string, store: LeafletStore, pageUrl: string): { products: RawProduct[]; lastPage: number } {
  const $ = cheerio.load(html);
  // The pager links /akcie/strana/N/ up to the last page.
  const lastPage = Math.max(1, ...[...html.matchAll(/\/akcie\/strana\/(\d+)\//g)].map((m) => Number(m[1])));
  const products: RawProduct[] = [];
  $('.leaflet-card').each((_, el) => {
    const card = $(el);
    const fullName = clean(card.find('.product-name').text());
    // Conditions written into the name ("…, pri kúpe 6 - 18 kusov", "… cena s Kaufland Card") are not part of it.
    const name = fullName.replace(/,?\s*pri kúpe .*$/i, '').replace(/,?\s*cena s .*?card$/i, '');
    const current = money(card.find('.current-price').first().text());
    const original = money(card.find('.original-price').first().text());
    if (!name || !current) return;
    const condition = clean(card.find('.price-condition').text()).toLowerCase();
    // "pri kúpe viacerých kusov" is not a price for one pack; only the regular price is kept.
    const multiBuy = /viacer|pri kúpe \d/.test(condition) || /pri kúpe \d+/i.test(fullName);
    const withCard = /kart|card/.test(condition) || /cena s .*card$/i.test(fullName);
    const regular = original > current ? original : current;
    const discounted = original > current && !multiBuy;
    const [validFrom, validTo] = validity(card.find('.validity-info').text());
    const link = card.find('.product-name a').attr('href');
    products.push({
      store,
      name,
      packText: packOf(name),
      price: regular,
      // A loyalty-card price is not what everyone pays: it is stored as the card price, not as the deal.
      dealPrice: discounted && !withCard ? current : null,
      cardPrice: discounted && withCard ? current : null,
      validFrom,
      validTo,
      category: null,
      image: card.find('img').first().attr('src') ?? null,
      sourceUrl: link ? new URL(link, pageUrl).toString() : pageUrl,
    });
  });
  return { products, lastPage };
}

export async function crawlLeaflets(store: LeafletStore, log: (line: string) => void): Promise<RawProduct[]> {
  const origin = `https://${store}.akcneletaky.sk`;
  const http = new Fetcher(origin, 2000);
  const products: RawProduct[] = [];
  let pages = 1;
  for (let page = 1; page <= Math.min(pages, MAX_PAGES); page++) {
    const path = page === 1 ? '/akcie/' : `/akcie/strana/${page}/`;
    const result = parseListing(await http.get(path), store, origin + path);
    if (page === 1) pages = result.lastPage;
    products.push(...result.products);
    log(`${store} (akcneletaky.sk) ${path}: ${result.products.length} položiek`);
    if (!result.products.length) break;
  }
  return products;
}
