"""AI settings module composition."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import timedelta

from fastapi import APIRouter

from mindos.modules.ai_settings.application.config import AiDefaults
from mindos.modules.ai_settings.application.features.get_ai_settings import route as get_route
from mindos.modules.ai_settings.application.features.get_ai_settings.handler import (
    GetAiSettingsHandler,
)
from mindos.modules.ai_settings.application.features.get_ai_settings.query import GetAiSettings
from mindos.modules.ai_settings.application.features.list_available_models import (
    route as models_route,
)
from mindos.modules.ai_settings.application.features.list_available_models.handler import (
    ListAvailableModelsHandler,
)
from mindos.modules.ai_settings.application.features.list_available_models.query import (
    ListAvailableModels,
)
from mindos.modules.ai_settings.application.features.resolve_model_binding.handler import (
    ResolveModelBindingHandler,
)
from mindos.modules.ai_settings.application.features.resolve_model_binding.query import (
    ResolveModelBinding,
)
from mindos.modules.ai_settings.application.features.save_ai_settings import route as save_route
from mindos.modules.ai_settings.application.features.save_ai_settings.command import SaveAiSettings
from mindos.modules.ai_settings.application.features.save_ai_settings.handler import (
    SaveAiSettingsHandler,
)
from mindos.modules.ai_settings.application.key_format import ProviderKeyFormatValidator
from mindos.modules.ai_settings.application.key_resolver import KeyResolver
from mindos.modules.ai_settings.application.ports import CatalogRegistry
from mindos.modules.ai_settings.domain import AiProvider
from mindos.modules.ai_settings.infrastructure.catalogs.anthropic_catalog import AnthropicCatalog
from mindos.modules.ai_settings.infrastructure.catalogs.gemini_catalog import GeminiCatalog
from mindos.modules.ai_settings.infrastructure.repositories import SqlAiConfigurationRepository
from mindos.shared.infrastructure.module_context import ModuleContext


@dataclass(frozen=True, slots=True)
class AiSettingsSettings:
    """Everything the AI settings module needs from configuration.

    Attributes:
        defaults: Default provider, model and service key.
        catalog_ttl: How long model lists are cached.
        gemini_base_url: Gemini API root.
        anthropic_base_url: Anthropic API root.
    """

    defaults: AiDefaults = field(default_factory=AiDefaults)
    catalog_ttl: timedelta = timedelta(minutes=10)
    gemini_base_url: str = "https://generativelanguage.googleapis.com"
    anthropic_base_url: str = "https://api.anthropic.com"


def register(context: ModuleContext, settings: AiSettingsSettings) -> APIRouter:
    """Wire the AI settings module into the application.

    Args:
        context: Shared services.
        settings: AI settings configuration.

    Returns:
        The module's router, mounted at ``/api/ai``.
    """
    defaults = settings.defaults
    keys = KeyResolver(context.cipher, defaults)
    catalogs: CatalogRegistry = {
        AiProvider.GEMINI: GeminiCatalog(
            context.http, context.cache, settings.catalog_ttl, settings.gemini_base_url
        ),
        AiProvider.ANTHROPIC: AnthropicCatalog(
            context.http, context.cache, settings.catalog_ttl, settings.anthropic_base_url
        ),
    }

    m = context.mediator
    m.register(
        GetAiSettings,
        lambda s: GetAiSettingsHandler(SqlAiConfigurationRepository(s.session), defaults),
    )
    m.register(
        ListAvailableModels,
        lambda s: ListAvailableModelsHandler(
            SqlAiConfigurationRepository(s.session), catalogs, keys
        ),
    )
    m.register(
        SaveAiSettings,
        lambda s: SaveAiSettingsHandler(
            SqlAiConfigurationRepository(s.session), catalogs, keys, context.cipher, context.clock
        ),
    )
    m.register(
        ResolveModelBinding,
        lambda s: ResolveModelBindingHandler(
            SqlAiConfigurationRepository(s.session), keys, defaults
        ),
    )

    key_format = ProviderKeyFormatValidator()
    context.validators.add(ListAvailableModels, key_format)
    context.validators.add(SaveAiSettings, key_format)

    router = APIRouter(prefix="/api/ai", tags=["AI settings"])
    for slice_route in (get_route, models_route, save_route):
        router.include_router(slice_route.router)
    return router
