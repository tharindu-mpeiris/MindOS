"""Save the caller's voice preferences."""

from __future__ import annotations

from uuid import UUID

from pydantic import Field

from mindos.modules.voice.domain import SpeechSpeed
from mindos.shared.application import Command, Dto


class SaveVoicePreferencesRequest(Dto):
    """The HTTP body.

    Attributes:
        voice: A voice id from the catalog ``GET /api/voice/preferences`` returns.
        speed: Speaking pace.
        thinking_sound: Whether to play the thinking sound.
    """

    voice: str = Field(min_length=1, max_length=128)
    speed: SpeechSpeed
    thinking_sound: bool


class SaveVoicePreferences(SaveVoicePreferencesRequest, Command[None]):
    """The request plus the caller.

    Attributes:
        user_id: The caller, from the access token.
    """

    user_id: UUID
