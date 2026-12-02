"""Handler for :class:`RecordVoiceTurn`."""

from __future__ import annotations

from mindos.modules.voice.application.features.record_voice_turn.command import RecordVoiceTurn
from mindos.modules.voice.application.ports import VoiceSessionRepository
from mindos.modules.voice.domain import VoiceErrors
from mindos.shared.application import Handler
from mindos.shared.domain import Clock, Result


class RecordVoiceTurnHandler(Handler[RecordVoiceTurn, None]):
    """Appends a turn to the session, for latency reporting."""

    def __init__(self, sessions: VoiceSessionRepository, clock: Clock) -> None:
        """Create the handler.

        Args:
            sessions: Session persistence.
            clock: Current time.
        """
        self._sessions = sessions
        self._clock = clock

    async def handle(self, message: RecordVoiceTurn) -> Result[None]:
        """Record the turn, or report not found / ended."""
        session = await self._sessions.get(message.session_id)
        if session is None:
            return Result.fail(VoiceErrors.SESSION_NOT_FOUND)
        return session.record_turn(message.first_audio_ms, message.interrupted, self._clock.now())
