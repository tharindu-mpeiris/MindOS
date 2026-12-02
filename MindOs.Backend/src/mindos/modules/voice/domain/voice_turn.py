"""One agent reply inside a voice session."""

from __future__ import annotations

from datetime import datetime
from uuid import UUID

from mindos.shared.domain import Entity


class VoiceTurn(Entity[UUID]):
    """Latency and barge-in facts for one agent reply.

    Attributes:
        first_audio_ms: End of the user's speech to the agent's first audio, if measured.
        interrupted: Whether the user cut the reply off.
        recorded_at: When the worker reported it.
    """

    first_audio_ms: int | None
    interrupted: bool
    recorded_at: datetime

    def __init__(
        self,
        id: UUID,  # noqa: A002
        first_audio_ms: int | None,
        interrupted: bool,
        recorded_at: datetime,
    ) -> None:
        super().__init__(id)
        self.first_audio_ms = first_audio_ms
        self.interrupted = interrupted
        self.recorded_at = recorded_at
