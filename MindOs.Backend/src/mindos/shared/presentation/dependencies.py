"""FastAPI dependencies shared by every slice route."""

from __future__ import annotations

from typing import Annotated, Any, Protocol

from fastapi import Depends, Request

from mindos.shared.application import AccessTokenVerifier, CurrentUser, Mediator, RateLimiter
from mindos.shared.domain import Error
from mindos.shared.presentation.responses import ProblemError


class AppServices(Protocol):
    """What routes may reach on ``app.state.services``.

    Implemented by the bootstrap container. Declared here so shared presentation code
    never imports the composition root.
    """

    @property
    def mediator(self) -> Mediator[Any]:
        """Entry point into the application layer."""
        ...

    @property
    def rate_limiter(self) -> RateLimiter:
        """Shared request limiter."""
        ...

    @property
    def token_verifier(self) -> AccessTokenVerifier:
        """Checks bearer tokens."""
        ...


def get_services(request: Request) -> AppServices:
    """Return the application's services from ``app.state``."""
    services: AppServices = request.app.state.services
    return services


def get_mediator(request: Request) -> Mediator[Any]:
    """Return the mediator. Routes depend on this, never on handlers directly."""
    return get_services(request).mediator


def optional_user(request: Request) -> CurrentUser | None:
    """Return the caller if a valid bearer token is present, otherwise ``None``.

    Raises:
        ProblemError: If a token is present but invalid. A bad token is an error, not an
            anonymous request.
    """
    header = request.headers.get("Authorization", "")
    scheme, _, token = header.partition(" ")
    if not header:
        return None
    user = get_services(request).token_verifier.verify(token) if scheme == "Bearer" else None
    if user is None:
        raise ProblemError(
            Error.unauthorized("auth.invalid_token", "Your session has expired. Sign in again.")
        )
    return user


def require_user(user: Annotated[CurrentUser | None, Depends(optional_user)]) -> CurrentUser:
    """Return the caller, or reject the request with 401.

    Raises:
        ProblemError: If there's no valid bearer token.
    """
    if user is None:
        raise ProblemError(Error.unauthorized("auth.required", "Sign in to do that."))
    return user


def client_ip(request: Request) -> str:
    """Return the caller's IP address, for anonymous rate limiting."""
    return request.client.host if request.client else "unknown"


type MediatorDep = Annotated[Mediator[Any], Depends(get_mediator)]
"""Inject the mediator."""

type UserDep = Annotated[CurrentUser, Depends(require_user)]
"""Inject the signed-in caller (401 when absent)."""

type OptionalUserDep = Annotated[CurrentUser | None, Depends(optional_user)]
"""Inject the caller if signed in."""
