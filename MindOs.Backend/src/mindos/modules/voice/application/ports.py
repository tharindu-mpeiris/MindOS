"""What the voice use cases need from the outside world."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any, Protocol
from uuid import UUID

from mindos.modules.voice.domain import VoicePreferences, VoiceSession
from mindos.shared.application import Repository


class VoiceSessionRepository(Repository[VoiceSession, UUID], Protocol):
    """Persistence for :class:`VoiceSession`."""

    async def find_open_for_user(self, user_id: UUID) -> list[VoiceSession]:
        """Sessions of a user that haven't ended."""
        ...

    async def find_stale(self, now: datetime, limit: int) -> list[VoiceSession]:
        """Unended sessions past their expiry, oldest first."""
        ...


class VoicePreferencesRepository(Repository[VoicePreferences, UUID], Protocol):
    """Persistence for :class:`VoicePreferences`."""

    async def find_by_user(self, user_id: UUID) -> VoicePreferences | None:
        """Load a user's preferences, if they have saved any."""
        ...


@dataclass(frozen=True, slots=True)
class VoiceGrantRequest:
    """What a room join token must allow.

    Attributes:
        room_name: The room.
        identity: The desktop's participant identity.
        display_name: Shown in the room, if known.
        agent_metadata: Handed to the dispatched agent. Never contains secrets: the client
            can decode its own token.
        ttl: Token lifetime.
    """

    room_name: str
    identity: str
    display_name: str | None
    agent_metadata: dict[str, Any]
    ttl: timedelta


@dataclass(frozen=True, slots=True)
class VoiceGrant:
    """A join token for the desktop.

    Attributes:
        url: The LiveKit server URL.
        token: The signed join token, which also dispatches the agent.
        expires_at: When the token stops admitting joins.
    """

    url: str
    token: str
    expires_at: datetime


class VoiceTransport(Protocol):
    """Issues room tokens that also dispatch the agent."""

    @property
    def is_configured(self) -> bool:
        """Whether LiveKit credentials are present."""
        ...

    def issue_grant(self, request: VoiceGrantRequest, now: datetime) -> VoiceGrant:
        """Sign a join token."""
        ...
