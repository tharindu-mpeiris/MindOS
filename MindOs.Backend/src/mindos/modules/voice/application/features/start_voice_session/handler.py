"""Handler for :class:`StartVoiceSession`."""

from __future__ import annotations

from mindos.modules.voice.application.config import VoiceConfig
from mindos.modules.voice.application.dtos import VoiceSessionGrant
from mindos.modules.voice.application.features.start_voice_session.command import (
    StartVoiceSession,
)
from mindos.modules.voice.application.ports import VoiceSessionRepository, VoiceTransport
from mindos.modules.voice.application.session_grants import SessionGrants
from mindos.modules.voice.domain import SessionMode, VoiceErrors, VoiceSession
from mindos.shared.application import Handler
from mindos.shared.domain import Clock, Result


class StartVoiceSessionHandler(Handler[StartVoiceSession, VoiceSessionGrant]):
    """Provisions a session and returns a join token that also dispatches the agent.

    A user has one live conversation at a time: starting a new one ends any still open
    (for example after the desktop crashed), so the sweeper never has to.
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
            config: Session lifetime.
        """
        self._sessions = sessions
        self._transport = transport
        self._grants = grants
        self._clock = clock
        self._config = config

    async def handle(self, message: StartVoiceSession) -> Result[VoiceSessionGrant]:
        """Return the grant, or ``voice.unavailable``."""
        if not self._transport.is_configured:
            return Result.fail(VoiceErrors.UNAVAILABLE)

        now = self._clock.now()
        for previous in await self._sessions.find_open_for_user(message.user_id):
            previous.end("replaced", now)

        session = VoiceSession.provision(
            mode=SessionMode.SIGNED_IN,
            user_id=message.user_id,
            device_id=None,
            locale=message.locale,
            time_zone=message.time_zone,
            now=now,
            lifetime=self._config.session_lifetime,
        )
        await self._sessions.add(session)
        return Result.ok(self._grants.issue(session, message.display_name))
