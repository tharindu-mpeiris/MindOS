"""What the identity use cases need from the outside world."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Protocol
from uuid import UUID

from mindos.modules.identity.domain import AuthProvider, User, UserSession
from mindos.shared.application import Repository
from mindos.shared.domain import Result


class UserRepository(Repository[User, UUID], Protocol):
    """Persistence for :class:`User`, with the lookups sign-in needs."""

    async def find_by_external(self, provider: AuthProvider, subject: str) -> User | None:
        """Find the user linked to a provider identity."""
        ...

    async def find_by_email(self, email: str) -> User | None:
        """Find a user by (lower-cased) email."""
        ...


class UserSessionRepository(Repository[UserSession, UUID], Protocol):
    """Persistence for :class:`UserSession`."""


@dataclass(frozen=True, slots=True)
class ExternalIdentity:
    """Who the provider says the user is, after verifying its ID token.

    Attributes:
        provider: The provider.
        subject: Its stable user id.
        email: The user's email.
        email_verified: Whether the provider vouches for the email.
        display_name: The user's name, if given.
    """

    provider: AuthProvider
    subject: str
    email: str
    email_verified: bool
    display_name: str | None


@dataclass(frozen=True, slots=True)
class ProviderInfo:
    """A provider the user can choose in the login window."""

    provider: AuthProvider
    display_name: str


class IdentityProviderGateway(Protocol):
    """Talks OpenID Connect to Google and Microsoft."""

    def configured_providers(self) -> list[ProviderInfo]:
        """Providers with credentials configured, in display order."""
        ...

    def authorization_url(
        self, provider: AuthProvider, *, state: str, nonce: str, code_challenge: str
    ) -> str:
        """Build the provider's authorize URL for the backend's own PKCE flow."""
        ...

    async def exchange_code(
        self, provider: AuthProvider, *, code: str, code_verifier: str, nonce: str
    ) -> Result[ExternalIdentity]:
        """Swap an authorization code for a verified identity.

        Returns:
            The identity, or ``IdentityErrors.PROVIDER_REJECTED`` if the provider refused
            the code or its ID token failed verification.
        """
        ...


@dataclass(frozen=True, slots=True)
class IssuedAccessToken:
    """A freshly signed access token."""

    token: str
    expires_at: datetime


class AccessTokenIssuer(Protocol):
    """Signs short-lived access tokens."""

    def issue(
        self, *, user_id: UUID, session_id: UUID, display_name: str | None
    ) -> IssuedAccessToken:
        """Sign an access token for a session."""
        ...
