"""Who owns a voice session. In-process only (the voice worker); no HTTP route."""

from __future__ import annotations

from uuid import UUID

from mindos.shared.application import Dto, Query


class SessionOwner(Dto):
    """A session's owner, as stored.

    Attributes:
        user_id: The signed-in user, or ``None`` for a guest conversation.
    """

    user_id: UUID | None


class GetSessionOwner(Dto, Query[SessionOwner]):
    """Ask who a session belongs to.

    The worker uses this rather than anything in the join token, so the model (and key) a
    conversation runs on is always decided from server-side data.

    Attributes:
        session_id: The voice session.
    """

    session_id: UUID
