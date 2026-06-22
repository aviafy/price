import { Router, type Request, type Response } from 'express';
import type { PoolClient } from 'pg';
import { pool, withTransaction } from '../../db/pool.js';
import { productMatcher } from '../../matcher/index.js';
import {
  getCheapestListingPerMaster,
  getListingsForMaster,
  optimizeBasketMultiStore,
  optimizeBasketSingleStore,
  searchProducts,
} from '../../queries/index.js';

function param(value: string | string[]): string {
  return Array.isArray(value) ? value[0] : value;
}

export const reviewRouter = Router();

/** List pending review queue items */
reviewRouter.get('/pending', async (req: Request, res: Response) => {
  try {
    const limit = Math.min(parseInt(req.query.limit as string) || 50, 200);
    const { rows } = await pool.query(
      `SELECT
         mrq.id,
         mrq.listing_id,
         ml.raw_name,
         m.name AS market_name,
         mrq.candidate_master_id,
         mp.canonical_name_en AS candidate_name,
         mrq.score,
         mrq.lexical_score,
         mrq.vector_score,
         mrq.method,
         mrq.status,
         mrq.created_at
       FROM match_review_queue mrq
       JOIN market_listings ml ON ml.id = mrq.listing_id
       JOIN markets m ON m.id = ml.market_id
       JOIN master_products mp ON mp.id = mrq.candidate_master_id
       WHERE mrq.status = 'pending'
       ORDER BY mrq.created_at ASC
       LIMIT $1`,
      [limit]
    );
    res.json({ items: rows, count: rows.length });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Unknown error' });
  }
});

/** Get a single review item with alternative candidates */
reviewRouter.get('/:id', async (req: Request, res: Response) => {
  try {
    const { rows } = await pool.query(
      `SELECT
         mrq.*,
         ml.raw_name,
         ml.normalized_name,
         ml.current_price,
         m.name AS market_name,
         mp.canonical_name_en AS candidate_name
       FROM match_review_queue mrq
       JOIN market_listings ml ON ml.id = mrq.listing_id
       JOIN markets m ON m.id = ml.market_id
       JOIN master_products mp ON mp.id = mrq.candidate_master_id
       WHERE mrq.id = $1`,
      [param(req.params.id)]
    );
    if (rows.length === 0) {
      res.status(404).json({ error: 'Review item not found' });
      return;
    }
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Unknown error' });
  }
});

/** Approve a match — links listing to master and records alias */
reviewRouter.post('/:id/approve', async (req: Request, res: Response) => {
  const reviewer = (req.body.reviewer as string) ?? 'system';
  const notes = req.body.notes as string | undefined;

  try {
    await withTransaction(async (client: PoolClient) => {
      const { rows } = await client.query<{
        listing_id: string;
        candidate_master_id: string;
        score: number;
        method: string;
        raw_name: string;
        normalized_name: string;
        market_id: string;
      }>(
        `SELECT mrq.listing_id, mrq.candidate_master_id, mrq.score, mrq.method,
                ml.raw_name, ml.normalized_name, ml.market_id
         FROM match_review_queue mrq
         JOIN market_listings ml ON ml.id = mrq.listing_id
         WHERE mrq.id = $1 AND mrq.status = 'pending'`,
        [param(req.params.id)]
      );

      if (rows.length === 0) {
        throw new Error('Review item not found or already decided');
      }

      const item = rows[0];
      await productMatcher.linkListing(
        client,
        item.listing_id,
        item.candidate_master_id,
        item.score,
        item.method,
        'manual'
      );
      await productMatcher.recordAlias(
        client,
        item.candidate_master_id,
        item.raw_name,
        item.normalized_name,
        item.market_id
      );
      await client.query(
        `UPDATE match_review_queue SET
           status = 'approved', reviewer = $2, decided_at = NOW(), notes = $3
         WHERE id = $1`,
        [param(req.params.id), reviewer, notes ?? null]
      );
      await client.query(
        `UPDATE master_products SET status = 'active'
         WHERE id = $1 AND status = 'draft'`,
        [item.candidate_master_id]
      );
    });
    res.json({ success: true, action: 'approved' });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    const status = message.includes('not found') ? 404 : 500;
    res.status(status).json({ error: message });
  }
});

