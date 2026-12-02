"""Record one agent reply's latency. Sent by the in-process voice worker; no HTTP route."""

from __future__ import annotations

from uuid import UUID

from pydantic import Field

from mindos.shared.application import Command, Dto


class RecordVoiceTurn(Dto, Command[None]):
    """One reply's measurements.

    Attributes:
        session_id: The session.
        first_audio_ms: End of user speech to first agent audio, if measured.
        interrupted: Whether the user barged in.
    """

    session_id: UUID
    first_audio_ms: int | None = Field(default=None, ge=0, le=120_000)
    interrupted: bool = False
