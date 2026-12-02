"""Every error the voice module can return, defined once."""

from __future__ import annotations

from typing import Final

from mindos.shared.domain import Error


class VoiceErrors:
    """Named errors shared by handlers and tests."""

    UNAVAILABLE: Final = Error.unavailable(
        "voice.unavailable", "Voice isn't available right now. Try again shortly."
    )
    SESSION_NOT_FOUND: Final = Error.not_found(
        "voice.session_not_found", "That conversation doesn't exist."
    )
    SESSION_ENDED: Final = Error.conflict(
        "voice.session_ended", "That conversation has already ended."
    )
    VOICE_NOT_OFFERED: Final = Error.validation(
        "voice.voice_not_offered", "That voice isn't available. Pick another."
    )