/** Reject a match — optionally create draft master */
reviewRouter.post('/:id/reject', async (req: Request, res: Response) => {
  const reviewer = (req.body.reviewer as string) ?? 'system';
  const notes = req.body.notes as string | undefined;
  const createDraft = req.body.create_draft !== false;

  try {
    await withTransaction(async (client: PoolClient) => {
      const { rows } = await client.query<{
        listing_id: string;
        raw_name: string;
        normalized_name: string;
        match_key: string;
        brand_id: string | null;
        market_id: string;
      }>(
        `SELECT ml.id AS listing_id, ml.raw_name, ml.normalized_name, ml.match_key,
                mp.brand_id, ml.market_id
         FROM match_review_queue mrq
         JOIN market_listings ml ON ml.id = mrq.listing_id
         LEFT JOIN master_products mp ON mp.id = ml.master_product_id
         WHERE mrq.id = $1 AND mrq.status = 'pending'`,
        [param(req.params.id)]
      );

      if (rows.length === 0) {
        throw new Error('Review item not found or already decided');
      }

      const item = rows[0];

      if (createDraft) {
        const { rows: draftRows } = await client.query<{ id: string }>(
          `INSERT INTO master_products (canonical_name_en, brand_id, match_key, status)
           VALUES ($1, $2, $3, 'draft')
           RETURNING id`,
          [item.normalized_name, item.brand_id, item.match_key]
        );
        await productMatcher.linkListing(
          client,
          item.listing_id,
          draftRows[0].id,
          0,
          'manual_reject',
          'manual'
        );
      } else {
        await client.query(
          `UPDATE market_listings SET master_product_id = NULL, match_status = 'unmatched' WHERE id = $1`,
          [item.listing_id]
        );
      }

      await client.query(
        `UPDATE match_review_queue SET
           status = 'rejected', reviewer = $2, decided_at = NOW(), notes = $3
         WHERE id = $1`,
        [param(req.params.id), reviewer, notes ?? null]
      );
    });
    res.json({ success: true, action: 'rejected' });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    const status = message.includes('not found') ? 404 : 500;
    res.status(status).json({ error: message });
  }
});

export const productsRouter = Router();

productsRouter.get('/cheapest', async (req: Request, res: Response) => {
  try {
    const client = await pool.connect();
    try {
      const ids = req.query.ids
        ? (req.query.ids as string).split(',')
        : undefined;
      const rows = await getCheapestListingPerMaster(client, ids);
      res.json({ products: rows });
    } finally {
      client.release();
    }
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Unknown error' });
  }
});

productsRouter.get('/search', async (req: Request, res: Response) => {
  try {
    const q = req.query.q as string;
    if (!q) {
      res.status(400).json({ error: 'Query parameter q is required' });
      return;
    }
    const client = await pool.connect();
    try {
      const rows = await searchProducts(client, q);
      res.json({ results: rows });
    } finally {
      client.release();
    }
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Unknown error' });
  }
});

productsRouter.get('/:masterId/listings', async (req: Request, res: Response) => {
  try {
    const client = await pool.connect();
    try {
      const rows = await getListingsForMaster(client, param(req.params.masterId));
      res.json({ listings: rows });
    } finally {
      client.release();
    }
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Unknown error' });
  }
});

export const recipesRouter = Router();

recipesRouter.get('/:recipeId/basket', async (req: Request, res: Response) => {
  try {
    const mode = (req.query.mode as string) ?? 'multi_store';
    const recipeId = param(req.params.recipeId);
    const client = await pool.connect();
    try {
      const result =
        mode === 'single_store'
          ? await optimizeBasketSingleStore(client, recipeId)
          : await optimizeBasketMultiStore(client, recipeId);
      res.json(result);
    } finally {
      client.release();
    }
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Unknown error' });
  }
});

export const ingestRouter = Router();

ingestRouter.post('/scrape', async (req: Request, res: Response) => {
  try {
    const { market_id, items, batch_id } = req.body as {
      market_id: string;
      items: Array<{ sku: string; name: string; price?: number; barcode?: string; url?: string; in_stock?: boolean }>;
      batch_id?: string;
    };

    if (!market_id || !Array.isArray(items)) {
      res.status(400).json({ error: 'market_id and items[] are required' });
      return;
    }

    const scrapeBatchId = batch_id ?? crypto.randomUUID();

    await withTransaction(async (client: PoolClient) => {
      for (const item of items) {
        await client.query(
          `INSERT INTO scraped_items_raw (market_id, scrape_batch_id, raw_payload)
           VALUES ($1, $2, $3)`,
          [market_id, scrapeBatchId, JSON.stringify(item)]
        );
      }
      const processed = await productMatcher.processRawScrapeBatch(client, scrapeBatchId);
      res.json({ batch_id: scrapeBatchId, ingested: items.length, processed });
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Unknown error' });
  }
});
