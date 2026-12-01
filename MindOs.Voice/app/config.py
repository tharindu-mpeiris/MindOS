"""Voice worker configuration.

Fails fast on missing transport credentials: a worker that registers and then
cannot join a room is worse than one that refuses to start.
"""

from __future__ import annotations

from functools import lru_cache
from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Every tunable of the worker, with a working default where one exists."""

    model_config = SettingsConfigDict(
        # The repo-root .env is shared with the other services; a local .env
        # overrides it for this worker only.
        env_file=("../.env", ".env"),
        extra="ignore",
    )

    # ── LiveKit ──────────────────────────────────────────────────────────────
    livekit_url: str = ""
    livekit_api_key: str = ""
    livekit_api_secret: str = ""

    # Must equal Voice:AgentName in MindOs.Service, which dispatches by name.
    agent_name: str = "mindos"

    # ── Models ───────────────────────────────────────────────────────────────
    # With a Gemini key the model named in the dispatch metadata is called
    # directly; without one it is routed through LiveKit Inference instead.
    gemini_api_key: str = ""
    # Used when the dispatch metadata names no model.
    llm_model: str = "gemini-3.5-flash"
    # Low enough to stay on task when operating the app, high enough that the
    # same question is not answered with the same sentence every time.
    llm_temperature: float = 0.7

    # Streaming STT with word-level alignment, through LiveKit Inference. Both
    # properties are required for adaptive interruption and interim
    # transcripts. A model id with a ":lang" suffix pins its language; one
    # without takes the language from the user's browser locale.
    stt_model: str = "deepgram/nova-3"
    tts_model: str = "cartesia/sonic-2"
    tts_voice: str = "794f9389-aac1-45b6-b726-9d9369183238"

    # ── Turn-taking ──────────────────────────────────────────────────────────
    # 0.25 s is a hard floor: the semantic turn detector needs that much
    # silence to classify against, and livekit-agents rejects anything lower.
    min_silence_duration: float = 0.25
    min_endpointing_delay: float = 0.3
    max_endpointing_delay: float = 2.5
    vad_activation_threshold: float = 0.5
    # How readily a pause is treated as end-of-turn, and how readily a short
    # utterance is treated as a backchannel ("mhm") rather than a turn. Unset
    # means the server's calibrated per-language defaults, which beat any
    # single hand-tuned number; set them only with measurements to back it.
    turn_unlikely_threshold: float | None = None
    turn_backchannel_threshold: float | None = None

    # ── Barge-in ─────────────────────────────────────────────────────────────
    interrupt_min_speech_ms: int = 150
    min_interruption_words: int = 1
    # Agreement noises shorter than this never stop the agent mid-sentence.
    backchannel_max_ms: int = 700

    # ── Feel ─────────────────────────────────────────────────────────────────
    # Start generating on a stable partial transcript; trades tokens for ~200 ms.
    preemptive_generation: bool = True
    # Soft keyboard sound while thinking, so silence never reads as "broken".
    thinking_sound: bool = True
    # Seconds a tool step may run before the agent says "one sec".
    filler_delay_seconds: float = 1.2
    # Silence before a gentle "still there?"; a second silence ends the call.
    away_timeout_seconds: float = 15.0
    # Background-voice cancellation. "auto" enables it on LiveKit Cloud, the
    # only place the model is served.
    noise_cancellation: Literal["auto", "on", "off"] = "auto"

    # ── Browser commands ─────────────────────────────────────────────────────
    command_timeout_seconds: float = 30.0

    # ── Reporting to MindOs.Service ──────────────────────────────────────────
    # Per-reply latency, interruptions and the session ending. Both must be
    # set (the token equals Voice:InternalToken in the service) or nothing is
    # reported and the conversation is unaffected.
    # SERVICE_URL, not API_URL: the shared .env already uses API_URL for the
    # legacy NestJS API on port 4000.
    service_url: str = "http://localhost:5080"
    internal_service_token: str = ""

    # ── Operations ───────────────────────────────────────────────────────────
    metrics_port: int | None = 9465

    @property
    def configured(self) -> bool:
        """Whether the worker can register with LiveKit at all."""
        return bool(self.livekit_url and self.livekit_api_key and self.livekit_api_secret)

    @property
    def use_noise_cancellation(self) -> bool:
        if self.noise_cancellation == "auto":
            return ".livekit.cloud" in self.livekit_url
        return self.noise_cancellation == "on"


@lru_cache
def get_settings() -> Settings:
    return Settings()
