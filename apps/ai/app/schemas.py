"""Request/response models — mirror the TS contracts in @mindos/shared."""
from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field

OwnerType = Literal["NOTE", "FILE", "MEMORY"]


class IngestRequest(BaseModel):
    userId: str
    ownerType: OwnerType
    ownerId: str
    text: str


class IngestResponse(BaseModel):
    chunks: int


class SearchRequest(BaseModel):
    userId: str
    query: str
    topK: int = Field(default=8, ge=1, le=50)
    sources: list[OwnerType] | None = None


class SearchHit(BaseModel):
    ownerType: OwnerType
    ownerId: str
    chunkIndex: int
    content: str
    score: float
    metadata: dict[str, Any] = {}


class SearchResponse(BaseModel):
    query: str
    hits: list[SearchHit]


class ChatTurn(BaseModel):
    """A conversation turn in the provider-neutral shape the API speaks.

    `system` and `assistant` have no direct Gemini equivalent; the translation
    happens once, in `services/gemini_client._to_contents`.
    """

    role: Literal["system", "user", "assistant"]
    content: str


class ChatRequest(BaseModel):
    # Optional so the caller can defer to the service's configured default
    # rather than pinning a model id in two places.
    model: str | None = None
    messages: list[ChatTurn]


# Query and document embeddings are asymmetric for this model family, so the
# caller must say which side it is on — there is no safe default.
EmbedTaskType = Literal[
    "RETRIEVAL_QUERY",
    "RETRIEVAL_DOCUMENT",
    "SEMANTIC_SIMILARITY",
    "CLASSIFICATION",
    "CLUSTERING",
]


class EmbedRequest(BaseModel):
    texts: list[str] = Field(min_length=1, max_length=100)
    taskType: EmbedTaskType = "RETRIEVAL_QUERY"


class EmbedResponse(BaseModel):
    """Vectors in request order, plus the width so a caller can assert on it.

    The dimension is echoed deliberately: a silent mismatch between what the
    service produces and what the pgvector column expects surfaces as bad
    neighbours rather than an error.
    """

    embeddings: list[list[float]]
    dimensions: int
