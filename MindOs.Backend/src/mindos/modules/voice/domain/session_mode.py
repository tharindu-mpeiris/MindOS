"""How a voice session was started, and where it is in its lifecycle."""

from __future__ import annotations

from enum import StrEnum


class SessionMode(StrEnum):
    """Who is talking.

    ``GUEST`` sessions happen before sign-in: short, anonymous and limited to the sign-in
    tools. ``SIGNED_IN`` sessions run on the user's configured model.
    """

    SIGNED_IN = "signed_in"
    GUEST = "guest"


class SessionStatus(StrEnum):
    """Lifecycle: ``PENDING`` (grant issued) → ``ACTIVE`` (joined) → ``ENDED``."""

    PENDING = "pending"
    ACTIVE = "active"
    ENDED = "ended"
