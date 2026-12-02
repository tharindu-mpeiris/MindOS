"""End the caller's session."""

from __future__ import annotations

from uuid import UUID

from mindos.shared.application import Command, Dto


class SignOut(Dto, Command[None]):
    """Revoke a session.

    Attributes:
        user_id: The caller, from the access token.
        session_id: The session to end, from the access token.
    """

    user_id: UUID
    session_id: UUID
