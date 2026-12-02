"""Who is signed in."""

from __future__ import annotations

from uuid import UUID

from mindos.modules.identity.application.dtos import UserView
from mindos.shared.application import Dto, Query


class GetCurrentUser(Dto, Query[UserView]):
    """Load the caller's profile.

    Attributes:
        user_id: The caller, from the access token.
    """

    user_id: UUID
