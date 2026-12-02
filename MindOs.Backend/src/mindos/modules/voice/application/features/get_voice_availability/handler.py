"""Handler for :class:`GetVoiceAvailability`."""

from __future__ import annotations

from mindos.modules.voice.application.dtos import VoiceAvailability
from mindos.modules.voice.application.features.get_voice_availability.query import (
    GetVoiceAvailability,
)
from mindos.modules.voice.application.ports import VoiceTransport
from mindos.shared.application import Handler
from mindos.shared.domain import Result


class GetVoiceAvailabilityHandler(Handler[GetVoiceAvailability, VoiceAvailability]):
    """Lets the robot show "Error" instead of trying a session that can't work."""

    def __init__(self, transport: VoiceTransport) -> None:
        """Create the handler.

        Args:
            transport: Knows whether credentials exist.
        """
        self._transport = transport

    async def handle(self, message: GetVoiceAvailability) -> Result[VoiceAvailability]:
        """Report availability."""
        return Result.ok(VoiceAvailability(available=self._transport.is_configured))
