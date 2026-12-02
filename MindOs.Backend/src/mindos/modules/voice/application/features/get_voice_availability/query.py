"""Can voice be offered at all."""

from __future__ import annotations

from mindos.modules.voice.application.dtos import VoiceAvailability
from mindos.shared.application import Dto, Query


class GetVoiceAvailability(Dto, Query[VoiceAvailability]):
    """Ask whether LiveKit is configured."""
