"""Handler for :class:`StartGuestSession`."""

from __future__ import annotations

from mindos.modules.voice.application.config import VoiceConfig
from mindos.modules.voice.application.dtos import VoiceSessionGrant
from mindos.modules.voice.application.features.start_guest_session.command import (
    StartGuestSession,
)
from mindos.modules.voice.application.ports import VoiceSessionRepository, VoiceTransport
from mindos.modules.voice.application.session_grants import SessionGrants
from mindos.modules.voice.domain import SessionMode, VoiceErrors, VoiceSession
from mindos.shared.application import Handler
from mindos.shared.domain import Clock, Result


class StartGuestSessionHandler(Handler[StartGuestSession, VoiceSessionGrant]):
    """Provisions an anonymous conversation: the default way to talk to the robot.

    Nobody has to sign in to talk. Guest sessions carry no user, run on the service's
    default model, are capped at :attr:`VoiceConfig.guest_lifetime`, and get every tool
    except the ones that change a user's settings. Those ask the user to sign in first; after
    sign-in the desktop claims the session (``claim_voice_session``) and the conversation goes
    on.
    """

    def __init__(
        self,
        sessions: VoiceSessionRepository,
        transport: VoiceTransport,
        grants: SessionGrants,
        clock: Clock,
        config: VoiceConfig,
    ) -> None:
        """Create the handler.

        Args:
            sessions: Session persistence.
            transport: Checked for availability.
            grants: Builds the join token.
            clock: Current time.
            config: Guest lifetime.
        """
        self._sessions = sessions
        self._transport = transport
        self._grants = grants
        self._clock = clock
        self._config = config

    async def handle(self, message: StartGuestSession) -> Result[VoiceSessionGrant]:
        """Return the grant, or ``voice.unavailable``."""
        if not self._transport.is_configured:
            return Result.fail(VoiceErrors.UNAVAILABLE)
        session = VoiceSession.provision(
            mode=SessionMode.GUEST,
            user_id=None,
            device_id=message.device_id,
            locale=message.locale,
            time_zone=message.time_zone,
            now=self._clock.now(),
            lifetime=self._config.guest_lifetime,
        )
        await self._sessions.add(session)
        return Result.ok(self._grants.issue(session, display_name=None))
