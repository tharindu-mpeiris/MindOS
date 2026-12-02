"""A guest signed in mid-conversation: hand the conversation over to them."""

from __future__ import annotations

from uuid import UUID

from pydantic import Field

from mindos.modules.voice.application.features.start_guest_session.command import (
    DEVICE_ID_PATTERN,
)
from mindos.shared.application import Command, Dto


class ClaimVoiceSession(Dto, Command[None]):
    """Attach a running guest session to the user who just signed in.

    Sent by the desktop right after sign-in completes, so the conversation continues without
    reconnecting, and the agent can carry out the settings change that needed the sign-in.

    Attributes:
        session_id: The guest session in progress.
        user_id: The newly signed-in user, from the access token.
        device_id: From ``X-Device-Id``; must be the device that started the session.
        display_name: The user's name, so the agent can greet them.
    """

    session_id: UUID
    user_id: UUID
    device_id: str = Field(pattern=DEVICE_ID_PATTERN)
    display_name: str | None = None
