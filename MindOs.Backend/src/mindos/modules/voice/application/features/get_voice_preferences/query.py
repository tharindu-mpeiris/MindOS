"""Read the caller's voice preferences."""

from __future__ import annotations

from uuid import UUID

from mindos.modules.voice.application.dtos import VoicePreferencesView
from mindos.shared.application import Dto, Query


class GetVoicePreferences(Dto, Query[VoicePreferencesView]):
    """Load what the Voice tab of the settings window shows on open.

    Attributes:
        user_id: The caller.
    """

    user_id: UUID
