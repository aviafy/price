import type { PoolClient } from 'pg';
import type { BasketItem, BasketResult, CheapestListingRow, SizeUnit } from '../types/index.js';

/** Cheapest in-stock listing per master product across all markets */
export async function getCheapestListingPerMaster(
  client: PoolClient,
  masterProductIds?: string[]
): Promise<CheapestListingRow[]> {
  const params: unknown[] = [];
  let filter = '';
  if (masterProductIds?.length) {
    filter = 'AND mp.id = ANY($1::uuid[])';
    params.push(masterProductIds);
  }

  const { rows } = await client.query<CheapestListingRow>(
    `SELECT DISTINCT ON (mp.id)
       mp.id AS master_product_id,
       mp.canonical_name_en,
       ml.id AS listing_id,
       ml.market_id,
       m.name AS market_name,
       m.slug AS market_slug,
       ml.raw_name,
       ml.current_price,
       ml.product_url,
       ml.in_stock
     FROM master_products mp
     JOIN market_listings ml ON ml.master_product_id = mp.id
     JOIN markets m ON m.id = ml.market_id
     WHERE mp.status = 'active'
       AND ml.in_stock = TRUE
       AND ml.current_price IS NOT NULL
       ${filter}
     ORDER BY mp.id, ml.current_price ASC`,
    params
  );
  return rows;
}

/** All listings for a master product sorted by price */
export async function getListingsForMaster(
  client: PoolClient,
  masterProductId: string
) {
  const { rows } = await client.query(
    `SELECT ml.*, m.name AS market_name, m.slug AS market_slug
     FROM market_listings ml
     JOIN markets m ON m.id = ml.market_id
     WHERE ml.master_product_id = $1 AND ml.in_stock = TRUE
     ORDER BY ml.current_price ASC NULLS LAST`,
    [masterProductId]
  );
  return rows;
}

/** Price history for a listing over N days */
export async function getPriceHistory(
  client: PoolClient,
  listingId: string,
  days = 30
) {
  const { rows } = await client.query(
    `SELECT observed_at, price, previous_price, is_promo, promo_price, in_stock
     FROM price_history
     WHERE listing_id = $1 AND observed_at >= NOW() - ($2 || ' days')::INTERVAL
     ORDER BY observed_at ASC`,
    [listingId, days]
  );
  return rows;
}

/** Lowest price in last N days for a listing */
export async function getLowestPriceInPeriod(
  client: PoolClient,
  listingId: string,
  days = 30
): Promise<number | null> {
  const { rows } = await client.query<{ min_price: number | null }>(
    `SELECT MIN(price) AS min_price
     FROM price_history
     WHERE listing_id = $1 AND observed_at >= NOW() - ($2 || ' days')::INTERVAL`,
    [listingId, days]
  );
  return rows[0]?.min_price ?? null;
}

function unitToBase(value: number, unit: SizeUnit): number {
  switch (unit) {
    case 'l': return value * 1000;
    case 'kg': return value * 1000;
    default: return value;
  }
}

function packagesNeeded(requiredQty: number, requiredUnit: SizeUnit, yieldQty: number, yieldUnit: SizeUnit): number {
  const requiredBase = unitToBase(requiredQty, requiredUnit);
  const yieldBase = unitToBase(yieldQty, yieldUnit);
  if (yieldBase <= 0) return 1;
  return Math.ceil(requiredBase / yieldBase);
}

interface IngredientRequirement {
  ingredient_id: string;
  ingredient_name: string;
  quantity: number;
  unit: SizeUnit;
}

async function getRecipeIngredients(
  client: PoolClient,
  recipeId: string
): Promise<IngredientRequirement[]> {
  const { rows } = await client.query<IngredientRequirement>(
    `SELECT ri.ingredient_id, i.name_en AS ingredient_name, ri.quantity, ri.unit
     FROM recipe_ingredients ri
     JOIN ingredients i ON i.id = ri.ingredient_id
     WHERE ri.recipe_id = $1 AND ri.is_optional = FALSE`,
    [recipeId]
  );
  return rows;
}

