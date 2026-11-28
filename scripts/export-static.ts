import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isNotNull } from 'drizzle-orm';
import { db, schema } from '@/db';
import { getFreshness } from '@/lib/catalog';
import { dealRows } from '@/lib/deal-rows';
import type { StaticCatalog, StaticDeal } from '@/lib/static-backend';

// Usage: npm run export   (writes public/data/*.json and a database snapshot for the static GitHub Pages build)
const dir = join(process.cwd(), 'public', 'data');
mkdirSync(dir, { recursive: true });
const p = schema.products;

const catalog: StaticCatalog = {
  generatedAt: new Date().toISOString(),
  freshness: getFreshness(),
  ingredients: db.select().from(schema.ingredients).all().map((row) => ({
    id: row.id, name: row.name, category: row.category, role: row.role, diet: row.diet, allergens: row.allergens, lactoseFree: row.lactoseFree,
    glutenFree: row.glutenFree, kcal: row.kcal, protein: row.protein, carbs: row.carbs, fat: row.fat, baselinePrice: row.baselinePrice,
    baselinePack: row.baselinePack, pieceGrams: row.pieceGrams,
  })),
  products: db.select({
    store: p.store, name: p.name, packQty: p.packQty, packUnit: p.packUnit, loose: p.loose, price: p.price, dealPrice: p.dealPrice,
    validFrom: p.validFrom, validTo: p.validTo, ingredientId: p.ingredientId,
  }).from(p).where(isNotNull(p.ingredientId)).all(),
  // Likes and bans are personal, so the published library carries none.
  recipes: db.select().from(schema.recipes).all().map((row) => ({
    id: row.id, name: row.name, kind: row.kind, ingredients: row.ingredients, steps: row.steps, prepMinutes: row.prepMinutes, tags: row.tags, source: row.source, feedback: 0,
  })),
};

// Every product with its price history; expired offers are skipped, the board shows only what is on sale now.
const day = new Date().toISOString().slice(0, 10);
const deals: StaticDeal[] = dealRows().filter((row) => !row.validTo || row.validTo >= day);

writeFileSync(join(dir, 'catalog.json'), JSON.stringify(catalog));
writeFileSync(join(dir, 'deals.json'), JSON.stringify(deals));
// The published database copy is what the next scheduled run starts from, so recipes and mappings survive between runs.
const snapshot = join(dir, 'jedlokos.db');
rmSync(snapshot, { force: true });
db.run(`VACUUM INTO '${snapshot.replace(/\\/g, '/').replace(/'/g, "''")}'`);
console.log(`Export: ${catalog.ingredients.length} surovín, ${catalog.products.length} zaradených produktov, ${catalog.recipes.length} receptov, ${deals.length} položiek ponuky.`);
