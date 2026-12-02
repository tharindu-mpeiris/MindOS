"""The generic model catalog every provider catalog extends."""

from __future__ import annotations

import hashlib
import logging
from abc import ABC, abstractmethod
from datetime import timedelta
from typing import Any

import httpx

from mindos.modules.ai_settings.application.ports import ModelInfo
from mindos.modules.ai_settings.domain import AiProvider, AiSettingsErrors
from mindos.shared.application import Cache, Dto
from mindos.shared.domain import Result

_log = logging.getLogger(__name__)

#: Statuses that mean "this key is wrong", not "the provider is down". Gemini answers an
#: invalid key with 400, so it's included.
_KEY_REJECTED = {400, 401, 403}


class _CatalogSnapshot(Dto):
    models: list[ModelInfo]


class BaseModelCatalog(ABC):
    """Fetches, filters, sorts and caches a provider's model list.

    Subclasses declare only what differs per provider: which provider, the URL, the auth
    headers and how to read the response. Caching, error mapping and logging live here
    once.

    The cache key uses a SHA-256 fingerprint of the API key, never the key, so two users
    with the same key share a cache entry and Redis never holds a secret.
    """

    #: The provider this catalog serves.
    provider: AiProvider

    def __init__(
        self, http: httpx.AsyncClient, cache: Cache, ttl: timedelta, base_url: str
    ) -> None:
        """Create the catalog.

        Args:
            http: Shared HTTP client.
            cache: Where model lists are cached.
            ttl: How long a list stays cached.
            base_url: The provider's API root (overridable for tests and proxies).
        """
        self._http = http
        self._cache = cache
        self._ttl = ttl
        self._base_url = base_url.rstrip("/")

    @abstractmethod
    def _url(self) -> str:
        """The list-models URL."""

    @abstractmethod
    def _headers(self, api_key: str) -> dict[str, str]:
        """Auth (and version) headers for a request."""

    @abstractmethod
    def _parse(self, payload: dict[str, Any]) -> list[ModelInfo]:
        """Keep the chat-capable models from the provider's response and map them."""

    async def list_models(self, api_key: str) -> Result[list[ModelInfo]]:
        """Return the models for ``api_key``, from cache when possible."""
        cache_key = f"ai:catalog:{self.provider.value}:{_fingerprint(api_key)}"
        cached = await self._cache.get(cache_key, _CatalogSnapshot)
        if cached is not None:
            return Result.ok(cached.models)

        try:
            response = await self._http.get(self._url(), headers=self._headers(api_key))
        except httpx.HTTPError as exc:
            _log.warning(
                "catalog unreachable",
                extra={"provider": self.provider, "error": type(exc).__name__},
            )
            return Result.fail(AiSettingsErrors.PROVIDER_UNAVAILABLE)
        if response.status_code in _KEY_REJECTED:
            return Result.fail(AiSettingsErrors.KEY_INVALID)
        if response.is_error:
            _log.warning(
                "catalog error", extra={"provider": self.provider, "status": response.status_code}
            )
            return Result.fail(AiSettingsErrors.PROVIDER_UNAVAILABLE)

        models = sorted(self._parse(response.json()), key=lambda m: m.display_name.lower())
        await self._cache.set(cache_key, _CatalogSnapshot(models=models), self._ttl)
        return Result.ok(models)


def _fingerprint(api_key: str) -> str:
    return hashlib.sha256(api_key.encode()).hexdigest()[:32]
