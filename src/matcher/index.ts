import type { PoolClient } from 'pg';
import type { Brand, MatchCandidate, MatchResult, NormalizedProduct } from '../types/index.js';
import { normalizeScrapedItem } from '../normalizer/index.js';
import { sizesCompatible } from '../normalizer/size.js';
import { jaccardSimilarity, tokenize } from '../normalizer/text.js';
import type { ScrapedItemPayload } from '../types/index.js';

const AUTO_THRESHOLD = parseFloat(process.env.MATCH_AUTO_THRESHOLD ?? '0.92');
const REVIEW_THRESHOLD = parseFloat(process.env.MATCH_REVIEW_THRESHOLD ?? '0.75');

export interface MatcherConfig {
  autoThreshold?: number;
  reviewThreshold?: number;
}

export class ProductMatcher {
  private autoThreshold: number;
  private reviewThreshold: number;

  constructor(config: MatcherConfig = {}) {
    this.autoThreshold = config.autoThreshold ?? AUTO_THRESHOLD;
    this.reviewThreshold = config.reviewThreshold ?? REVIEW_THRESHOLD;
  }

  async loadBrands(client: PoolClient): Promise<Brand[]> {
    const { rows } = await client.query<Brand>('SELECT * FROM brands ORDER BY canonical_name');
    return rows;
  }

  /** Tier 1: Barcode / GTIN exact match */
  async matchByBarcode(
    client: PoolClient,
    barcode: string
  ): Promise<MatchCandidate | null> {
    const { rows } = await client.query<{ id: string; canonical_name_en: string }>(
      `SELECT id, canonical_name_en FROM master_products
       WHERE status = 'active' AND $1 = ANY(gtin)
       LIMIT 1`,
      [barcode]
    );
    if (rows.length === 0) return null;
    return {
      masterProductId: rows[0].id,
      canonicalName: rows[0].canonical_name_en,
      score: 1.0,
      lexicalScore: 1.0,
      vectorScore: 1.0,
      method: 'barcode',
    };
  }

  /** Tier 2: Deterministic match key */
  async matchByKey(
    client: PoolClient,
    matchKey: string
  ): Promise<MatchCandidate | null> {
    const { rows } = await client.query<{ id: string; canonical_name_en: string }>(
      `SELECT id, canonical_name_en FROM master_products
       WHERE status = 'active' AND match_key = $1
       LIMIT 1`,
      [matchKey]
    );
    if (rows.length === 0) return null;
    return {
      masterProductId: rows[0].id,
      canonicalName: rows[0].canonical_name_en,
      score: 0.98,
      lexicalScore: 0.98,
      vectorScore: 0.98,
      method: 'deterministic_key',
    };
  }

  /** Tier 2b: Alias exact match */
  async matchByAlias(
    client: PoolClient,
    normalizedName: string
  ): Promise<MatchCandidate | null> {
    const { rows } = await client.query<{ master_product_id: string; canonical_name_en: string }>(
      `SELECT pa.master_product_id, mp.canonical_name_en
       FROM product_aliases pa
       JOIN master_products mp ON mp.id = pa.master_product_id
       WHERE pa.normalized_alias = $1 AND mp.status = 'active'
       LIMIT 1`,
      [normalizedName]
    );
    if (rows.length === 0) return null;
    return {
      masterProductId: rows[0].master_product_id,
      canonicalName: rows[0].canonical_name_en,
      score: 0.96,
      lexicalScore: 0.96,
      vectorScore: 0.96,
      method: 'alias',
    };
  }

