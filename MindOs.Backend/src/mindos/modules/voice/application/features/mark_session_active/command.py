"""The desktop joined the room."""

from __future__ import annotations

from uuid import UUID

from mindos.shared.application import Command, Dto


class MarkSessionActive(Dto, Command[None]):
    """Record that the desktop joined.

    Attributes:
        session_id: The session.
        user_id: The signed-in caller, if any.
        device_id: The caller's device id, for guest sessions.
    """

    session_id: UUID
    user_id: UUID | None = None
    device_id: str | None = None
