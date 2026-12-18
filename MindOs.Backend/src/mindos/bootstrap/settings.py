"""All configuration, read once from the environment (and the repo-root ``.env``)."""

from __future__ import annotations

from datetime import timedelta
from typing import Literal

from pydantic import Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict


class AppSettings(BaseSettings):
    """Every tunable of the backend, with a working local default where one is safe.

    Secrets have no defaults, so a missing one fails at start-up rather than at first use.
    Field names match the variables already in the repo-root ``.env``
    (``GEMINI_API_KEY``, ``LIVEKIT_URL``...), so one file configures every service.
    """

    model_config = SettingsConfigDict(
        env_file=("../.env", ".env"), extra="ignore", case_sensitive=False
    )

    # ── Runtime ──────────────────────────────────────────────────────────────
    environment: Literal["development", "test", "production"] = "development"
    log_level: str = "INFO"
    public_base_url: str = "http://localhost:8000"
    cors_origins: list[str] = Field(default_factory=lambda: ["app://mindos"])

    # ── Data ─────────────────────────────────────────────────────────────────
    database_url: str = (
        "postgresql+asyncpg://mindos:mindos_dev_password@localhost:5432/mindos_backend"
    )
    database_pool_size: int = 10
    redis_url: str = "redis://localhost:6379/0"

    # ── Identity ─────────────────────────────────────────────────────────────
    auth_signing_key: SecretStr
    access_token_minutes: int = 15
    session_days: int = 30
    desktop_redirect_uri: str = "mindos://auth/callback"
    google_client_id: str = ""
    google_client_secret: SecretStr = SecretStr("")
    microsoft_client_id: str = ""
    microsoft_client_secret: SecretStr = SecretStr("")
    microsoft_tenant: str = "common"

    # ── Secrets at rest ──────────────────────────────────────────────────────
    secrets_master_key: SecretStr
    secrets_master_key_id: str = "k1"

    # ── AI ───────────────────────────────────────────────────────────────────
    # "vendor/model" runs on LiveKit Inference: first word in 0.2 s, against 0.8 s for
    # gemini-3.1-flash-lite on its own API (measured 2026-12-18).
    default_chat_model: str = "google/gemini-2.5-flash"
    gemini_api_key: SecretStr = SecretStr("")
    # Another vendor, so one vendor's outage never takes both.
    inference_fallback_model: str = "openai/gpt-4.1-mini"
    model_catalog_minutes: int = 10

    # ── Voice ────────────────────────────────────────────────────────────────
    livekit_url: str = ""
    livekit_api_key: str = ""
    livekit_api_secret: SecretStr = SecretStr("")
    # The name the worker registers with LiveKit and every join token dispatches.
    voice_agent_name: str = "mindos"
    voice_sweep_seconds: int = 60
    # Speech models, through LiveKit Inference (billed to the LiveKit key).
    voice_stt_model: str = "deepgram/nova-3"
    voice_tts_model: str = "cartesia/sonic-3.5"
    voice_tts_voice: str = "a167e0f3-df7e-4d52-a9c3-f949145efdab"
    voice_noise_cancellation: Literal["auto", "on", "off"] = "auto"
    voice_metrics_port: int | None = 9465

    @property
    def voice_configured(self) -> bool:
        """Whether the voice worker can register with LiveKit."""
        return bool(
            self.livekit_url and self.livekit_api_key and self.livekit_api_secret.get_secret_value()
        )

    @property
    def access_token_lifetime(self) -> timedelta:
        """Access token validity."""
        return timedelta(minutes=self.access_token_minutes)
