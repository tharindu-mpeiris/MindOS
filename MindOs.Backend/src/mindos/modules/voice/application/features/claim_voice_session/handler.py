"""Handler for :class:`ClaimVoiceSession`."""

from __future__ import annotations

from mindos.modules.voice.application.config import VoiceConfig
from mindos.modules.voice.application.features.claim_voice_session.command import (
    ClaimVoiceSession,
)
from mindos.modules.voice.application.ports import VoiceSessionRepository
from mindos.modules.voice.domain import VoiceErrors
from mindos.shared.application import Handler
from mindos.shared.domain import Clock, Result


class ClaimVoiceSessionHandler(Handler[ClaimVoiceSession, None]):
    """Turns the guest conversation into the user's, keeping one live conversation per user.

    Any other open session the user has (on another device, or left behind by a crash) is
    ended as ``replaced``, the same rule as starting a signed-in session.
    """

    def __init__(self, sessions: VoiceSessionRepository, clock: Clock, config: VoiceConfig) -> None:
        """Create the handler.

        Args:
            sessions: Session persistence.
            clock: Current time.
            config: Signed-in session lifetime.
        """
        self._sessions = sessions
        self._clock = clock
        self._config = config

    async def handle(self, message: ClaimVoiceSession) -> Result[None]:
        """Claim the session, or report not found / already ended."""
        session = await self._sessions.get(message.session_id)
        if session is None:
            return Result.fail(VoiceErrors.SESSION_NOT_FOUND)

        now = self._clock.now()
        claimed = session.claim(
            message.user_id, message.device_id, now, self._config.session_lifetime
        )
        if not claimed.is_ok:
            return claimed
        for other in await self._sessions.find_open_for_user(message.user_id):
            if other.id != session.id:
                other.end("replaced", now)
        return Result.ok(None)
