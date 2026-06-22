-- 003: Core MDM tables — master_products and market_listings

CREATE TABLE master_products (
    id                  UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    canonical_name_en   TEXT NOT NULL,
    canonical_name_ka   TEXT,
    brand_id            UUID REFERENCES brands(id) ON DELETE SET NULL,
    category_id         UUID REFERENCES categories(id) ON DELETE SET NULL,
    size_value          NUMERIC,
    size_unit           size_unit,
    package_type        TEXT,
    units_in_pack       INTEGER DEFAULT 1,
    attributes          JSONB NOT NULL DEFAULT '{}',
    gtin                TEXT[] NOT NULL DEFAULT '{}',
    match_key           TEXT,
    search_tsv          TSVECTOR GENERATED ALWAYS AS (
        to_tsvector('simple',
            coalesce(canonical_name_en, '') || ' ' ||
            coalesce(canonical_name_ka, '') || ' ' ||
            coalesce(match_key, '')
        )
    ) STORED,
    embedding           vector(1024),
    status              product_status NOT NULL DEFAULT 'draft',
    merged_into_id      UUID REFERENCES master_products(id) ON DELETE SET NULL,
    image_url           TEXT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_master_products_brand ON master_products (brand_id);
CREATE INDEX idx_master_products_category ON master_products (category_id);
CREATE INDEX idx_master_products_status ON master_products (status);
CREATE UNIQUE INDEX idx_master_products_match_key ON master_products (match_key)
    WHERE match_key IS NOT NULL AND status != 'merged';
CREATE INDEX idx_master_products_search ON master_products USING GIN (search_tsv);
CREATE INDEX idx_master_products_gtin ON master_products USING GIN (gtin);
CREATE INDEX idx_master_products_embedding ON master_products
    USING hnsw (embedding vector_cosine_ops) WITH (m = 16, ef_construction = 64);

CREATE TABLE market_listings (
    id                  UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    master_product_id   UUID REFERENCES master_products(id) ON DELETE SET NULL,
    market_id           UUID NOT NULL REFERENCES markets(id) ON DELETE CASCADE,
    store_id            UUID REFERENCES stores(id) ON DELETE SET NULL,
    market_sku          TEXT NOT NULL,
    market_barcode      TEXT,
    product_url         TEXT,
    image_url           TEXT,
    raw_name            TEXT NOT NULL,
    normalized_name     TEXT,
    match_key           TEXT,
    current_price       NUMERIC(12, 2),
    currency            TEXT NOT NULL DEFAULT 'GEL',
    in_stock            BOOLEAN NOT NULL DEFAULT TRUE,
    last_seen_at        TIMESTAMPTZ,
    match_status        match_status NOT NULL DEFAULT 'unmatched',
    match_confidence    NUMERIC(5, 4),
    embedding           vector(1024),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (market_id, market_sku)
);

CREATE INDEX idx_market_listings_master ON market_listings (master_product_id);
CREATE INDEX idx_market_listings_market ON market_listings (market_id);
CREATE INDEX idx_market_listings_store ON market_listings (store_id);
CREATE INDEX idx_market_listings_match_status ON market_listings (match_status);
CREATE INDEX idx_market_listings_match_key ON market_listings (match_key) WHERE match_key IS NOT NULL;
CREATE INDEX idx_market_listings_barcode ON market_listings (market_barcode) WHERE market_barcode IS NOT NULL;
CREATE INDEX idx_market_listings_normalized_trgm ON market_listings
    USING GIN (normalized_name gin_trgm_ops);
CREATE INDEX idx_market_listings_price ON market_listings (current_price) WHERE in_stock = TRUE;
CREATE INDEX idx_market_listings_embedding ON market_listings
    USING hnsw (embedding vector_cosine_ops) WITH (m = 16, ef_construction = 64);

-- Updated_at trigger
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_master_products_updated
    BEFORE UPDATE ON master_products
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER trg_market_listings_updated
    BEFORE UPDATE ON market_listings
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER trg_markets_updated
    BEFORE UPDATE ON markets
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER trg_brands_updated
    BEFORE UPDATE ON brands
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER trg_categories_updated
    BEFORE UPDATE ON categories
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
