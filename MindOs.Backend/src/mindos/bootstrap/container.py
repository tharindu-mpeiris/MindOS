"""The composition root: the one place shared services are created and modules are wired."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import timedelta

import httpx
from fastapi import APIRouter
from redis.asyncio import Redis
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from mindos.bootstrap.settings import AppSettings
from mindos.modules.ai_settings import module as ai_settings_module
from mindos.modules.ai_settings.application.config import AiDefaults
from mindos.modules.identity import module as identity_module
from mindos.modules.identity.application.config import IdentityConfig
from mindos.modules.voice import module as voice_module
from mindos.modules.voice.application.config import VoiceDefaults
from mindos.shared.application import (
    AccessTokenVerifier,
    Cache,
    LoggingBehavior,
    Mediator,
    RateLimiter,
    TransactionBehavior,
    ValidationBehavior,
    ValidatorRegistry,
)
from mindos.shared.infrastructure.database import (
    SqlScope,
    create_engine,
    create_session_factory,
    sql_scope_factory,
)
from mindos.shared.infrastructure.envelope_cipher import EnvelopeCipher
from mindos.shared.infrastructure.http_client import create_http_client
from mindos.shared.infrastructure.module_context import ModuleContext
from mindos.shared.infrastructure.redis_cache import RedisCache
from mindos.shared.infrastructure.redis_rate_limiter import RedisRateLimiter
from mindos.shared.infrastructure.system_clock import SystemClock


@dataclass(slots=True)
class Container:
    """Every long-lived service of one process.

    Satisfies :class:`~mindos.shared.presentation.dependencies.AppServices`, so routes reach
    the mediator, limiter and token verifier through ``app.state.services``.

    Attributes:
        settings: The configuration it was built from.
        engine: Database engine.
        session_factory: Creates ORM sessions.
        mediator: Entry point into every use case.
        rate_limiter: Shared limiter.
        token_verifier: Checks bearer tokens.
        routers: Every module's router, for the API entry point.
        redis: The Redis client, when Redis-backed adapters are in use.
        http: Shared outbound HTTP client.
    """

    settings: AppSettings
    engine: AsyncEngine
    session_factory: async_sessionmaker[AsyncSession]
    mediator: Mediator[SqlScope]
    rate_limiter: RateLimiter
    token_verifier: AccessTokenVerifier
    routers: list[APIRouter]
    redis: Redis | None
    http: httpx.AsyncClient
    _closed: bool = field(default=False)

    async def aclose(self) -> None:
        """Release connections. Safe to call twice."""
        if self._closed:
            return
        self._closed = True
        await self.http.aclose()
        if self.redis is not None:
            await self.redis.aclose()
        await self.engine.dispose()


def build_container(
    settings: AppSettings,
    *,
    cache: Cache | None = None,
    rate_limiter: RateLimiter | None = None,
    http: httpx.AsyncClient | None = None,
) -> Container:
    """Create shared services and register every module.

    Args:
        settings: Configuration.
        cache: Override the Redis cache (tests pass an in-memory one).
        rate_limiter: Override the Redis limiter.
        http: Override the outbound HTTP client (tests pass a mocked transport).

    Returns:
        The wired container.
    """
    engine = create_engine(settings.database_url, pool_size=settings.database_pool_size)
    session_factory = create_session_factory(engine)
    redis: Redis | None = None
    if cache is None or rate_limiter is None:
        redis = Redis.from_url(settings.redis_url)
    shared_cache: Cache = cache or RedisCache(_require(redis))
    limiter: RateLimiter = rate_limiter or RedisRateLimiter(_require(redis))

    validators = ValidatorRegistry()
    mediator: Mediator[SqlScope] = Mediator(
        sql_scope_factory(session_factory),
        [LoggingBehavior(), ValidationBehavior(validators), TransactionBehavior()],
    )
    context = ModuleContext(
        mediator=mediator,
        validators=validators,
        cache=shared_cache,
        rate_limiter=limiter,
        cipher=EnvelopeCipher(
            settings.secrets_master_key.get_secret_value(), settings.secrets_master_key_id
        ),
        clock=SystemClock(),
        http=http or create_http_client(),
    )

    identity = identity_module.register(context, _identity_settings(settings))
    routers = [
        identity.router,
        ai_settings_module.register(context, _ai_settings(settings)),
        voice_module.register(context, _voice_settings(settings)),
    ]
    return Container(
        settings=settings,
        engine=engine,
        session_factory=session_factory,
        mediator=mediator,
        rate_limiter=limiter,
        token_verifier=identity.token_verifier,
        routers=routers,
        redis=redis,
        http=context.http,
    )


def _identity_settings(s: AppSettings) -> identity_module.IdentitySettings:
    return identity_module.IdentitySettings(
        signing_key=s.auth_signing_key.get_secret_value(),
        public_base_url=s.public_base_url,
        access_token_lifetime=s.access_token_lifetime,
        google_client_id=s.google_client_id,
        google_client_secret=s.google_client_secret.get_secret_value(),
        microsoft_client_id=s.microsoft_client_id,
        microsoft_client_secret=s.microsoft_client_secret.get_secret_value(),
        microsoft_tenant=s.microsoft_tenant,
        policy=IdentityConfig(
            desktop_redirect_uri=s.desktop_redirect_uri,
            session_lifetime=timedelta(days=s.session_days),
        ),
    )


def _ai_settings(s: AppSettings) -> ai_settings_module.AiSettingsSettings:
    return ai_settings_module.AiSettingsSettings(
        defaults=AiDefaults(
            model=s.default_chat_model,
            gemini_api_key=s.gemini_api_key.get_secret_value(),
            inference_model=s.inference_fallback_model,
        ),
        catalog_ttl=timedelta(minutes=s.model_catalog_minutes),
    )


def _voice_settings(s: AppSettings) -> voice_module.VoiceSettings:
    return voice_module.VoiceSettings(
        livekit_url=s.livekit_url,
        livekit_api_key=s.livekit_api_key,
        livekit_api_secret=s.livekit_api_secret.get_secret_value(),
        agent_name=s.voice_agent_name,
        # The configured voice is the default and is always offered.
        voice_defaults=VoiceDefaults(voice=s.voice_tts_voice),
    )


def _require(redis: Redis | None) -> Redis:
    if redis is None:
        raise RuntimeError("A Redis-backed adapter was requested but no Redis client exists.")
    return redis
