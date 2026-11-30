"""RAG: ingest (chunk → embed → upsert) and search (cosine KNN) over pgvector."""
from __future__ import annotations

import json
import uuid

from ..config import get_settings
from ..db import get_pool
from ..schemas import IngestRequest, OwnerType, SearchHit, SearchRequest
from . import gemini_client
from .chunking import chunk_text

# Which relational FK column to populate per owner type (keeps Prisma cascade
# deletes working alongside the polymorphic ownerType/ownerId columns).
_FK_COLUMN: dict[OwnerType, str] = {
    "NOTE": "noteId",
    "FILE": "fileId",
    "MEMORY": "memoryId",
}


async def ingest(req: IngestRequest) -> int:
    """Replace all embeddings for an owner with freshly embedded chunks."""
    settings = get_settings()
    chunks = chunk_text(req.text, settings.rag_chunk_size, settings.rag_chunk_overlap)

    pool = await get_pool()
    async with pool.acquire() as conn, conn.transaction():
        # Idempotent: clear prior chunks for this owner before re-inserting.
        await conn.execute(
            'DELETE FROM embeddings WHERE "userId" = $1'
            ' AND "ownerType" = $2::"EmbeddingOwner" AND "ownerId" = $3',
            req.userId,
            req.ownerType,
            req.ownerId,
        )
        if not chunks:
            return 0

        vectors = await gemini_client.embed_batch(chunks, task_type="RETRIEVAL_DOCUMENT")
        fk_col = _FK_COLUMN[req.ownerType]

        await conn.executemany(
            f'''
            INSERT INTO embeddings
              (id, "userId", "ownerType", "ownerId", "chunkIndex", content,
               embedding, metadata, "{fk_col}", "createdAt")
            VALUES ($1, $2, $3::"EmbeddingOwner", $4, $5, $6, $7, $8::jsonb, $4, now())
            ''',
            [
                (
                    str(uuid.uuid4()),
                    req.userId,
                    req.ownerType,
                    req.ownerId,
                    idx,
                    chunk,
                    vec,
                    json.dumps({}),
                )
                for idx, (chunk, vec) in enumerate(zip(chunks, vectors, strict=True))
            ],
        )

    return len(chunks)


async def search(req: SearchRequest) -> list[SearchHit]:
    settings = get_settings()
    # Queries and documents live in asymmetric spaces for this model
    # family; embedding a question as a document quietly costs recall.
    query_vec = await gemini_client.embed_query(req.query)

    conditions = ['"userId" = $2', "embedding IS NOT NULL"]
    params: list[object] = [query_vec, req.userId]

    if req.sources:
        params.append(req.sources)
        conditions.append(f'"ownerType" = ANY(${len(params)}::"EmbeddingOwner"[])')

    params.append(min(req.topK, settings.rag_top_k * 4))
    limit_pos = len(params)

    sql = f'''
        SELECT "ownerType", "ownerId", "chunkIndex", content, metadata,
               1 - (embedding <=> $1) AS score
        FROM embeddings
        WHERE {" AND ".join(conditions)}
        ORDER BY embedding <=> $1
        LIMIT ${limit_pos}
    '''

    pool = await get_pool()
    async with pool.acquire() as conn:
        rows = await conn.fetch(sql, *params)

    return [
        SearchHit(
            ownerType=row["ownerType"],
            ownerId=row["ownerId"],
            chunkIndex=row["chunkIndex"],
            content=row["content"],
            score=float(row["score"]),
            metadata=json.loads(row["metadata"]) if row["metadata"] else {},
        )
        for row in rows
    ]
