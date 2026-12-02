"""Read the caller's AI configuration."""

from __future__ import annotations

from uuid import UUID

from mindos.modules.ai_settings.application.dtos import AiSettingsView
from mindos.shared.application import Dto, Query


class GetAiSettings(Dto, Query[AiSettingsView]):
    """Load what the model configuration window shows on open.

    Attributes:
        user_id: The caller.
    """

    user_id: UUID
