"""Handler for :class:`SweepStaleSessions`."""

from __future__ import annotations

from mindos.modules.voice.application.features.sweep_stale_sessions.command import (
    SweepStaleSessions,
)
from mindos.modules.voice.application.ports import VoiceSessionRepository
from mindos.shared.application import Handler
from mindos.shared.domain import Clock, Result


class SweepStaleSessionsHandler(Handler[SweepStaleSessions, int]):
    """Ends sessions left open past their lifetime (crashed desktop, lost network)."""

    def __init__(self, sessions: VoiceSessionRepository, clock: Clock) -> None:
        """Create the handler.

        Args:
            sessions: Session persistence.
            clock: Current time.
        """
        self._sessions = sessions
        self._clock = clock

    async def handle(self, message: SweepStaleSessions) -> Result[int]:
        """End one batch of stale sessions."""
        now = self._clock.now()
        stale = await self._sessions.find_stale(now, message.limit)
        for session in stale:
            session.end("stale", now)
        return Result.ok(len(stale))
