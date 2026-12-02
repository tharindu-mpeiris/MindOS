"""List the models a provider offers for a (possibly unsaved) key."""

from __future__ import annotations

from uuid import UUID

from pydantic import Field

from mindos.modules.ai_settings.application.dtos import ModelList
from mindos.modules.ai_settings.domain import AiProvider
from mindos.shared.application import Dto, Query


class ModelsRequest(Dto):
    """The HTTP body: which provider, and optionally a key to try before saving it.

    Attributes:
        provider: The provider to ask.
        api_key: A key to use instead of the stored one. Sent in a POST body so it never
            appears in a URL or an access log.
    """

    provider: AiProvider
    api_key: str | None = Field(default=None, min_length=20, max_length=512)


class ListAvailableModels(ModelsRequest, Query[ModelList]):
    """The request plus the caller, as the handler receives it.

    Attributes:
        user_id: The caller, from the access token.
    """

    user_id: UUID
