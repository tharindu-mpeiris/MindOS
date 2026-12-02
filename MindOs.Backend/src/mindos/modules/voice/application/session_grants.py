"""Builds the join grant for a provisioned session. Shared by the guest and signed-in starts."""

from __future__ import annotations

from mindos.modules.voice.application.config import VoiceConfig
from mindos.modules.voice.application.dtos import VoiceSessionGrant
from mindos.modules.voice.application.ports import VoiceGrantRequest, VoiceTransport
from mindos.modules.voice.domain import VoiceSession
from mindos.shared.domain import Clock


class SessionGrants:
    """Turns a :class:`VoiceSession` into a :class:`VoiceSessionGrant`.

    The agent metadata is the whole contract with the worker: which session, which mode,
    whom to listen to, and how to greet them. It never carries a key; the worker resolves
    the model in-process.
    """

    def __init__(self, transport: VoiceTransport, clock: Clock, config: VoiceConfig) -> None:
        """Create the builder.

        Args:
            transport: Signs join tokens.
            clock: Current time.
            config: Token lifetime.
        """
        self._transport = transport
        self._clock = clock
        self._config = config

    def issue(self, session: VoiceSession, display_name: str | None) -> VoiceSessionGrant:
        """Sign a join token for ``session``.

        Args:
            session: A freshly provisioned session.
            display_name: The user's first name for the greeting, if known.

        Returns:
            The grant to return to the desktop.
        """
        grant = self._transport.issue_grant(
            VoiceGrantRequest(
                room_name=session.room_name,
                identity=session.participant_identity,
                display_name=display_name,
                agent_metadata={
                    "voiceSessionId": str(session.id),
                    "mode": session.mode.value,
                    "userIdentity": session.participant_identity,
                    "userName": display_name.split(" ")[0] if display_name else None,
                    "locale": session.locale,
                    "timeZone": session.time_zone,
                },
                ttl=self._config.token_lifetime,
            ),
            self._clock.now(),
        )
        return VoiceSessionGrant(
            session_id=session.id,
            room_url=grant.url,
            token=grant.token,
            expires_at=grant.expires_at,
        )
