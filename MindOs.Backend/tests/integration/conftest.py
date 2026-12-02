"""Runs the real app (routes, mediator, repositories, mapping) on SQLite with fakes at the edges."""

from __future__ import annotations

import base64
import os
from collections.abc import AsyncIterator
from datetime import timedelta
from pathlib import Path
from uuid import uuid4

import httpx
import pytest

from mindos.bootstrap.api import create_app
from mindos.bootstrap.container import Container, build_container
from mindos.bootstrap.settings import AppSettings
from mindos.modules.identity.infrastructure.jwt_tokens import JwtAccessTokens
from mindos.shared.infrastructure.database import metadata
from mindos.shared.infrastructure.system_clock import SystemClock
from tests.fakes import FakeCache, FakeRateLimiter

SIGNING_KEY = "test-signing-key-" + "x" * 32
GEMINI_KEY = "AIza" + "g" * 35


def provider_api(request: httpx.Request) -> httpx.Response:
    """Stands in for the Gemini model list."""
    if request.url.host == "generativelanguage.googleapis.com":
        if request.headers.get("x-goog-api-key") != GEMINI_KEY:
            return httpx.Response(400, json={"error": {"message": "API key not valid"}})
        return httpx.Response(
            200,
            json={
                "models": [
                    {
                        "name": "models/gemini-3.5-flash",
                        "displayName": "Gemini 3.5 Flash",
                        "supportedGenerationMethods": ["generateContent"],
                    },
                    {
                        "name": "models/gemini-embedding-001",
                        "displayName": "Embedding",
                        "supportedGenerationMethods": ["embedContent"],
                    },
                ]
            },
        )
    return httpx.Response(404)


@pytest.fixture
async def container(tmp_path: Path) -> AsyncIterator[Container]:
    settings = AppSettings(
        _env_file=None,
        database_url=f"sqlite+aiosqlite:///{tmp_path / 'test.db'}",
        auth_signing_key=SIGNING_KEY,
        secrets_master_key=base64.b64encode(os.urandom(32)).decode(),
        gemini_api_key=GEMINI_KEY,
        livekit_url="wss://lk.test",
        livekit_api_key="devkey",
        livekit_api_secret="devsecret-devsecret-devsecret-devsecret",
        log_level="WARNING",
    )
    built = build_container(
        settings,
        cache=FakeCache(),
        rate_limiter=FakeRateLimiter(),
        http=httpx.AsyncClient(transport=httpx.MockTransport(provider_api)),
    )
    async with built.engine.begin() as connection:
        await connection.run_sync(metadata.create_all)
    yield built
    await built.aclose()


@pytest.fixture
async def client(container: Container) -> AsyncIterator[httpx.AsyncClient]:
    app = create_app(container)
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as http:
        yield http


@pytest.fixture
def bearer() -> dict[str, str]:
    """A valid access token for a fresh user id (SQLite doesn't enforce the users FK here)."""
    tokens = JwtAccessTokens(
        SIGNING_KEY, "http://localhost:8000", timedelta(minutes=5), SystemClock()
    )
    issued = tokens.issue(user_id=uuid4(), session_id=uuid4(), display_name="Ada")
    return {"Authorization": f"Bearer {issued.token}"}
