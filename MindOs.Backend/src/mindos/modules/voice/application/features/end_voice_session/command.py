"""End a conversation."""

from __future__ import annotations

from uuid import UUID

from pydantic import Field

from mindos.shared.application import Command, Dto


class EndSessionRequest(Dto):
    """The HTTP body.

    Attributes:
        reason: Short machine reason: ``user_left``, ``declined``, ``signed_in``...
    """

    reason: str = Field(default="user_left", min_length=1, max_length=64, pattern=r"^[a-z_]+$")


class EndVoiceSession(EndSessionRequest, Command[None]):
    """The request plus who is ending it.

    Attributes:
        session_id: The session.
        user_id: The signed-in caller, if any.
        device_id: The caller's device id, for guest sessions.
        from_worker: Set only by the in-process voice worker, which may end any session.
            No HTTP route sets it.
    """

    session_id: UUID
    user_id: UUID | None = None
    device_id: str | None = None
    from_worker: bool = False
