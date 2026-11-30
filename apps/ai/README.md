# MindOS AI service

FastAPI service for embeddings, RAG (pgvector), and streaming chat completions.
Called only by the NestJS API over an internal-token-protected boundary.

## Run (dev)

```bash
cd apps/ai
python -m venv .venv && source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -e ".[dev]"

# Env (or export from the repo root .env):
export DATABASE_URL="postgresql://mindos:mindos_dev_password@localhost:5432/mindos"
export OPENAI_API_KEY="sk-..."
export INTERNAL_SERVICE_TOKEN="replace_me_internal_token"

uvicorn app.main:app --reload --port 8000
```

## Endpoints

| Method | Path      | Purpose                                   |
|--------|-----------|-------------------------------------------|
| GET    | `/health` | Liveness + DB check (public)              |
| POST   | `/ingest` | Chunk → embed → upsert into `embeddings`  |
| POST   | `/search` | Cosine KNN retrieval, user-scoped         |
| POST   | `/chat`   | Streaming completion (NDJSON `{token}`)   |

All non-health endpoints require the `x-internal-token` header.
