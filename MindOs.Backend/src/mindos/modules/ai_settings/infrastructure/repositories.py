"""AI settings repository: the generic repository plus a lookup by user."""

from __future__ import annotations

from uuid import UUID

from mindos.modules.ai_settings.domain import AiConfiguration
from mindos.modules.ai_settings.infrastructure.models import ai_configurations
from mindos.shared.infrastructure.sqlalchemy_repository import SqlAlchemyRepository


class SqlAiConfigurationRepository(SqlAlchemyRepository[AiConfiguration, UUID]):
    """Implements the ``AiConfigurationRepository`` port."""

    aggregate_type = AiConfiguration

    async def find_by_user(self, user_id: UUID) -> AiConfiguration | None:
        """Load a user's configuration."""
        return await self._first(ai_configurations.c.user_id == user_id)
