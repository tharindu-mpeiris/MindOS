-- MindOS Postgres bootstrap.
-- Runs once on first container start (empty data dir).
-- Enables extensions. Tables are managed by MindOs.Backend's Alembic migrations
-- (the `migrate` Compose service), which also create the backend's database.

CREATE EXTENSION IF NOT EXISTS vector;      -- pgvector: embeddings / similarity search
CREATE EXTENSION IF NOT EXISTS pg_trgm;     -- trigram: fuzzy text search
CREATE EXTENSION IF NOT EXISTS "uuid-ossp"; -- uuid generation helpers
