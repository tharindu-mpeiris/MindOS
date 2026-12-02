"""Voice tables, and the imperative mapping of the domain classes onto them."""

from __future__ import annotations

from sqlalchemy import Boolean, Column, ForeignKey, Index, Integer, String, Table, Uuid
from sqlalchemy.orm import relationship

from mindos.modules.voice.domain import (
    SessionMode,
    SessionStatus,
    SpeechSpeed,
    VoicePreferences,
    VoiceSession,
    VoiceTurn,
)
from mindos.shared.infrastructure.database import UtcDateTime, mapper_registry, metadata, text_enum

voice_sessions = Table(
    "voice_sessions",
    metadata,
    Column("id", Uuid, primary_key=True),
    Column("user_id", Uuid, ForeignKey("users.id", ondelete="CASCADE"), index=True),
    Column("device_id", String(64)),
    Column("mode", text_enum(SessionMode, "voice_session_mode"), nullable=False),
    Column("status", text_enum(SessionStatus, "voice_session_status"), nullable=False),
    Column("room_name", String(64), nullable=False, unique=True),
    Column("locale", String(35), nullable=False),
    Column("time_zone", String(64)),
    Column("started_at", UtcDateTime, nullable=False),
    Column("expires_at", UtcDateTime, nullable=False),
    Column("activated_at", UtcDateTime),
    Column("ended_at", UtcDateTime),
    Column("end_reason", String(64)),
    # The sweeper's query: unended sessions by expiry.
    Index("ix_voice_sessions_status_expires_at", "status", "expires_at"),
)

voice_turns = Table(
    "voice_turns",
    metadata,
    Column("id", Uuid, primary_key=True),
    Column(
        "session_id",
        Uuid,
        ForeignKey("voice_sessions.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    ),
    Column("first_audio_ms", Integer),
    Column("interrupted", Boolean, nullable=False),
    Column("recorded_at", UtcDateTime, nullable=False),
)

voice_preferences = Table(
    "voice_preferences",
    metadata,
    Column("id", Uuid, primary_key=True),
    # Cross-module reference by id only: identity owns users; no ORM relationship crosses.
    Column(
        "user_id", Uuid, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, unique=True
    ),
    Column("voice", String(128), nullable=False),
    Column("speed", text_enum(SpeechSpeed, "speech_speed"), nullable=False),
    Column("thinking_sound", Boolean, nullable=False),
    Column("updated_at", UtcDateTime, nullable=False),
)

mapper_registry.map_imperatively(VoicePreferences, voice_preferences)
mapper_registry.map_imperatively(VoiceTurn, voice_turns)
mapper_registry.map_imperatively(
    VoiceSession,
    voice_sessions,
    properties={
        "turns": relationship(
            VoiceTurn,
            lazy="selectin",
            cascade="all, delete-orphan",
            order_by=voice_turns.c.recorded_at,
        ),
    },
)
