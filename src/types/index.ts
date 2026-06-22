export type ProductStatus = 'active' | 'merged' | 'draft';
export type MatchStatus = 'auto' | 'review' | 'manual' | 'unmatched';
export type ReviewStatus = 'pending' | 'approved' | 'rejected';
export type SizeUnit = 'ml' | 'l' | 'g' | 'kg' | 'pcs';

export interface Market {
  id: string;
  name: string;
  slug: string;
  country: string;
  currency: string;
  logo_url: string | null;
  website: string | null;
  scrape_config: Record<string, unknown>;
  is_active: boolean;
}

export interface Brand {
  id: string;
  canonical_name: string;
  normalized_name: string;
  aliases: string[];
}

export interface Category {
  id: string;
  parent_id: string | null;
  name_ka: string;
  name_en: string;
  slug: string;
  path: string;
}

export interface MasterProduct {
  id: string;
  canonical_name_en: string;
  canonical_name_ka: string | null;
  brand_id: string | null;
  category_id: string | null;
  size_value: number | null;
  size_unit: SizeUnit | null;
  package_type: string | null;
  units_in_pack: number;
  attributes: Record<string, unknown>;
  gtin: string[];
  match_key: string | null;
  status: ProductStatus;
  merged_into_id: string | null;
  image_url: string | null;
}

export interface MarketListing {
  id: string;
  master_product_id: string | null;
  market_id: string;
  store_id: string | null;
  market_sku: string;
  market_barcode: string | null;
  product_url: string | null;
  image_url: string | null;
  raw_name: string;
  normalized_name: string | null;
  match_key: string | null;
  current_price: number | null;
  currency: string;
  in_stock: boolean;
  last_seen_at: Date | null;
  match_status: MatchStatus;
  match_confidence: number | null;
}

export interface ScrapedItemPayload {
  sku: string;
  name: string;
  price?: number;
  barcode?: string;
  url?: string;
  image_url?: string;
  in_stock?: boolean;
  category?: string;
  promo_price?: number;
}

export interface NormalizedProduct {
  rawName: string;
  normalizedName: string;
  transliteratedName: string;
  brandId: string | null;
  brandName: string | null;
  sizeValue: number | null;
  sizeUnit: SizeUnit | null;
  matchKey: string;
  barcode: string | null;
}

export interface MatchCandidate {
  masterProductId: string;
  canonicalName: string;
  score: number;
  lexicalScore: number;
  vectorScore: number;
  method: string;
}

export interface MatchResult {
  action: 'linked' | 'review' | 'created_draft';
  masterProductId: string;
  confidence: number;
  method: string;
  listingId?: string;
}

export interface CheapestListingRow {
  master_product_id: string;
  canonical_name_en: string;
  listing_id: string;
  market_id: string;
  market_name: string;
  market_slug: string;
  raw_name: string;
  current_price: number;
  product_url: string | null;
  in_stock: boolean;
}

export interface BasketItem {
  ingredient_id: string;
  ingredient_name: string;
  required_quantity: number;
  required_unit: SizeUnit;
  master_product_id: string;
  product_name: string;
  listing_id: string;
  market_id: string;
  market_name: string;
  market_slug: string;
  unit_price: number;
  packages_needed: number;
  line_total: number;
}

export interface BasketResult {
  mode: 'multi_store' | 'single_store';
  items: BasketItem[];
  total: number;
  store_count: number;
}

export interface ReviewQueueItem {
  id: string;
  listing_id: string;
  raw_name: string;
  market_name: string;
  candidate_master_id: string;
  candidate_name: string;
  score: number;
  lexical_score: number | null;
  vector_score: number | null;
  method: string;
  status: ReviewStatus;
  created_at: Date;
}
