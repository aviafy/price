import { randomUUID } from 'node:crypto';
import { pool, withTransaction } from '../src/db/pool.js';
import { productMatcher } from '../src/matcher/index.js';
import { buildMatchKey } from '../src/normalizer/index.js';

async function seed() {
  console.log('Seeding demo data...');

  const { rows: markets } = await pool.query<{ id: string; slug: string }>(
    `SELECT id, slug FROM markets`
  );
  const marketMap = Object.fromEntries(markets.map((m) => [m.slug, m.id]));

  const { rows: brands } = await pool.query<{ id: string; canonical_name: string }>(
    `SELECT id, canonical_name FROM brands WHERE canonical_name = 'Coca-Cola'`
  );
  const cocaColaBrandId = brands[0]?.id;

  const { rows: categories } = await pool.query<{ id: string; slug: string }>(
    `SELECT id, slug FROM categories WHERE slug = 'soft-drinks'`
  );
  const softDrinksCategoryId = categories[0]?.id;

  const matchKey = buildMatchKey('Coca-Cola', 'coca cola', 1000, 'ml');

  const { rows: masterRows } = await pool.query<{ id: string }>(
    `INSERT INTO master_products (
       canonical_name_en, canonical_name_ka, brand_id, category_id,
       size_value, size_unit, package_type, gtin, match_key, status
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'active')
     ON CONFLICT (match_key) WHERE match_key IS NOT NULL AND status != 'merged'
     DO UPDATE SET updated_at = NOW()
     RETURNING id`,
    [
      'Coca-Cola 1L',
      'კოკა-კოლა 1ლ',
      cocaColaBrandId,
      softDrinksCategoryId,
      1000,
      'ml',
      'PET bottle',
      ['5449000000996'],
      matchKey,
    ]
  );

  const masterId = masterRows[0]?.id;

  if (!masterId) {
    throw new Error('Failed to create or find master product');
  }

  console.log(`Master product: ${masterId}`);

  const scrapeItems = [
    { market: 'spar', sku: 'SPAR-CC-1L', name: 'კოკა-კოლა 1ლ', price: 2.49, barcode: '5449000000996', url: 'https://sparonline.ge/coca-cola-1l' },
    { market: 'magnit', sku: 'MAG-CC-1L', name: 'Coca-Cola 1L Pet', price: 2.39, barcode: '5449000000996', url: 'https://magniti.ge/coca-cola-1l-pet' },
    { market: 'ori-nabiji', sku: 'ON-CC-1L', name: 'coca cola 1l', price: 2.59, url: 'https://orinabiji.ge/coca-cola' },
    { market: 'carrefour', sku: 'CF-CC-1L', name: 'Coca Cola 1 L', price: 2.45, barcode: '5449000000996' },
    { market: 'agrohub', sku: 'AH-CC-1L', name: 'კოკა კოლა 1 ლიტრი', price: 2.55 },
  ];

  const batchId = randomUUID();

  await withTransaction(async (client) => {
    for (const item of scrapeItems) {
      const marketId = marketMap[item.market];
      if (!marketId) continue;

      await client.query(
        `INSERT INTO scraped_items_raw (market_id, scrape_batch_id, raw_payload)
         VALUES ($1, $2, $3)`,
        [marketId, batchId, JSON.stringify({
          sku: item.sku,
          name: item.name,
          price: item.price,
          barcode: item.barcode,
          url: item.url,
          in_stock: true,
        })]
      );
    }

    const processed = await productMatcher.processRawScrapeBatch(client, batchId);
    console.log(`Processed ${processed} scraped items`);

    for (const item of scrapeItems) {
      const marketId = marketMap[item.market];
      if (!marketId) continue;
      await client.query(
        `SELECT record_price_change(ml.id, $3)
         FROM market_listings ml
         WHERE ml.market_id = $1 AND ml.market_sku = $2`,
        [marketId, item.sku, item.price]
      );
    }

    const { rows: milkIngredient } = await client.query<{ id: string }>(
      `SELECT id FROM ingredients WHERE name_en = 'Milk'`
    );
    if (milkIngredient[0]) {
      await client.query(
        `INSERT INTO master_product_ingredients (master_product_id, ingredient_id, yield_quantity, yield_unit)
         VALUES ($1, $2, 1000, 'ml')
         ON CONFLICT DO NOTHING`,
        [masterId, milkIngredient[0].id]
      );
    }

    const { rows: recipeRows } = await client.query<{ id: string }>(
      `INSERT INTO recipes (title, servings, instructions)
       VALUES ('Demo Recipe', 4, 'Mix ingredients and serve.')
       RETURNING id`
    );
    console.log(`Demo recipe: ${recipeRows[0]?.id}`);
  });

  const { rows: listings } = await pool.query(
    `SELECT m.slug, ml.raw_name, ml.current_price, ml.match_status, mp.canonical_name_en
     FROM market_listings ml
     JOIN markets m ON m.id = ml.market_id
     LEFT JOIN master_products mp ON mp.id = ml.master_product_id
     ORDER BY ml.current_price`
  );

  console.log('\nLinked listings:');
  for (const row of listings) {
    console.log(`  [${row.slug}] ${row.raw_name} → ${row.canonical_name_en} (${row.current_price} GEL, ${row.match_status})`);
  }

  console.log('\nSeed complete.');
}

seed()
  .then(() => pool.end())
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
