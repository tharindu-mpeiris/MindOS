"""Save the caller's provider, model and (optionally) a new key."""

from __future__ import annotations

from uuid import UUID

from pydantic import Field

from mindos.modules.ai_settings.domain import AiProvider
from mindos.shared.application import Command, Dto


class SaveAiSettingsRequest(Dto):
    """The HTTP body.

    Attributes:
        provider: The provider to use.
        model: A model id from that provider's catalog.
        api_key: A new key to store. Omit to keep the stored (or default) key.
    """

    provider: AiProvider
    model: str = Field(min_length=1, max_length=128)
    api_key: str | None = Field(default=None, min_length=20, max_length=512)


class SaveAiSettings(SaveAiSettingsRequest, Command[None]):
    """The request plus the caller.

    Attributes:
        user_id: The caller, from the access token.
    """

    user_id: UUID
