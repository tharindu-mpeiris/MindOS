"""Identity repositories: the generic repository plus two lookups."""

from __future__ import annotations

from uuid import UUID

from sqlalchemy import select

from mindos.modules.identity.domain import AuthProvider, User, UserSession
from mindos.modules.identity.infrastructure.models import external_accounts, users
from mindos.shared.infrastructure.sqlalchemy_repository import SqlAlchemyRepository


class SqlUserRepository(SqlAlchemyRepository[User, UUID]):
    """Implements :class:`~mindos.modules.identity.application.ports.UserRepository`."""

    aggregate_type = User

    async def find_by_external(self, provider: AuthProvider, subject: str) -> User | None:
        """Find the user linked to a provider identity."""
        owner = select(external_accounts.c.user_id).where(
            external_accounts.c.provider == provider, external_accounts.c.subject == subject
        )
        return await self._first(users.c.id.in_(owner.scalar_subquery()))

    async def find_by_email(self, email: str) -> User | None:
        """Find a user by email."""
        return await self._first(users.c.email == email.lower())


class SqlUserSessionRepository(SqlAlchemyRepository[UserSession, UUID]):
    """Implements :class:`~mindos.modules.identity.application.ports.UserSessionRepository`."""

    aggregate_type = UserSession
