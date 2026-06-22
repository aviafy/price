-- 002: Reference / dimension tables

CREATE TABLE markets (
    id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name            TEXT NOT NULL,
    slug            TEXT NOT NULL UNIQUE,
    country         TEXT NOT NULL DEFAULT 'GE',
    currency        TEXT NOT NULL DEFAULT 'GEL',
    logo_url        TEXT,
    website         TEXT,
    scrape_config   JSONB NOT NULL DEFAULT '{}',
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE stores (
    id                  UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    market_id           UUID NOT NULL REFERENCES markets(id) ON DELETE CASCADE,
    external_store_id   TEXT NOT NULL,
    name                TEXT NOT NULL,
    city                TEXT,
    address             TEXT,
    geo                 POINT,
    is_active           BOOLEAN NOT NULL DEFAULT TRUE,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (market_id, external_store_id)
);

CREATE TABLE brands (
    id                  UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    canonical_name      TEXT NOT NULL,
    normalized_name     TEXT NOT NULL,
    aliases             TEXT[] NOT NULL DEFAULT '{}',
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX idx_brands_normalized_name ON brands (normalized_name);

CREATE TABLE categories (
    id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    parent_id   UUID REFERENCES categories(id) ON DELETE SET NULL,
    name_ka     TEXT NOT NULL,
    name_en     TEXT NOT NULL,
    slug        TEXT NOT NULL UNIQUE,
    path        LTREE NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_categories_path ON categories USING GIST (path);
CREATE INDEX idx_categories_parent ON categories (parent_id);

-- Seed Georgian supermarket chains
INSERT INTO markets (name, slug, website) VALUES
    ('Spar', 'spar', 'https://sparonline.ge'),
    ('Magnit', 'magnit', 'https://magniti.ge'),
    ('Ori Nabiji', 'ori-nabiji', 'https://orinabiji.ge'),
    ('Carrefour', 'carrefour', 'https://carrefour.ge'),
    ('Agrohub', 'agrohub', 'https://agrohub.ge');

-- Seed common brands
INSERT INTO brands (canonical_name, normalized_name, aliases) VALUES
    ('Coca-Cola', 'coca cola', ARRAY['კოკა-კოლა', 'coca-cola', 'coke']),
    ('Pepsi', 'pepsi', ARRAY['პეპსი']),
    ('Natakhtari', 'natakhtari', ARRAY['ნატახტარი']),
    ('Sante', 'sante', ARRAY['სანტე']),
    ('Danone', 'danone', ARRAY['დანონე']);

-- Seed top-level categories
INSERT INTO categories (name_ka, name_en, slug, path) VALUES
    ('სასმელები', 'Beverages', 'beverages', 'beverages'),
    ('რძის პროდუქტები', 'Dairy', 'dairy', 'dairy'),
    ('საკვები', 'Food', 'food', 'food'),
    ('პური', 'Bread & Bakery', 'bread-bakery', 'bread_bakery'),
    ('ხორცი', 'Meat', 'meat', 'meat'),
    ('ბოსტნეული', 'Vegetables', 'vegetables', 'vegetables'),
    ('ხილი', 'Fruits', 'fruits', 'fruits');

-- Sub-categories
INSERT INTO categories (parent_id, name_ka, name_en, slug, path)
SELECT c.id, 'გაზიანი სასმელები', 'Soft Drinks', 'soft-drinks', 'beverages.soft_drinks'
FROM categories c WHERE c.slug = 'beverages';

INSERT INTO categories (parent_id, name_ka, name_en, slug, path)
SELECT c.id, 'რძე', 'Milk', 'milk', 'dairy.milk'
FROM categories c WHERE c.slug = 'dairy';
