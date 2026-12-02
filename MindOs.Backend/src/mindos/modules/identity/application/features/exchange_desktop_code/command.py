"""Swap the one-time code from the deep link for a session."""

from __future__ import annotations

from pydantic import Field

from mindos.modules.identity.application.dtos import AuthTokens
from mindos.shared.application import Command, Dto


class ExchangeDesktopCode(Dto, Command[AuthTokens]):
    """Redeem a one-time sign-in code.

    Attributes:
        code: The ``code`` from the ``mindos://`` deep link.
        code_verifier: The PKCE verifier the desktop generated before opening the browser.
            RFC 7636 allows 43 to 128 unreserved characters.
    """

    code: str = Field(min_length=16, max_length=256)
    code_verifier: str = Field(min_length=43, max_length=128, pattern=r"^[A-Za-z0-9._~-]+$")
