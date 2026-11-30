-- MindOS Postgres bootstrap.
-- Runs once on first container start (empty data dir).
-- Enables extensions required by the schema; Prisma migrations manage tables.

CREATE EXTENSION IF NOT EXISTS vector;      -- pgvector: embeddings / similarity search
CREATE EXTENSION IF NOT EXISTS pg_trgm;     -- trigram: fuzzy text search
CREATE EXTENSION IF NOT EXISTS "uuid-ossp"; -- uuid generation helpers
