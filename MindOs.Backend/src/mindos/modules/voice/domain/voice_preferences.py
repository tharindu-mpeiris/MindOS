"""How a signed-in user wants MindOS to sound."""

from __future__ import annotations

from datetime import datetime
from enum import StrEnum
from uuid import UUID, uuid4

from mindos.shared.domain import AggregateRoot


class SpeechSpeed(StrEnum):
    """Speaking pace. The value is the wire and storage name, and the TTS speed preset."""

    SLOW = "slow"
    NORMAL = "normal"
    FAST = "fast"


class VoicePreferences(AggregateRoot[UUID]):
    """A user's voice choices: which voice, how fast, and whether to hear "thinking".

    One per user, created the first time they save. Until then the server's defaults apply
    (see ``resolve_voice_preferences``).

    Attributes:
        user_id: The owner.
        voice: A voice id from the server's catalog.
        speed: Speaking pace.
        thinking_sound: Whether a soft keyboard sound plays while MindOS thinks.
        updated_at: Last change.
    """

    user_id: UUID
    voice: str
    speed: SpeechSpeed
    thinking_sound: bool
    updated_at: datetime

    def __init__(
        self,
        id: UUID,  # noqa: A002
        user_id: UUID,
        voice: str,
        speed: SpeechSpeed,
        thinking_sound: bool,
        updated_at: datetime,
    ) -> None:
        super().__init__(id)
        self.user_id = user_id
        self.voice = voice
        self.speed = speed
        self.thinking_sound = thinking_sound
        self.updated_at = updated_at

    @classmethod
    def create(
        cls,
        *,
        user_id: UUID,
        voice: str,
        speed: SpeechSpeed,
        thinking_sound: bool,
        now: datetime,
    ) -> VoicePreferences:
        """Create a user's preferences on their first save."""
        return cls(uuid4(), user_id, voice, speed, thinking_sound, now)

    def change(
        self, *, voice: str, speed: SpeechSpeed, thinking_sound: bool, now: datetime
    ) -> None:
        """Replace every choice at once.

        Args:
            voice: A voice id the caller has confirmed is in the catalog.
            speed: Speaking pace.
            thinking_sound: Whether to play the thinking sound.
            now: Current instant.
        """
        self.voice = voice
        self.speed = speed
        self.thinking_sound = thinking_sound
        self.updated_at = now
