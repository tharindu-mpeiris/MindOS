"""Voice session policy, built by the composition root."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import timedelta

from mindos.modules.voice.domain import SpeechSpeed


@dataclass(frozen=True, slots=True)
class VoiceConfig:
    """Voice policy values.

    Attributes:
        session_lifetime: How long a signed-in session may run before the sweeper ends it.
        guest_lifetime: Cap on an anonymous conversation. Guests can talk normally, so this
            is a cost bound, not a sign-in prompt.
        token_lifetime: How long a join token admits a join.
    """

    session_lifetime: timedelta = timedelta(hours=1)
    guest_lifetime: timedelta = timedelta(minutes=30)
    token_lifetime: timedelta = timedelta(minutes=10)


@dataclass(frozen=True, slots=True)
class VoiceOption:
    """One voice a user may choose.

    Attributes:
        id: The TTS voice id, as LiveKit Inference expects it.
        display_name: Name shown in the settings window.
        description: One short line on how it sounds.
    """

    id: str
    display_name: str
    description: str


# LiveKit Inference's suggested Cartesia voices (docs.livekit.io, TTS, Cartesia).
_SUGGESTED_VOICES: tuple[VoiceOption, ...] = (
    VoiceOption("9626c31c-bec5-4cca-baa8-f8ba9e84c8bc", "Jacqueline", "Confident, young American"),
    VoiceOption("a167e0f3-df7e-4d52-a9c3-f949145efdab", "Blake", "Energetic American"),
    VoiceOption("f31cc6a7-c1e8-4764-980c-60a361443dd1", "Robyn", "Neutral, mature Australian"),
    VoiceOption("5c5ad5e7-1020-476b-8b91-fdcbe9cc313c", "Daniela", "Calm Mexican Spanish"),
)


@dataclass(frozen=True, slots=True)
class VoiceDefaults:
    """What applies before a user saves voice preferences, and what they may choose from.

    Attributes:
        voice: The server's configured voice (``VOICE_TTS_VOICE``); always offered first.
        speed: Default speaking pace.
        thinking_sound: Whether the thinking sound plays by default.
        suggested: Further voices offered alongside the default.
    """

    voice: str = "794f9389-aac1-45b6-b726-9d9369183238"
    speed: SpeechSpeed = SpeechSpeed.NORMAL
    thinking_sound: bool = True
    suggested: tuple[VoiceOption, ...] = field(default=_SUGGESTED_VOICES)

    @property
    def catalog(self) -> tuple[VoiceOption, ...]:
        """Every voice offered: the default first, then the suggestions (without repeats)."""
        default = VoiceOption(self.voice, "MindOS", "The default MindOS voice")
        return (default, *(v for v in self.suggested if v.id != self.voice))

    def offers(self, voice: str) -> bool:
        """Whether ``voice`` is in the catalog."""
        return any(option.id == voice for option in self.catalog)