  /** Tier 3: Fuzzy trigram + token overlap */
  async matchByFuzzy(
    client: PoolClient,
    normalized: NormalizedProduct,
    limit = 5
  ): Promise<MatchCandidate[]> {
    const { rows } = await client.query<{
      id: string;
      canonical_name_en: string;
      size_value: number | null;
      size_unit: string | null;
      trgm_score: number;
    }>(
      `SELECT mp.id, mp.canonical_name_en, mp.size_value, mp.size_unit,
              similarity($1, coalesce(mp.match_key, mp.canonical_name_en)) AS trgm_score
       FROM master_products mp
       WHERE mp.status = 'active'
         AND similarity($1, coalesce(mp.normalized_name_en(), mp.canonical_name_en)) > 0.2
       ORDER BY trgm_score DESC
       LIMIT $2`,
      [normalized.normalizedName, limit]
    ).catch(async () => {
      // Fallback if normalized_name_en() doesn't exist — use canonical_name_en
      return client.query<{
        id: string;
        canonical_name_en: string;
        size_value: number | null;
        size_unit: string | null;
        trgm_score: number;
      }>(
        `SELECT mp.id, mp.canonical_name_en, mp.size_value, mp.size_unit,
                similarity($1, mp.canonical_name_en) AS trgm_score
         FROM master_products mp
         WHERE mp.status = 'active'
           AND similarity($1, mp.canonical_name_en) > 0.2
         ORDER BY trgm_score DESC
         LIMIT $2`,
        [normalized.normalizedName, limit]
      );
    });

    const inputTokens = tokenize(normalized.normalizedName);

    return rows
      .filter((r) =>
        sizesCompatible(
          { value: normalized.sizeValue, unit: normalized.sizeUnit },
          { value: r.size_value, unit: r.size_unit as NormalizedProduct['sizeUnit'] }
        )
      )
      .map((r) => {
        const nameTokens = tokenize(r.canonical_name_en);
        const jaccard = jaccardSimilarity(inputTokens, nameTokens);
        const lexicalScore = r.trgm_score * 0.6 + jaccard * 0.4;
        return {
          masterProductId: r.id,
          canonicalName: r.canonical_name_en,
          score: lexicalScore,
          lexicalScore,
          vectorScore: 0,
          method: 'fuzzy_trigram',
        };
      })
      .sort((a, b) => b.score - a.score);
  }

  /** Tier 4: Vector similarity via pgvector */
  async matchByVector(
    client: PoolClient,
    embedding: number[],
    normalized: NormalizedProduct,
    limit = 5
  ): Promise<MatchCandidate[]> {
    if (embedding.length === 0) return [];

    const embeddingStr = `[${embedding.join(',')}]`;
    const { rows } = await client.query<{
      id: string;
      canonical_name_en: string;
      size_value: number | null;
      size_unit: string | null;
      vector_score: number;
    }>(
      `SELECT mp.id, mp.canonical_name_en, mp.size_value, mp.size_unit,
              1 - (mp.embedding <=> $1::vector) AS vector_score
       FROM master_products mp
       WHERE mp.status = 'active' AND mp.embedding IS NOT NULL
       ORDER BY mp.embedding <=> $1::vector
       LIMIT $2`,
      [embeddingStr, limit]
    );

    return rows
      .filter((r) =>
        sizesCompatible(
          { value: normalized.sizeValue, unit: normalized.sizeUnit },
          { value: r.size_value, unit: r.size_unit as NormalizedProduct['sizeUnit'] }
        )
      )
      .map((r) => ({
        masterProductId: r.id,
        canonicalName: r.canonical_name_en,
        score: r.vector_score,
        lexicalScore: 0,
        vectorScore: r.vector_score,
        method: 'vector',
      }));
  }

  combineScores(lexical: number, vector: number): number {
    if (lexical > 0 && vector > 0) return lexical * 0.45 + vector * 0.55;
    if (vector > 0) return vector;
    return lexical;
  }

