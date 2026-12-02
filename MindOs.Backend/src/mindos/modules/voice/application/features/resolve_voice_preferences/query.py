"""Decide how a conversation sounds. In-process only (the voice worker); no HTTP route."""

from __future__ import annotations

from uuid import UUID

from mindos.modules.voice.domain import SpeechSpeed
from mindos.shared.application import Dto, Query


class ResolvedVoice(Dto):
    """The voice settings one conversation runs with.

    Attributes:
        voice: TTS voice id.
        speed: Speaking pace.
        thinking_sound: Whether to play the thinking sound.
    """

    voice: str
    speed: SpeechSpeed
    thinking_sound: bool


class ResolveVoicePreferences(Dto, Query[ResolvedVoice]):
    """Ask for a conversation's voice settings.

    Attributes:
        user_id: The session's owner from server-side data, or ``None`` for a guest.
    """

    user_id: UUID | None = None
