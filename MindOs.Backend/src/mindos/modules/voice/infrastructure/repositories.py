"""Voice repositories: sessions (plus two lookups) and per-user voice preferences."""

from __future__ import annotations

from datetime import datetime
from uuid import UUID

from mindos.modules.voice.domain import SessionStatus, VoicePreferences, VoiceSession
from mindos.modules.voice.infrastructure.models import voice_preferences, voice_sessions
from mindos.shared.infrastructure.sqlalchemy_repository import SqlAlchemyRepository


class SqlVoiceSessionRepository(SqlAlchemyRepository[VoiceSession, UUID]):
    """Implements :class:`~mindos.modules.voice.application.ports.VoiceSessionRepository`."""

    aggregate_type = VoiceSession

    async def find_open_for_user(self, user_id: UUID) -> list[VoiceSession]:
        """Unended sessions of a user."""
        return await self._all(
            voice_sessions.c.user_id == user_id,
            voice_sessions.c.status != SessionStatus.ENDED,
            limit=20,
        )

    async def find_stale(self, now: datetime, limit: int) -> list[VoiceSession]:
        """Unended sessions past expiry."""
        return await self._all(
            voice_sessions.c.status != SessionStatus.ENDED,
            voice_sessions.c.expires_at <= now,
            limit=limit,
        )


class SqlVoicePreferencesRepository(SqlAlchemyRepository[VoicePreferences, UUID]):
    """Implements :class:`~mindos.modules.voice.application.ports.VoicePreferencesRepository`."""

    aggregate_type = VoicePreferences

    async def find_by_user(self, user_id: UUID) -> VoicePreferences | None:
        """Load a user's preferences."""
        return await self._first(voice_preferences.c.user_id == user_id)
