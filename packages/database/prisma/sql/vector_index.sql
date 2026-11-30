-- Apply AFTER `prisma migrate` creates the embeddings table.
-- Prisma cannot express ANN indexes, so we add them manually. Run once, or
-- fold into a hand-edited migration (`prisma migrate dev --create-only`).

-- HNSW index for cosine similarity (good recall + fast queries).
-- Use ivfflat instead for very large datasets you can afford to warm up.
CREATE INDEX IF NOT EXISTS embeddings_embedding_hnsw_idx
  ON embeddings
  USING hnsw (embedding vector_cosine_ops)
  WITH (m = 16, ef_construction = 64);

-- Trigram index to accelerate hybrid (keyword + vector) search on chunk text.
CREATE INDEX IF NOT EXISTS embeddings_content_trgm_idx
  ON embeddings
  USING gin (content gin_trgm_ops);
