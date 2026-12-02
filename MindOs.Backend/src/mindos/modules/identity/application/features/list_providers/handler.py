"""Handler for :class:`ListProviders`."""

from __future__ import annotations

from mindos.modules.identity.application.features.list_providers.query import (
    ListProviders,
    ProviderItem,
    ProviderList,
)
from mindos.modules.identity.application.ports import IdentityProviderGateway
from mindos.shared.application import Handler
from mindos.shared.domain import Result


class ListProvidersHandler(Handler[ListProviders, ProviderList]):
    """Returns only providers with credentials, so the UI never offers a dead button."""

    def __init__(self, gateway: IdentityProviderGateway) -> None:
        """Create the handler.

        Args:
            gateway: Knows which providers are configured.
        """
        self._gateway = gateway

    async def handle(self, message: ListProviders) -> Result[ProviderList]:
        """List configured providers."""
        items = [
            ProviderItem(id=info.provider, display_name=info.display_name)
            for info in self._gateway.configured_providers()
        ]
        return Result.ok(ProviderList(providers=items))
