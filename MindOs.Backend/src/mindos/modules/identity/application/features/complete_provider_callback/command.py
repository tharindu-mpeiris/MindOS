"""Finish the provider leg of a desktop sign-in and hand a one-time code back to the app."""

from __future__ import annotations

from pydantic import Field

from mindos.modules.identity.domain import AuthProvider
from mindos.shared.application import Command, Dto


class CompleteProviderCallback(Dto, Command[str]):
    """The provider redirected back to the backend.

    Returns the ``mindos://`` deep link to send the browser to: with a one-time ``code`` on
    success, or with an ``error`` the desktop can show.

    Attributes:
        provider: The provider in the callback URL.
        state: The backend's ``state`` from the authorize request.
        code: The provider's authorization code, absent when the user cancelled.
        error: The provider's error code, if it returned one.
    """

    provider: AuthProvider
    state: str = Field(min_length=1, max_length=256)
    code: str | None = Field(default=None, max_length=4096)
    error: str | None = Field(default=None, max_length=256)
