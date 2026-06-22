-- 004: Price history (range-partitioned) and promotions

CREATE TABLE price_history (
    id              BIGSERIAL,
    listing_id      UUID NOT NULL REFERENCES market_listings(id) ON DELETE CASCADE,
    observed_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    price           NUMERIC(12, 2) NOT NULL,
    previous_price  NUMERIC(12, 2),
    is_promo        BOOLEAN NOT NULL DEFAULT FALSE,
    promo_price     NUMERIC(12, 2),
    in_stock        BOOLEAN NOT NULL DEFAULT TRUE,
    PRIMARY KEY (id, observed_at)
) PARTITION BY RANGE (observed_at);

-- Create monthly partitions for current and next 3 months
CREATE TABLE price_history_2026_06 PARTITION OF price_history
    FOR VALUES FROM ('2026-06-01') TO ('2026-07-01');
CREATE TABLE price_history_2026_07 PARTITION OF price_history
    FOR VALUES FROM ('2026-07-01') TO ('2026-08-01');
CREATE TABLE price_history_2026_08 PARTITION OF price_history
    FOR VALUES FROM ('2026-08-01') TO ('2026-09-01');
CREATE TABLE price_history_2026_09 PARTITION OF price_history
    FOR VALUES FROM ('2026-09-01') TO ('2026-10-01');

CREATE INDEX idx_price_history_listing_time ON price_history (listing_id, observed_at DESC);

CREATE TABLE promotions (
    id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    listing_id      UUID NOT NULL REFERENCES market_listings(id) ON DELETE CASCADE,
    promo_type      promo_type NOT NULL,
    value           NUMERIC(12, 2) NOT NULL,
    starts_at       TIMESTAMPTZ NOT NULL,
    ends_at         TIMESTAMPTZ,
    description     TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_promotions_listing ON promotions (listing_id);
CREATE INDEX idx_promotions_active ON promotions (listing_id, starts_at, ends_at);

-- Function to record price changes and update denormalized current_price
CREATE OR REPLACE FUNCTION record_price_change(
    p_listing_id UUID,
    p_price NUMERIC,
    p_in_stock BOOLEAN DEFAULT TRUE,
    p_is_promo BOOLEAN DEFAULT FALSE,
    p_promo_price NUMERIC DEFAULT NULL
)
RETURNS VOID AS $$
DECLARE
    v_previous NUMERIC;
BEGIN
    SELECT current_price INTO v_previous
    FROM market_listings
    WHERE id = p_listing_id;

    IF v_previous IS DISTINCT FROM p_price OR NOT EXISTS (
        SELECT 1 FROM price_history
        WHERE listing_id = p_listing_id
        ORDER BY observed_at DESC LIMIT 1
    ) THEN
        INSERT INTO price_history (listing_id, price, previous_price, is_promo, promo_price, in_stock)
        VALUES (p_listing_id, p_price, v_previous, p_is_promo, p_promo_price, p_in_stock);
    END IF;

    UPDATE market_listings
    SET current_price = p_price,
        in_stock = p_in_stock,
        last_seen_at = NOW()
    WHERE id = p_listing_id;
END;
$$ LANGUAGE plpgsql;

-- Helper to create future monthly partitions
CREATE OR REPLACE FUNCTION create_price_history_partition(p_year INT, p_month INT)
RETURNS VOID AS $$
DECLARE
    v_start DATE;
    v_end DATE;
    v_name TEXT;
BEGIN
    v_start := make_date(p_year, p_month, 1);
    v_end := v_start + INTERVAL '1 month';
    v_name := format('price_history_%s_%s', p_year, lpad(p_month::TEXT, 2, '0'));

    EXECUTE format(
        'CREATE TABLE IF NOT EXISTS %I PARTITION OF price_history FOR VALUES FROM (%L) TO (%L)',
        v_name, v_start, v_end
    );
END;
$$ LANGUAGE plpgsql;
