"""DTOs shared across voice slices."""

from __future__ import annotations

from datetime import datetime
from uuid import UUID

from pydantic import Field

from mindos.shared.application import Dto


class SessionRequest(Dto):
    """The HTTP body for starting either kind of session.

    Attributes:
        locale: BCP 47 tag the conversation is spoken in, e.g. ``en-GB``.
        time_zone: IANA time zone of the desktop, e.g. ``Asia/Colombo``.
    """

    locale: str = Field(
        default="en-US", pattern=r"^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$", max_length=35
    )
    time_zone: str | None = Field(default=None, max_length=64, pattern=r"^[A-Za-z0-9_+\-/]+$")


class VoiceSessionGrant(Dto):
    """What the desktop needs to join a conversation.

    Attributes:
        session_id: The session, for the active/end calls.
        room_url: The LiveKit server URL.
        token: The join token (also dispatches the agent).
        expires_at: Join deadline.
    """

    session_id: UUID
    room_url: str
    token: str
    expires_at: datetime


class VoiceAvailability(Dto):
    """Whether voice can be offered at all."""

    available: bool
