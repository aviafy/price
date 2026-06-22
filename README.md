# Cheep MDM — Georgian Grocery Master Data Management

Production-ready Master Data Management platform for comparing grocery prices across Georgian supermarket chains (Spar, Magnit, Ori Nabiji, Carrefour, Agrohub) and optimizing recipe baskets.

## Architecture

- **PostgreSQL 16** with `pgvector`, `pg_trgm`, `fuzzystrmatch`, `ltree`
- **Master Product ↔ Market Listing** model with tiered matching pipeline
- **Express API** for price comparison, basket optimization, and human review queue

## Quick Start

### 1. Start infrastructure

```bash
cp .env.example .env
docker compose up -d
```

PostgreSQL runs on `localhost:5432`. Migrations auto-apply on first boot via `docker-entrypoint-initdb.d`.

### 2. Install dependencies

```bash
npm install
```

### 3. Run migrations (if DB already existed)

```bash
npm run db:migrate
```

### 4. Seed demo data (Coca-Cola across 5 markets)

```bash
npm run db:seed
```

### 5. Start API server

```bash
npm run dev
```

API available at `http://localhost:3000`.

## API Endpoints

| Method | Path | Description |
|--------|------|-------------|
| GET | `/health` | Health check |
| GET | `/api/review/pending` | List pending match review items |
| GET | `/api/review/:id` | Get review item details |
| POST | `/api/review/:id/approve` | Approve a match (links listing → master) |
| POST | `/api/review/:id/reject` | Reject match (optionally create draft master) |
| GET | `/api/products/cheapest` | Cheapest listing per master product |
| GET | `/api/products/:masterId/listings` | All listings for a master product |
| GET | `/api/products/search?q=` | Full-text product search |
| GET | `/api/recipes/:recipeId/basket?mode=multi_store\|single_store` | Optimized recipe basket |
| POST | `/api/ingest/scrape` | Ingest scraped items and run matching |

## Matching Pipeline

1. **Tier 1 — Barcode/GTIN** exact match
2. **Tier 2 — Deterministic key** (brand + name + size)
3. **Tier 2b — Alias** learned from confirmed matches
4. **Tier 3 — Fuzzy trigram** + Jaccard token overlap
5. **Tier 4 — Vector similarity** via pgvector (when embeddings provided)

Confidence thresholds (configurable via `.env`):
- `≥ 0.92` → auto-link
- `≥ 0.75` → human review queue
- `< 0.75` → create draft master product

## Project Structure

```
db/migrations/     SQL schema (001–006)
src/
  db/              Connection pool
  normalizer/      Georgian transliteration, size extraction, brand detection
  matcher/         Tiered matching pipeline + alias learning
  queries/         Price comparison + basket optimization
  api/             Express server + review routes
scripts/seed.ts    Demo data seeder
```

## Tests

```bash
npm test
```

## Environment Variables

See [`.env.example`](.env.example) for all configuration options.
