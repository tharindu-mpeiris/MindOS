"""The user aggregate and the external accounts it signs in with."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from uuid import UUID, uuid4

from mindos.modules.identity.domain.auth_provider import AuthProvider
from mindos.shared.domain import AggregateRoot, DomainEvent, Entity


@dataclass(frozen=True, slots=True, kw_only=True)
class UserRegistered(DomainEvent):
    """A user signed in for the first time."""

    user_id: UUID
    provider: AuthProvider


class ExternalAccount(Entity[UUID]):
    """A link between a user and one provider's subject identifier.

    Attributes:
        provider: Which provider issued the identity.
        subject: The provider's stable, opaque user id (the ID token's ``sub``).
    """

    provider: AuthProvider
    subject: str

    def __init__(self, id: UUID, provider: AuthProvider, subject: str) -> None:  # noqa: A002
        super().__init__(id)
        self.provider = provider
        self.subject = subject


class User(AggregateRoot[UUID]):
    """A person who uses MindOS.

    Invariant: a provider subject is linked at most once (enforced here and by a unique
    constraint). Attributes are read freely but changed only through methods.

    Attributes:
        email: Lower-cased email address, unique across users.
        display_name: The name to address the user by, if the provider gave one.
        external_accounts: Every provider identity linked to this user.
        created_at: When the user first signed in.
        updated_at: When the user last changed.
    """

    email: str
    display_name: str | None
    external_accounts: list[ExternalAccount]
    created_at: datetime
    updated_at: datetime

    def __init__(
        self,
        id: UUID,  # noqa: A002
        email: str,
        display_name: str | None,
        created_at: datetime,
    ) -> None:
        super().__init__(id)
        self.email = email
        self.display_name = display_name
        self.external_accounts = []
        self.created_at = created_at
        self.updated_at = created_at

    @classmethod
    def register(
        cls,
        *,
        email: str,
        display_name: str | None,
        provider: AuthProvider,
        subject: str,
        now: datetime,
    ) -> User:
        """Create a user from their first verified provider identity.

        Args:
            email: Email from the provider's verified ID token.
            display_name: Name from the provider, if any.
            provider: The provider used.
            subject: The provider's subject id.
            now: Current instant.

        Returns:
            The new user, with one linked account and a :class:`UserRegistered` event.
        """
        user = cls(uuid4(), email.strip().lower(), _clean_name(display_name), now)
        user.link(provider, subject, now)
        user._raise(UserRegistered(user_id=user.id, provider=provider, occurred_at=now))
        return user

    def link(self, provider: AuthProvider, subject: str, now: datetime) -> None:
        """Link another provider identity. Linking the same one twice does nothing.

        Args:
            provider: The provider.
            subject: Its subject id.
            now: Current instant.
        """
        if self.is_linked(provider, subject):
            return
        self.external_accounts.append(ExternalAccount(uuid4(), provider, subject))
        self.updated_at = now

    def is_linked(self, provider: AuthProvider, subject: str) -> bool:
        """Whether this provider identity is already linked."""
        return any(
            account.provider == provider and account.subject == subject
            for account in self.external_accounts
        )

    def refresh_profile(self, display_name: str | None, now: datetime) -> None:
        """Take the latest name from the provider, if it gave one.

        Args:
            display_name: Name from the latest sign-in.
            now: Current instant.
        """
        cleaned = _clean_name(display_name)
        if cleaned and cleaned != self.display_name:
            self.display_name = cleaned
            self.updated_at = now


def _clean_name(name: str | None) -> str | None:
    if name is None:
        return None
    cleaned = " ".join(name.split())[:120]
    return cleaned or None
