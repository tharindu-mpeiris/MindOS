"""DTOs shared across AI settings slices."""

from __future__ import annotations

from mindos.modules.ai_settings.application.ports import ModelInfo
from mindos.modules.ai_settings.domain import AiProvider
from mindos.shared.application import Dto


class KeyStatus(Dto):
    """Which providers have a stored key. The only key information a client receives."""

    gemini: bool
    anthropic: bool


class AiSettingsView(Dto):
    """The user's current AI configuration.

    Attributes:
        provider: The active provider.
        model: The active model id.
        has_key: Stored-key status per provider.
        uses_default: ``True`` while the user hasn't saved anything (defaults apply).
    """

    provider: AiProvider
    model: str
    has_key: KeyStatus
    uses_default: bool


class ModelList(Dto):
    """Models for the dropdown, sorted by display name."""

    models: list[ModelInfo]
