"""End sessions nobody closed. Sent by a background task; no HTTP route."""

from __future__ import annotations

from pydantic import Field

from mindos.shared.application import Command, Dto


class SweepStaleSessions(Dto, Command[int]):
    """End up to ``limit`` expired sessions. Returns how many were ended.

    Attributes:
        limit: Batch size, so one sweep is always a bounded transaction.
    """

    limit: int = Field(default=200, ge=1, le=1000)
