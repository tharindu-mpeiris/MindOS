"""Start a signed-in conversation."""

from __future__ import annotations

from uuid import UUID

from mindos.modules.voice.application.dtos import SessionRequest, VoiceSessionGrant
from mindos.shared.application import Command


class StartVoiceSession(SessionRequest, Command[VoiceSessionGrant]):
    """The request plus the caller.

    Attributes:
        user_id: The caller.
        display_name: The caller's name, for the greeting.
    """

    user_id: UUID
    display_name: str | None = None
