-- Gemini migration: embeddings move from OpenAI text-embedding-3-small (1536)
-- to gemini-embedding-001 truncated to 768 dimensions.
--
-- THIS MIGRATION DISCARDS EVERY STORED VECTOR.
--
-- That is not avoidable and not a shortcut. Embeddings from different model
-- families are not comparable: keeping the old rows and querying them with a
-- Gemini vector does not error, it returns confidently wrong neighbours, which
-- is a far worse failure than an empty index. Deleting them makes the gap
-- explicit and recoverable.
--
-- The source rows (notes, files, memories) are untouched — only the derived
-- vectors go. Re-populate with:
--
--     pnpm --filter @mindos/database reembed
--
-- Until that finishes, semantic search and long-term memory retrieval return
-- nothing. Both callers degrade rather than fail (see ContextBuilderService),
-- so the assistant keeps working with reduced recall.

-- The HNSW index is tied to the column's dimensionality; it must go first and
-- be rebuilt afterwards.
DROP INDEX IF EXISTS embeddings_embedding_hnsw_idx;

-- Truncate rather than ALTER: pgvector cannot change the dimension of a column
-- containing rows, and every row is invalid by definition.
TRUNCATE TABLE embeddings;

ALTER TABLE embeddings
  ALTER COLUMN embedding TYPE vector(768);

-- Rebuild the ANN index at the new width. Cheap here precisely because the
-- table is empty; building it after the backfill would take far longer.
CREATE INDEX IF NOT EXISTS embeddings_embedding_hnsw_idx
  ON embeddings
  USING hnsw (embedding vector_cosine_ops)
  WITH (m = 16, ef_construction = 64);
