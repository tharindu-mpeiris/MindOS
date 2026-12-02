"""Handler for :class:`MarkSessionActive`."""

from __future__ import annotations

from mindos.modules.voice.application.features.mark_session_active.command import (
    MarkSessionActive,
)
from mindos.modules.voice.application.ports import VoiceSessionRepository
from mindos.modules.voice.application.session_access import load_owned_session
from mindos.shared.application import Handler
from mindos.shared.domain import Clock, Result


class MarkSessionActiveHandler(Handler[MarkSessionActive, None]):
    """Moves an owned session from pending to active."""

    def __init__(self, sessions: VoiceSessionRepository, clock: Clock) -> None:
        """Create the handler.

        Args:
            sessions: Session persistence.
            clock: Current time.
        """
        self._sessions = sessions
        self._clock = clock

    async def handle(self, message: MarkSessionActive) -> Result[None]:
        """Activate, or report not found / already ended."""
        loaded = await load_owned_session(
            self._sessions, message.session_id, user_id=message.user_id, device_id=message.device_id
        )
        if not loaded.is_ok:
            return Result.fail(loaded.error)
        return loaded.value.activate(self._clock.now())
