"""DTOs shared across voice slices."""

from __future__ import annotations

from datetime import datetime
from uuid import UUID

from pydantic import Field

from mindos.modules.voice.domain import SpeechSpeed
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


class VoiceOptionView(Dto):
    """One voice in the settings window's list.

    Attributes:
        id: The voice id to save.
        display_name: Its name.
        description: How it sounds.
    """

    id: str
    display_name: str
    description: str


class VoicePreferencesView(Dto):
    """The caller's voice preferences, and the voices they may choose from.

    Attributes:
        voice: The chosen voice id.
        speed: Speaking pace.
        thinking_sound: Whether the thinking sound plays.
        voices: Every voice offered, default first.
        uses_default: ``True`` while the user hasn't saved anything (defaults apply).
    """

    voice: str
    speed: SpeechSpeed
    thinking_sound: bool
    voices: list[VoiceOptionView]
    uses_default: bool
