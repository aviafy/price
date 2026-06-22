-- 006: Matching pipeline tables

CREATE TABLE scraped_items_raw (
    id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    market_id       UUID NOT NULL REFERENCES markets(id) ON DELETE CASCADE,
    scrape_batch_id UUID NOT NULL,
    raw_payload     JSONB NOT NULL,
    scraped_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    processed       BOOLEAN NOT NULL DEFAULT FALSE,
    processed_at    TIMESTAMPTZ,
    error_message   TEXT
);

CREATE INDEX idx_scraped_raw_unprocessed ON scraped_items_raw (scraped_at)
    WHERE processed = FALSE;
CREATE INDEX idx_scraped_raw_batch ON scraped_items_raw (scrape_batch_id);
CREATE INDEX idx_scraped_raw_market ON scraped_items_raw (market_id);

CREATE TABLE product_aliases (
    id                  UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    master_product_id   UUID NOT NULL REFERENCES master_products(id) ON DELETE CASCADE,
    alias_text          TEXT NOT NULL,
    normalized_alias    TEXT NOT NULL,
    lang                TEXT NOT NULL DEFAULT 'ka',
    source_market_id    UUID REFERENCES markets(id) ON DELETE SET NULL,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (master_product_id, normalized_alias)
);

CREATE INDEX idx_product_aliases_normalized ON product_aliases
    USING GIN (normalized_alias gin_trgm_ops);
CREATE INDEX idx_product_aliases_master ON product_aliases (master_product_id);

CREATE TABLE match_review_queue (
    id                      UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    listing_id              UUID NOT NULL REFERENCES market_listings(id) ON DELETE CASCADE,
    candidate_master_id     UUID NOT NULL REFERENCES master_products(id) ON DELETE CASCADE,
    score                   NUMERIC(5, 4) NOT NULL,
    lexical_score           NUMERIC(5, 4),
    vector_score            NUMERIC(5, 4),
    method                  TEXT NOT NULL,
    status                  review_status NOT NULL DEFAULT 'pending',
    reviewer                TEXT,
    decided_at              TIMESTAMPTZ,
    notes                   TEXT,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_match_review_pending ON match_review_queue (created_at)
    WHERE status = 'pending';
CREATE INDEX idx_match_review_listing ON match_review_queue (listing_id);

-- Migration tracking table (for programmatic migrations outside docker init)
CREATE TABLE IF NOT EXISTS schema_migrations (
    version     TEXT PRIMARY KEY,
    applied_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO schema_migrations (version) VALUES
    ('001_extensions'),
    ('002_reference_schema'),
    ('003_mdm_schema'),
    ('004_pricing_schema'),
    ('005_recipe_schema'),
    ('006_matching_schema')
ON CONFLICT DO NOTHING;