async function findCheapestListingForIngredient(
  client: PoolClient,
  ingredientId: string,
  requiredQty: number,
  requiredUnit: SizeUnit,
  marketId?: string
): Promise<BasketItem | null> {
  const marketFilter = marketId ? 'AND ml.market_id = $4' : '';
  const params: unknown[] = [ingredientId, requiredQty, requiredUnit];
  if (marketId) params.push(marketId);

  const { rows } = await client.query<{
    ingredient_id: string;
    ingredient_name: string;
    master_product_id: string;
    product_name: string;
    listing_id: string;
    market_id: string;
    market_name: string;
    market_slug: string;
    unit_price: number;
    yield_quantity: number;
    yield_unit: SizeUnit;
  }>(
    `SELECT
       i.id AS ingredient_id,
       i.name_en AS ingredient_name,
       mp.id AS master_product_id,
       mp.canonical_name_en AS product_name,
       ml.id AS listing_id,
       ml.market_id,
       m.name AS market_name,
       m.slug AS market_slug,
       ml.current_price AS unit_price,
       mpi.yield_quantity,
       mpi.yield_unit
     FROM master_product_ingredients mpi
     JOIN master_products mp ON mp.id = mpi.master_product_id AND mp.status = 'active'
     JOIN ingredients i ON i.id = mpi.ingredient_id
     JOIN market_listings ml ON ml.master_product_id = mp.id AND ml.in_stock = TRUE
     JOIN markets m ON m.id = ml.market_id
     WHERE mpi.ingredient_id = $1
       AND ml.current_price IS NOT NULL
       ${marketFilter}
     ORDER BY ml.current_price ASC`,
    params
  );

  if (rows.length === 0) return null;

  const best = rows[0];
  const needed = packagesNeeded(requiredQty, requiredUnit, best.yield_quantity, best.yield_unit);

  return {
    ingredient_id: best.ingredient_id,
    ingredient_name: best.ingredient_name,
    required_quantity: requiredQty,
    required_unit: requiredUnit,
    master_product_id: best.master_product_id,
    product_name: best.product_name,
    listing_id: best.listing_id,
    market_id: best.market_id,
    market_name: best.market_name,
    market_slug: best.market_slug,
    unit_price: best.unit_price,
    packages_needed: needed,
    line_total: best.unit_price * needed,
  };
}

/** Multi-store: absolute cheapest product per ingredient (may span chains) */
export async function optimizeBasketMultiStore(
  client: PoolClient,
  recipeId: string
): Promise<BasketResult> {
  const ingredients = await getRecipeIngredients(client, recipeId);
  const items: BasketItem[] = [];

  for (const ing of ingredients) {
    const item = await findCheapestListingForIngredient(
      client,
      ing.ingredient_id,
      ing.quantity,
      ing.unit
    );
    if (item) items.push(item);
  }

  const storeIds = new Set(items.map((i) => i.market_id));
  return {
    mode: 'multi_store',
    items,
    total: items.reduce((sum, i) => sum + i.line_total, 0),
    store_count: storeIds.size,
  };
}

/** Single-store: cheapest total basket at one market */
export async function optimizeBasketSingleStore(
  client: PoolClient,
  recipeId: string
): Promise<BasketResult> {
  const ingredients = await getRecipeIngredients(client, recipeId);

  const { rows: markets } = await client.query<{ id: string; name: string }>(
    `SELECT id, name FROM markets WHERE is_active = TRUE`
  );

  let best: BasketResult | null = null;

  for (const market of markets) {
    const items: BasketItem[] = [];
    for (const ing of ingredients) {
      const item = await findCheapestListingForIngredient(
        client,
        ing.ingredient_id,
        ing.quantity,
        ing.unit,
        market.id
      );
      if (item) items.push(item);
    }

    if (items.length < ingredients.length) continue;

    const total = items.reduce((sum, i) => sum + i.line_total, 0);
    if (!best || total < best.total) {
      best = { mode: 'single_store', items, total, store_count: 1 };
    }
  }

  return best ?? { mode: 'single_store', items: [], total: 0, store_count: 0 };
}

export async function searchProducts(
  client: PoolClient,
  query: string,
  limit = 20
) {
  const { rows } = await client.query(
    `SELECT mp.id, mp.canonical_name_en, mp.canonical_name_ka,
            ts_rank(mp.search_tsv, plainto_tsquery('simple', $1)) AS rank
     FROM master_products mp
     WHERE mp.status = 'active'
       AND mp.search_tsv @@ plainto_tsquery('simple', $1)
     ORDER BY rank DESC
     LIMIT $2`,
    [query, limit]
  );
  return rows;
}