  async createDraftMaster(
    client: PoolClient,
    normalized: NormalizedProduct,
    categoryId?: string
  ): Promise<string> {
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO master_products (
         canonical_name_en, canonical_name_ka, brand_id, category_id,
         size_value, size_unit, match_key, status
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'draft')
       RETURNING id`,
      [
        normalized.transliteratedName,
        normalized.rawName !== normalized.transliteratedName ? normalized.rawName : null,
        normalized.brandId,
        categoryId ?? null,
        normalized.sizeValue,
        normalized.sizeUnit,
        normalized.matchKey,
      ]
    );
    return rows[0].id;
  }

  async upsertListing(
    client: PoolClient,
    marketId: string,
    item: ScrapedItemPayload,
    normalized: NormalizedProduct
  ): Promise<string> {
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO market_listings (
         market_id, market_sku, market_barcode, product_url, image_url,
         raw_name, normalized_name, match_key, current_price, in_stock, last_seen_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW())
       ON CONFLICT (market_id, market_sku) DO UPDATE SET
         raw_name = EXCLUDED.raw_name,
         normalized_name = EXCLUDED.normalized_name,
         match_key = EXCLUDED.match_key,
         market_barcode = EXCLUDED.market_barcode,
         product_url = EXCLUDED.product_url,
         image_url = EXCLUDED.image_url,
         current_price = EXCLUDED.current_price,
         in_stock = EXCLUDED.in_stock,
         last_seen_at = NOW(),
         updated_at = NOW()
       RETURNING id`,
      [
        marketId,
        item.sku,
        normalized.barcode,
        item.url ?? null,
        item.image_url ?? null,
        normalized.rawName,
        normalized.normalizedName,
        normalized.matchKey,
        item.price ?? null,
        item.in_stock ?? true,
      ]
    );
    return rows[0].id;
  }

  async linkListing(
    client: PoolClient,
    listingId: string,
    masterProductId: string,
    confidence: number,
    method: string,
    status: 'auto' | 'review' | 'manual'
  ): Promise<void> {
    await client.query(
      `UPDATE market_listings SET
         master_product_id = $2,
         match_status = $3,
         match_confidence = $4,
         updated_at = NOW()
       WHERE id = $1`,
      [listingId, masterProductId, status, confidence]
    );
  }

  async enqueueReview(
    client: PoolClient,
    listingId: string,
    candidate: MatchCandidate
  ): Promise<void> {
    await client.query(
      `INSERT INTO match_review_queue (
         listing_id, candidate_master_id, score, lexical_score, vector_score, method
       ) VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        listingId,
        candidate.masterProductId,
        candidate.score,
        candidate.lexicalScore,
        candidate.vectorScore,
        candidate.method,
      ]
    );
    await client.query(
      `UPDATE market_listings SET match_status = 'review' WHERE id = $1`,
      [listingId]
    );
  }

  /** Learning loop: persist confirmed alias for future matching */
  async recordAlias(
    client: PoolClient,
    masterProductId: string,
    rawName: string,
    normalizedName: string,
    marketId: string
  ): Promise<void> {
    await client.query(
      `INSERT INTO product_aliases (master_product_id, alias_text, normalized_alias, source_market_id)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (master_product_id, normalized_alias) DO NOTHING`,
      [masterProductId, rawName, normalizedName, marketId]
    );
  }

  async matchListing(
    client: PoolClient,
    marketId: string,
    item: ScrapedItemPayload,
    embedding?: number[]
  ): Promise<MatchResult> {
    const brands = await this.loadBrands(client);
    const normalized = normalizeScrapedItem(item, brands);
    const listingId = await this.upsertListing(client, marketId, item, normalized);

    // Tier 1: Barcode
    if (normalized.barcode) {
      const barcodeMatch = await this.matchByBarcode(client, normalized.barcode);
      if (barcodeMatch) {
        await this.linkListing(client, listingId, barcodeMatch.masterProductId, 1.0, 'barcode', 'auto');
        await this.recordAlias(client, barcodeMatch.masterProductId, normalized.rawName, normalized.normalizedName, marketId);
        return { action: 'linked', masterProductId: barcodeMatch.masterProductId, confidence: 1.0, method: 'barcode', listingId };
      }
    }

    // Tier 2: Deterministic key
    const keyMatch = await this.matchByKey(client, normalized.matchKey);
    if (keyMatch) {
      await this.linkListing(client, listingId, keyMatch.masterProductId, keyMatch.score, 'deterministic_key', 'auto');
      await this.recordAlias(client, keyMatch.masterProductId, normalized.rawName, normalized.normalizedName, marketId);
      return { action: 'linked', masterProductId: keyMatch.masterProductId, confidence: keyMatch.score, method: 'deterministic_key', listingId };
    }

    // Tier 2b: Alias
    const aliasMatch = await this.matchByAlias(client, normalized.normalizedName);
    if (aliasMatch) {
      await this.linkListing(client, listingId, aliasMatch.masterProductId, aliasMatch.score, 'alias', 'auto');
      await this.recordAlias(client, aliasMatch.masterProductId, normalized.rawName, normalized.normalizedName, marketId);
      return { action: 'linked', masterProductId: aliasMatch.masterProductId, confidence: aliasMatch.score, method: 'alias', listingId };
    }

    // Tier 3 + 4: Fuzzy + Vector
    const fuzzyCandidates = await this.matchByFuzzy(client, normalized);
    const vectorCandidates = embedding?.length
      ? await this.matchByVector(client, embedding, normalized)
      : [];

    const candidateMap = new Map<string, MatchCandidate>();
    for (const c of [...fuzzyCandidates, ...vectorCandidates]) {
      const existing = candidateMap.get(c.masterProductId);
      if (existing) {
        const combined = this.combineScores(
          Math.max(existing.lexicalScore, c.lexicalScore),
          Math.max(existing.vectorScore, c.vectorScore)
        );
        candidateMap.set(c.masterProductId, {
          ...existing,
          lexicalScore: Math.max(existing.lexicalScore, c.lexicalScore),
          vectorScore: Math.max(existing.vectorScore, c.vectorScore),
          score: combined,
          method: 'hybrid',
        });
      } else {
        candidateMap.set(c.masterProductId, {
          ...c,
          score: this.combineScores(c.lexicalScore, c.vectorScore),
          method: c.method === 'vector' && c.lexicalScore > 0 ? 'hybrid' : c.method,
        });
      }
    }

    const ranked = [...candidateMap.values()].sort((a, b) => b.score - a.score);
    const best = ranked[0];

    if (best && best.score >= this.autoThreshold) {
      await this.linkListing(client, listingId, best.masterProductId, best.score, best.method, 'auto');
      await this.recordAlias(client, best.masterProductId, normalized.rawName, normalized.normalizedName, marketId);
      return { action: 'linked', masterProductId: best.masterProductId, confidence: best.score, method: best.method, listingId };
    }

    if (best && best.score >= this.reviewThreshold) {
      await this.enqueueReview(client, listingId, best);
      return { action: 'review', masterProductId: best.masterProductId, confidence: best.score, method: best.method, listingId };
    }

    const draftId = await this.createDraftMaster(client, normalized);
    await this.linkListing(client, listingId, draftId, best?.score ?? 0, 'draft_created', 'manual');
    await this.recordAlias(client, draftId, normalized.rawName, normalized.normalizedName, marketId);
    return { action: 'created_draft', masterProductId: draftId, confidence: best?.score ?? 0, method: 'draft_created', listingId };
  }

  async processRawScrapeBatch(client: PoolClient, batchId: string): Promise<number> {
    const { rows } = await client.query<{ id: string; market_id: string; raw_payload: ScrapedItemPayload }>(
      `SELECT id, market_id, raw_payload FROM scraped_items_raw
       WHERE scrape_batch_id = $1 AND processed = FALSE`,
      [batchId]
    );

    let processed = 0;
    for (const row of rows) {
      try {
        await this.matchListing(client, row.market_id, row.raw_payload);
        await client.query(
          `UPDATE scraped_items_raw SET processed = TRUE, processed_at = NOW() WHERE id = $1`,
          [row.id]
        );
        processed++;
      } catch (err) {
        await client.query(
          `UPDATE scraped_items_raw SET error_message = $2 WHERE id = $1`,
          [row.id, err instanceof Error ? err.message : String(err)]
        );
      }
    }
    return processed;
  }
}

export const productMatcher = new ProductMatcher();
