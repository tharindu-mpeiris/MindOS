"""What the composition root hands each module when it registers."""

from __future__ import annotations

from dataclasses import dataclass

import httpx

from mindos.shared.application import Cache, Mediator, RateLimiter, SecretCipher, ValidatorRegistry
from mindos.shared.domain import Clock
from mindos.shared.infrastructure.database import SqlScope


@dataclass(frozen=True, slots=True)
class ModuleContext:
    """Shared services a module wires its handlers and adapters with.

    A module's ``register`` function receives this plus its own config, registers its
    handler factories and validators, and returns its router. Modules never construct
    shared services themselves, so there is exactly one Redis client, one HTTP pool and
    one mediator per process.

    Attributes:
        mediator: Where handler factories are registered.
        validators: Where validators are registered.
        cache: Shared typed cache.
        rate_limiter: Shared limiter.
        cipher: Secret encryption.
        clock: Time source.
        http: Shared outbound HTTP client.
    """

    mediator: Mediator[SqlScope]
    validators: ValidatorRegistry
    cache: Cache
    rate_limiter: RateLimiter
    cipher: SecretCipher
    clock: Clock
    http: httpx.AsyncClient
