"""Anthropic's model list."""

from __future__ import annotations

from typing import Any

from mindos.modules.ai_settings.application.ports import ModelInfo
from mindos.modules.ai_settings.domain import AiProvider
from mindos.modules.ai_settings.infrastructure.catalogs.base_catalog import BaseModelCatalog

#: The Messages API version header the catalog is written against.
_API_VERSION = "2023-06-01"


class AnthropicCatalog(BaseModelCatalog):
    """Lists Claude models available to the key. Every listed model is chat-capable."""

    provider = AiProvider.ANTHROPIC

    def _url(self) -> str:
        return f"{self._base_url}/v1/models?limit=1000"

    def _headers(self, api_key: str) -> dict[str, str]:
        return {"x-api-key": api_key, "anthropic-version": _API_VERSION}

    def _parse(self, payload: dict[str, Any]) -> list[ModelInfo]:
        return [
            ModelInfo(
                id=str(model["id"]), display_name=str(model.get("display_name") or model["id"])
            )
            for model in payload.get("data", [])
        ]
