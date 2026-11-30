"""Runtime configuration, validated at import time via pydantic-settings."""
from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    # Load the monorepo root .env first, then a local .env override if present.
    # In containers neither file exists and real env vars are used.
    model_config = SettingsConfigDict(
        env_file=("../../.env", ".env"), extra="ignore"
    )

    # Data
    database_url: str

    # Gemini — the only model provider in MindOS.
    gemini_api_key: str
    gemini_chat_model: str = "gemini-3.5-flash"
    gemini_embedding_model: str = "gemini-embedding-001"
    # Must match EMBEDDING_DIMENSIONS in packages/gemini and the pgvector
    # column width. Changing it invalidates every stored vector.
    gemini_embedding_dim: int = 768
    gemini_temperature: float = 0.6
    # A hard ceiling on reply length. Voice replies are 1-4 sentences by
    # prompt, but a cap is what bounds the bill when the model ignores that.
    gemini_max_output_tokens: int = 1024

    # Free-tier request budgets, held a little under the published ceiling so
    # the server-side quota is not the thing that discovers the limit.
    gemini_chat_rpm: int = 8
    gemini_embed_rpm: int = 90

    # Service auth — the NestJS API sends this on every request.
    internal_service_token: str

    # RAG
    rag_chunk_size: int = 1000
    rag_chunk_overlap: int = 200
    rag_top_k: int = 8

    ai_service_port: int = 8000


@lru_cache
def get_settings() -> Settings:
    return Settings()  # type: ignore[call-arg]
