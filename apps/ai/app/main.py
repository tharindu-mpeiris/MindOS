"""MindOS AI service — FastAPI entrypoint.

Endpoints (all except /health require the internal service token):
  GET  /health   liveness + db check
  POST /ingest   chunk + embed + upsert content into pgvector
  POST /search   semantic retrieval (cosine KNN), user-scoped
  POST /embed    raw embeddings, for callers that own their own vector store
  POST /chat     streaming chat completion (newline-delimited JSON tokens)

All model access is Gemini. `/embed` exists so the NestJS API can retrieve
long-term memories without duplicating provider credentials or the embedding
model choice — the vector must come from the same model that wrote the rows.
"""
from __future__ import annotations

import json
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI
from fastapi.responses import StreamingResponse

from .config import get_settings
from .db import close_pool, get_pool
from .schemas import (
    ChatRequest,
    EmbedRequest,
    EmbedResponse,
    IngestRequest,
    IngestResponse,
    SearchRequest,
    SearchResponse,
)
from .security import require_internal_token
from .services import gemini_client, rag


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    await get_pool()  # warm the pool + fail fast on bad DATABASE_URL
    yield
    await close_pool()


app = FastAPI(title="MindOS AI", version="0.1.0", lifespan=lifespan)


@app.get("/health")
async def health() -> dict[str, object]:
    ok = True
    try:
        pool = await get_pool()
        async with pool.acquire() as conn:
            await conn.execute("SELECT 1")
    except Exception:  # noqa: BLE001 - report degraded, don't crash the probe
        ok = False
    return {"status": "ok" if ok else "degraded", "db": ok}


@app.post("/ingest", response_model=IngestResponse)
async def ingest(
    req: IngestRequest,
    _: None = Depends(require_internal_token),
) -> IngestResponse:
    count = await rag.ingest(req)
    return IngestResponse(chunks=count)


@app.post("/search", response_model=SearchResponse)
async def search(
    req: SearchRequest,
    _: None = Depends(require_internal_token),
) -> SearchResponse:
    hits = await rag.search(req)
    return SearchResponse(query=req.query, hits=hits)


@app.post("/embed", response_model=EmbedResponse)
async def embed(
    req: EmbedRequest,
    _: None = Depends(require_internal_token),
) -> EmbedResponse:
    settings = get_settings()
    vectors = await gemini_client.embed_batch(req.texts, task_type=req.taskType)
    return EmbedResponse(
        embeddings=vectors, dimensions=settings.gemini_embedding_dim
    )


@app.post("/chat")
async def chat(
    req: ChatRequest,
    _: None = Depends(require_internal_token),
) -> StreamingResponse:
    model = req.model or get_settings().gemini_chat_model

    async def token_stream() -> AsyncIterator[bytes]:
        try:
            async for token in gemini_client.stream_chat(model, req.messages):
                yield (json.dumps({"token": token}) + "\n").encode()
        except Exception as exc:  # noqa: BLE001 - surface as a stream error line
            # The response has already begun, so a non-200 is no longer
            # available; the error travels as a line the client parses.
            yield (json.dumps({"error": str(exc)}) + "\n").encode()

    return StreamingResponse(token_stream(), media_type="application/x-ndjson")
