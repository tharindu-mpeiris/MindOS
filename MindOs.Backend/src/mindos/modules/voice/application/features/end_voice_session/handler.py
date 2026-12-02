"""Handler for :class:`EndVoiceSession`."""

from __future__ import annotations

from mindos.modules.voice.application.features.end_voice_session.command import EndVoiceSession
from mindos.modules.voice.application.ports import VoiceSessionRepository
from mindos.modules.voice.application.session_access import load_owned_session
from mindos.modules.voice.domain import VoiceErrors
from mindos.shared.application import Handler
from mindos.shared.domain import Clock, Result


class EndVoiceSessionHandler(Handler[EndVoiceSession, None]):
    """Ends a session. Idempotent, so the desktop and the worker can both report it."""

    def __init__(self, sessions: VoiceSessionRepository, clock: Clock) -> None:
        """Create the handler.

        Args:
            sessions: Session persistence.
            clock: Current time.
        """
        self._sessions = sessions
        self._clock = clock

    async def handle(self, message: EndVoiceSession) -> Result[None]:
        """End the session, or report not found."""
        if message.from_worker:
            session = await self._sessions.get(message.session_id)
            if session is None:
                return Result.fail(VoiceErrors.SESSION_NOT_FOUND)
        else:
            loaded = await load_owned_session(
                self._sessions,
                message.session_id,
                user_id=message.user_id,
                device_id=message.device_id,
            )
            if not loaded.is_ok:
                return Result.fail(loaded.error)
            session = loaded.value
        session.end(message.reason, self._clock.now())
        return Result.ok(None)
