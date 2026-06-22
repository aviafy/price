-- 005: Recipe and ingredient abstraction layer

CREATE TABLE ingredients (
    id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name_en     TEXT NOT NULL,
    name_ka     TEXT,
    category    TEXT,
    base_unit   size_unit NOT NULL DEFAULT 'g',
    embedding   vector(1024),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_ingredients_name_en ON ingredients (name_en);
CREATE INDEX idx_ingredients_name_ka ON ingredients (name_ka);
CREATE INDEX idx_ingredients_embedding ON ingredients
    USING hnsw (embedding vector_cosine_ops) WITH (m = 16, ef_construction = 64);

CREATE TABLE master_product_ingredients (
    master_product_id   UUID NOT NULL REFERENCES master_products(id) ON DELETE CASCADE,
    ingredient_id       UUID NOT NULL REFERENCES ingredients(id) ON DELETE CASCADE,
    yield_quantity      NUMERIC NOT NULL,
    yield_unit          size_unit NOT NULL,
    PRIMARY KEY (master_product_id, ingredient_id)
);

CREATE INDEX idx_mpi_ingredient ON master_product_ingredients (ingredient_id);

CREATE TABLE recipes (
    id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    title           TEXT NOT NULL,
    servings        INTEGER NOT NULL DEFAULT 4,
    instructions    TEXT,
    source_url      TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER trg_recipes_updated
    BEFORE UPDATE ON recipes
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER trg_ingredients_updated
    BEFORE UPDATE ON ingredients
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE recipe_ingredients (
    id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    recipe_id       UUID NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
    ingredient_id   UUID NOT NULL REFERENCES ingredients(id) ON DELETE CASCADE,
    quantity        NUMERIC NOT NULL,
    unit            size_unit NOT NULL,
    is_optional     BOOLEAN NOT NULL DEFAULT FALSE,
    UNIQUE (recipe_id, ingredient_id)
);

CREATE INDEX idx_recipe_ingredients_recipe ON recipe_ingredients (recipe_id);
CREATE INDEX idx_recipe_ingredients_ingredient ON recipe_ingredients (ingredient_id);

-- Seed common ingredients
INSERT INTO ingredients (name_en, name_ka, category, base_unit) VALUES
    ('Milk', 'რძე', 'dairy', 'ml'),
    ('Tomato', 'პომიდორი', 'vegetables', 'g'),
    ('Onion', 'ხახვი', 'vegetables', 'g'),
    ('Potato', 'კარტოფილი', 'vegetables', 'g'),
    ('Egg', 'კვერცხი', 'dairy', 'pcs'),
    ('Flour', 'ფქვილი', 'food', 'g'),
    ('Butter', 'კარაქი', 'dairy', 'g'),
    ('Sugar', 'შაქარი', 'food', 'g'),
    ('Salt', 'მარილი', 'food', 'g'),
    ('Chicken breast', 'ქათმის ფილე', 'meat', 'g');
