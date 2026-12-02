"""Voice domain: sessions, their turns and lifecycle, and how a user wants MindOS to sound."""

from mindos.modules.voice.domain.errors import VoiceErrors
from mindos.modules.voice.domain.session_mode import SessionMode, SessionStatus
from mindos.modules.voice.domain.voice_preferences import SpeechSpeed, VoicePreferences
from mindos.modules.voice.domain.voice_session import (
    VoiceSession,
    VoiceSessionClaimed,
    VoiceSessionEnded,
)
from mindos.modules.voice.domain.voice_turn import VoiceTurn

__all__ = [
    "SessionMode",
    "SessionStatus",
    "SpeechSpeed",
    "VoiceErrors",
    "VoicePreferences",
    "VoiceSession",
    "VoiceSessionClaimed",
    "VoiceSessionEnded",
    "VoiceTurn",
]
