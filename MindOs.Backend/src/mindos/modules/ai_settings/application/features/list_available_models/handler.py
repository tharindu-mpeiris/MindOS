"""Handler for :class:`ListAvailableModels`."""

from __future__ import annotations

from mindos.modules.ai_settings.application.dtos import ModelList
from mindos.modules.ai_settings.application.features.list_available_models.query import (
    ListAvailableModels,
)
from mindos.modules.ai_settings.application.key_resolver import KeyResolver
from mindos.modules.ai_settings.application.ports import AiConfigurationRepository, CatalogRegistry
from mindos.modules.ai_settings.domain import AiSettingsErrors
from mindos.shared.application import Handler
from mindos.shared.domain import Result


class ListAvailableModelsHandler(Handler[ListAvailableModels, ModelList]):
    """Fills the model dropdown, which also proves the key works."""

    def __init__(
        self,
        configurations: AiConfigurationRepository,
        catalogs: CatalogRegistry,
        keys: KeyResolver,
    ) -> None:
        """Create the handler.

        Args:
            configurations: Loads the stored key, if any.
            catalogs: One catalog per provider.
            keys: Picks which key to use.
        """
        self._configurations = configurations
        self._catalogs = catalogs
        self._keys = keys

    async def handle(self, message: ListAvailableModels) -> Result[ModelList]:
        """Return the models, or why they couldn't be listed."""
        config = await self._configurations.find_by_user(message.user_id)
        key = self._keys.resolve(message.provider, config, message.api_key)
        if key is None:
            return Result.fail(AiSettingsErrors.KEY_MISSING)
        listed = await self._catalogs[message.provider].list_models(key)
        if not listed.is_ok:
            return Result.fail(listed.error)
        return Result.ok(ModelList(models=listed.value))
