"""Rotate a refresh token for a new access token."""

from __future__ import annotations

from pydantic import Field

from mindos.modules.identity.application.dtos import AuthTokens
from mindos.shared.application import Command, Dto


class RefreshSession(Dto, Command[AuthTokens]):
    """Renew a session.

    Attributes:
        refresh_token: The current refresh token (``<session id>.<secret>``).
    """

    refresh_token: str = Field(min_length=40, max_length=200)
