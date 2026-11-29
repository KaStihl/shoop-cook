import { eq } from 'drizzle-orm';
import { db, schema } from '@/db';
import type { DealRow, HistoryRow } from './price-trend';
import type { Store } from './types';

/** Every product with its recorded prices, as the deals board and the static export read them. */
export function dealRows(): DealRow[] {
  const p = schema.products;
  const history = new Map<number, HistoryRow[]>();
  for (const h of db.select().from(schema.priceHistory).all()) {
    const list = history.get(h.productId) ?? [];
    list.push(h.cardPrice === null ? [h.recordedAt.slice(0, 10), h.price, h.dealPrice] : [h.recordedAt.slice(0, 10), h.price, h.dealPrice, h.cardPrice]);
    history.set(h.productId, list);
  }
  return db.select({
    id: p.id, store: p.store, name: p.name, brand: p.brand, packText: p.packText, price: p.price, dealPrice: p.dealPrice, cardPrice: p.cardPrice, unitPrice: p.unitPrice,
    validFrom: p.validFrom, validTo: p.validTo, category: p.category, image: p.image, sourceUrl: p.sourceUrl, ingredient: schema.ingredients.name,
  }).from(p).leftJoin(schema.ingredients, eq(p.ingredientId, schema.ingredients.id)).all()
    .map((row) => ({ ...row, store: row.store as Store, mapped: row.ingredient !== null, history: history.get(row.id) ?? [] }));
}
