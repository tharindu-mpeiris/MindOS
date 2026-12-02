"""What the AI settings use cases need from the outside world."""

from __future__ import annotations

from collections.abc import Mapping
from typing import Protocol
from uuid import UUID

from mindos.modules.ai_settings.domain import AiConfiguration, AiProvider
from mindos.shared.application import Dto, Repository
from mindos.shared.domain import Result


class AiConfigurationRepository(Repository[AiConfiguration, UUID], Protocol):
    """Persistence for :class:`AiConfiguration`."""

    async def find_by_user(self, user_id: UUID) -> AiConfiguration | None:
        """Load a user's configuration, if they have saved one."""
        ...


class ModelInfo(Dto):
    """One model a provider offers.

    Attributes:
        id: The id to call it by (``claude-sonnet-...``, ``gemini-3.5-flash``).
        display_name: Human-readable name for the dropdown.
    """

    id: str
    display_name: str


class ModelCatalog(Protocol):
    """Lists the chat models a key can use, and so also checks the key."""

    async def list_models(self, api_key: str) -> Result[list[ModelInfo]]:
        """Return the models available to ``api_key``.

        Returns:
            The models, or ``AiSettingsErrors.KEY_INVALID`` /
            ``AiSettingsErrors.PROVIDER_UNAVAILABLE``.
        """
        ...


type CatalogRegistry = Mapping[AiProvider, ModelCatalog]
"""One catalog per provider."""
