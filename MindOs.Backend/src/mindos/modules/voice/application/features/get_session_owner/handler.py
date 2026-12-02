"""Handler for :class:`GetSessionOwner`."""

from __future__ import annotations

from mindos.modules.voice.application.features.get_session_owner.query import (
    GetSessionOwner,
    SessionOwner,
)
from mindos.modules.voice.application.ports import VoiceSessionRepository
from mindos.modules.voice.domain import VoiceErrors
from mindos.shared.application import Handler
from mindos.shared.domain import Result


class GetSessionOwnerHandler(Handler[GetSessionOwner, SessionOwner]):
    """Returns the session's current owner (a guest session has none until it's claimed)."""

    def __init__(self, sessions: VoiceSessionRepository) -> None:
        """Create the handler.

        Args:
            sessions: Session persistence.
        """
        self._sessions = sessions

    async def handle(self, message: GetSessionOwner) -> Result[SessionOwner]:
        """Return the owner, or ``voice.session_not_found``."""
        session = await self._sessions.get(message.session_id)
        if session is None:
            return Result.fail(VoiceErrors.SESSION_NOT_FOUND)
        return Result.ok(SessionOwner(user_id=session.user_id))
