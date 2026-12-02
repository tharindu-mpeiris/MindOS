"""DTOs returned by more than one identity slice, defined once."""

from __future__ import annotations

from datetime import datetime
from uuid import UUID

from mindos.shared.application import Dto


class UserView(Dto):
    """The signed-in user, as clients see them.

    Attributes:
        id: The user's id.
        email: Their email.
        display_name: Their name, if known.
    """

    id: UUID
    email: str
    display_name: str | None


class AuthTokens(Dto):
    """What a successful sign-in or refresh returns.

    Attributes:
        access_token: Short-lived bearer token. Keep it in memory only.
        refresh_token: Long-lived rotating token. Store it encrypted (DPAPI on desktop).
        expires_at: When the access token expires.
        user: The signed-in user.
    """

    access_token: str
    refresh_token: str
    expires_at: datetime
    user: UserView
