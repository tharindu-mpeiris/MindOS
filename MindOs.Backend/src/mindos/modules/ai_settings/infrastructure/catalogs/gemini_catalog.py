"""Gemini's model list."""

from __future__ import annotations

from typing import Any

from mindos.modules.ai_settings.application.ports import ModelInfo
from mindos.modules.ai_settings.domain import AiProvider
from mindos.modules.ai_settings.infrastructure.catalogs.base_catalog import BaseModelCatalog


class GeminiCatalog(BaseModelCatalog):
    """Lists Gemini models that support ``generateContent`` (so no embedding models)."""

    provider = AiProvider.GEMINI

    def _url(self) -> str:
        return f"{self._base_url}/v1beta/models?pageSize=1000"

    def _headers(self, api_key: str) -> dict[str, str]:
        # Header rather than ?key= so the key stays out of URLs and proxy logs.
        return {"x-goog-api-key": api_key}

    def _parse(self, payload: dict[str, Any]) -> list[ModelInfo]:
        return [
            ModelInfo(
                id=str(model["name"]).removeprefix("models/"),
                display_name=str(model.get("displayName") or model["name"]),
            )
            for model in payload.get("models", [])
            if "generateContent" in model.get("supportedGenerationMethods", [])
            and str(model.get("name", "")).startswith("models/gemini")
        ]
