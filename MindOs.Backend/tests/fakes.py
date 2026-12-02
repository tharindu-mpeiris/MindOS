"""Test doubles reused by every test. One fake per port, written once."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Any

from pydantic import TypeAdapter

from mindos.modules.ai_settings.application.ports import ModelInfo
from mindos.modules.voice.application.ports import VoiceGrant, VoiceGrantRequest
from mindos.shared.application import RateLimitDecision
from mindos.shared.domain import Result


class FakeClock:
    """A clock that only moves when told to."""

    def __init__(self, start: datetime | None = None) -> None:
        self.current = start or datetime(2026, 12, 1, 9, 0, tzinfo=UTC)

    def now(self) -> datetime:
        return self.current

    def advance(self, delta: timedelta) -> None:
        self.current += delta


class InMemoryRepository[TAggregate: Any, TId]:
    """Generic repository over a dict, plus a ``where`` helper for the extra lookups."""

    def __init__(self) -> None:
        self.items: dict[Any, TAggregate] = {}

    async def get(self, id: TId) -> TAggregate | None:  # noqa: A002
        return self.items.get(id)

    async def add(self, aggregate: TAggregate) -> None:
        self.items[aggregate.id] = aggregate

    async def remove(self, aggregate: TAggregate) -> None:
        self.items.pop(aggregate.id, None)

    def where(self, predicate: Any) -> list[TAggregate]:
        return [item for item in self.items.values() if predicate(item)]


class UserRepo(InMemoryRepository[Any, Any]):
    async def find_by_external(self, provider: Any, subject: str) -> Any:
        return next(iter(self.where(lambda u: u.is_linked(provider, subject))), None)

    async def find_by_email(self, email: str) -> Any:
        return next(iter(self.where(lambda u: u.email == email)), None)


class AiConfigRepo(InMemoryRepository[Any, Any]):
    async def find_by_user(self, user_id: Any) -> Any:
        return next(iter(self.where(lambda c: c.user_id == user_id)), None)


class VoiceSessionRepo(InMemoryRepository[Any, Any]):
    async def find_open_for_user(self, user_id: Any) -> list[Any]:
        return self.where(lambda s: s.user_id == user_id and s.status != "ended")

    async def find_stale(self, now: datetime, limit: int) -> list[Any]:
        return self.where(lambda s: s.is_stale(now))[:limit]


class VoicePreferencesRepo(InMemoryRepository[Any, Any]):
    async def find_by_user(self, user_id: Any) -> Any:
        return next(iter(self.where(lambda p: p.user_id == user_id)), None)


class FakeCache:
    """In-memory cache that serialises like the real one, so type mistakes still show."""

    def __init__(self) -> None:
        self.store: dict[str, bytes] = {}

    async def get[T](self, key: str, type_: type[T]) -> T | None:
        raw = self.store.get(key)
        return None if raw is None else TypeAdapter(type_).validate_json(raw)

    async def set(self, key: str, value: object, ttl: timedelta) -> None:
        self.store[key] = TypeAdapter(type(value)).dump_json(value)

    async def take[T](self, key: str, type_: type[T]) -> T | None:
        raw = self.store.pop(key, None)
        return None if raw is None else TypeAdapter(type_).validate_json(raw)

    async def delete(self, key: str) -> None:
        self.store.pop(key, None)


class FakeRateLimiter:
    def __init__(self, allow: bool = True) -> None:
        self.allow = allow

    async def hit(self, key: str, limit: int, window: timedelta) -> RateLimitDecision:
        return RateLimitDecision(self.allow, 0 if self.allow else 42)


class FakeUnitOfWork:
    def __init__(self) -> None:
        self.commits = 0
        self.rollbacks = 0

    async def commit(self) -> None:
        self.commits += 1

    async def rollback(self) -> None:
        self.rollbacks += 1


class FakeScope:
    def __init__(self) -> None:
        self.unit_of_work = FakeUnitOfWork()


class FakeCatalog:
    """Accepts one key and lists fixed models."""

    def __init__(self, valid_key: str, models: list[str]) -> None:
        self.valid_key = valid_key
        self.models = [ModelInfo(id=m, display_name=m) for m in models]
        self.calls = 0

    async def list_models(self, api_key: str) -> Result[list[ModelInfo]]:
        from mindos.modules.ai_settings.domain import AiSettingsErrors

        self.calls += 1
        if api_key != self.valid_key:
            return Result.fail(AiSettingsErrors.KEY_INVALID)
        return Result.ok(self.models)


class FakeTransport:
    def __init__(self, configured: bool = True) -> None:
        self.is_configured = configured
        self.requests: list[VoiceGrantRequest] = []

    def issue_grant(self, request: VoiceGrantRequest, now: datetime) -> VoiceGrant:
        self.requests.append(request)
        return VoiceGrant(url="wss://lk.test", token="token", expires_at=now + request.ttl)
