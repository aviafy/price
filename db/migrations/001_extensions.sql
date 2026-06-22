-- 001: Enable required PostgreSQL extensions
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pg_trgm";
CREATE EXTENSION IF NOT EXISTS "fuzzystrmatch";
CREATE EXTENSION IF NOT EXISTS "ltree";
CREATE EXTENSION IF NOT EXISTS "vector";

-- Custom enum types used across the schema
CREATE TYPE product_status AS ENUM ('active', 'merged', 'draft');
CREATE TYPE match_status AS ENUM ('auto', 'review', 'manual', 'unmatched');
CREATE TYPE review_status AS ENUM ('pending', 'approved', 'rejected');
CREATE TYPE promo_type AS ENUM ('pct', 'fixed', 'bundle');
CREATE TYPE size_unit AS ENUM ('ml', 'l', 'g', 'kg', 'pcs');
