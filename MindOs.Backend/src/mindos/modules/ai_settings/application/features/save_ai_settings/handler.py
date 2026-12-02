"""Handler for :class:`SaveAiSettings`."""

from __future__ import annotations

from mindos.modules.ai_settings.application.features.save_ai_settings.command import SaveAiSettings
from mindos.modules.ai_settings.application.key_resolver import KeyResolver
from mindos.modules.ai_settings.application.ports import AiConfigurationRepository, CatalogRegistry
from mindos.modules.ai_settings.domain import AiConfiguration, AiSettingsErrors
from mindos.shared.application import Handler, SecretCipher
from mindos.shared.domain import Clock, Result


class SaveAiSettingsHandler(Handler[SaveAiSettings, None]):
    """Checks the key and model against the provider, then saves both atomically.

    Nothing is written unless the provider accepts the key and lists the model, so a saved
    configuration is always one the voice agent can actually use. Idempotent: saving the
    same values twice leaves the same state.
    """

    def __init__(
        self,
        configurations: AiConfigurationRepository,
        catalogs: CatalogRegistry,
        keys: KeyResolver,
        cipher: SecretCipher,
        clock: Clock,
    ) -> None:
        """Create the handler.

        Args:
            configurations: Configuration persistence.
            catalogs: Validate the key and model.
            keys: Picks which key to check with.
            cipher: Seals a new key before storage.
            clock: Current time.
        """
        self._configurations = configurations
        self._catalogs = catalogs
        self._keys = keys
        self._cipher = cipher
        self._clock = clock

    async def handle(self, message: SaveAiSettings) -> Result[None]:
        """Save, or explain why the key or model can't be used."""
        config = await self._configurations.find_by_user(message.user_id)
        key = self._keys.resolve(message.provider, config, message.api_key)
        if key is None:
            return Result.fail(AiSettingsErrors.KEY_MISSING)

        listed = await self._catalogs[message.provider].list_models(key)
        if not listed.is_ok:
            return Result.fail(listed.error)
        if message.model not in {model.id for model in listed.value}:
            return Result.fail(AiSettingsErrors.MODEL_UNAVAILABLE)

        now = self._clock.now()
        if config is None:
            config = AiConfiguration.create(
                user_id=message.user_id, provider=message.provider, model=message.model, now=now
            )
            await self._configurations.add(config)
        if message.api_key:
            sealed = self._cipher.seal(message.api_key)
            config.store_key(message.provider, sealed.ciphertext, sealed.key_id, now)
        config.choose(message.provider, message.model, now, key_replaced=bool(message.api_key))
        return Result.ok(None)
