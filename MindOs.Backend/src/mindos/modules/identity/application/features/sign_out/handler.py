"""Handler for :class:`SignOut`."""

from __future__ import annotations

from mindos.modules.identity.application.features.sign_out.command import SignOut
from mindos.modules.identity.application.ports import UserSessionRepository
from mindos.shared.application import Handler
from mindos.shared.domain import Clock, Result


class SignOutHandler(Handler[SignOut, None]):
    """Revokes the session. Idempotent: signing out twice succeeds both times."""

    def __init__(self, sessions: UserSessionRepository, clock: Clock) -> None:
        """Create the handler.

        Args:
            sessions: Session persistence.
            clock: Current time.
        """
        self._sessions = sessions
        self._clock = clock

    async def handle(self, message: SignOut) -> Result[None]:
        """Revoke the session if it belongs to the caller."""
        session = await self._sessions.get(message.session_id)
        if session is not None and session.user_id == message.user_id:
            session.revoke("signed_out", self._clock.now())
        return Result.ok(None)
