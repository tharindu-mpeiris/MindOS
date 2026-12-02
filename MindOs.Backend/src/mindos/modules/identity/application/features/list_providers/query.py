"""List the sign-in providers the login window can offer."""

from __future__ import annotations

from mindos.modules.identity.domain import AuthProvider
from mindos.shared.application import Dto, Query


class ProviderItem(Dto):
    """One sign-in option.

    Attributes:
        id: The provider id, used in the sign-in URL.
        display_name: The button label.
    """

    id: AuthProvider
    display_name: str


class ProviderList(Dto):
    """Every configured provider, in display order."""

    providers: list[ProviderItem]


class ListProviders(Dto, Query[ProviderList]):
    """Ask which providers are configured."""
