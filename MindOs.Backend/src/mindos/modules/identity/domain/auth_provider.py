"""The external identity providers a user can sign in with."""

from __future__ import annotations

from enum import StrEnum


class AuthProvider(StrEnum):
    """A supported OpenID Connect provider. The value is the URL segment and stored name."""

    GOOGLE = "google"
    MICROSOFT = "microsoft"
