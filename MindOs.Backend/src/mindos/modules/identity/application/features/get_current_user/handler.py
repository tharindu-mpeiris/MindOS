"""Handler for :class:`GetCurrentUser`."""

from __future__ import annotations

from mindos.modules.identity.application.dtos import UserView
from mindos.modules.identity.application.features.get_current_user.query import GetCurrentUser
from mindos.modules.identity.application.ports import UserRepository
from mindos.modules.identity.domain import IdentityErrors
from mindos.shared.application import Handler
from mindos.shared.domain import Result


class GetCurrentUserHandler(Handler[GetCurrentUser, UserView]):
    """Returns the caller's profile."""

    def __init__(self, users: UserRepository) -> None:
        """Create the handler.

        Args:
            users: User persistence.
        """
        self._users = users

    async def handle(self, message: GetCurrentUser) -> Result[UserView]:
        """Return the profile, or ``identity.user_not_found``."""
        user = await self._users.get(message.user_id)
        if user is None:
            return Result.fail(IdentityErrors.USER_NOT_FOUND)
        return Result.ok(UserView.model_validate(user))
