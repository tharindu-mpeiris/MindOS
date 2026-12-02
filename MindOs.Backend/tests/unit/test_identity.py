"""Identity: session rotation, PKCE exchange and the provider callback."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from urllib.parse import parse_qs, urlparse
from uuid import uuid4

from mindos.modules.identity.application.config import IdentityConfig
from mindos.modules.identity.application.features.complete_provider_callback.command import (
    CompleteProviderCallback,
)
from mindos.modules.identity.application.features.complete_provider_callback.handler import (
    CompleteProviderCallbackHandler,
)
from mindos.modules.identity.application.features.exchange_desktop_code.command import (
    ExchangeDesktopCode,
)
from mindos.modules.identity.application.features.exchange_desktop_code.handler import (
    ExchangeDesktopCodeHandler,
)
from mindos.modules.identity.application.features.refresh_session.command import RefreshSession
from mindos.modules.identity.application.features.refresh_session.handler import (
    RefreshSessionHandler,
)
from mindos.modules.identity.application.pending import DesktopCode, PendingSignIn
from mindos.modules.identity.application.ports import ExternalIdentity, ProviderInfo
from mindos.modules.identity.application.secrets import RefreshToken, pkce_challenge, sha256
from mindos.modules.identity.application.session_starter import SessionStarter
from mindos.modules.identity.domain import AuthProvider, IdentityErrors, User, UserSession
from mindos.modules.identity.infrastructure.jwt_tokens import JwtAccessTokens
from mindos.shared.domain import Result
from tests.fakes import FakeCache, FakeClock, FakeUnitOfWork, InMemoryRepository, UserRepo

VERIFIER = "v" * 64
CONFIG = IdentityConfig()


def make_user(clock: FakeClock) -> User:
    return User.register(
        email="Ada@Example.com",
        display_name="Ada  Lovelace",
        provider=AuthProvider.GOOGLE,
        subject="g-1",
        now=clock.now(),
    )


def make_starter(
    clock: FakeClock, sessions: InMemoryRepository[UserSession, object]
) -> SessionStarter:
    tokens = JwtAccessTokens("k" * 40, "http://test", timedelta(minutes=15), clock)
    return SessionStarter(sessions, tokens, clock, CONFIG)  # type: ignore[arg-type]


def test_register_normalises_email_and_name() -> None:
    user = make_user(FakeClock())
    assert user.email == "ada@example.com"
    assert user.display_name == "Ada Lovelace"
    assert [e.name for e in user.pull_events()] == ["UserRegistered"]


def test_rotation_replaces_token_and_detects_reuse() -> None:
    clock = FakeClock()
    session = UserSession.start(
        user_id=uuid4(), token_hash=sha256("one"), now=clock.now(), lifetime=timedelta(days=1)
    )
    assert session.rotate(
        presented_hash=sha256("one"),
        new_hash=sha256("two"),
        now=clock.now(),
        lifetime=timedelta(days=1),
    ).is_ok

    replay = session.rotate(
        presented_hash=sha256("one"),
        new_hash=sha256("three"),
        now=clock.now(),
        lifetime=timedelta(days=1),
    )
    assert replay.error == IdentityErrors.SESSION_REVOKED
    assert session.revoked_reason == "token_reused"
    assert not session.is_active(clock.now())


def test_expired_session_cannot_rotate() -> None:
    clock = FakeClock()
    session = UserSession.start(
        user_id=uuid4(), token_hash=sha256("a"), now=clock.now(), lifetime=timedelta(hours=1)
    )
    clock.advance(timedelta(hours=2))
    result = session.rotate(
        presented_hash=sha256("a"),
        new_hash=sha256("b"),
        now=clock.now(),
        lifetime=timedelta(hours=1),
    )
    assert result.error == IdentityErrors.SESSION_INVALID


async def test_exchange_requires_matching_verifier_and_is_single_use() -> None:
    clock, cache, users, sessions = FakeClock(), FakeCache(), UserRepo(), InMemoryRepository()
    user = make_user(clock)
    await users.add(user)
    handler = ExchangeDesktopCodeHandler(cache, users, make_starter(clock, sessions))  # type: ignore[arg-type]

    await cache.set(
        DesktopCode.cache_key("c" * 20),
        DesktopCode(user_id=user.id, code_challenge=pkce_challenge(VERIFIER)),
        timedelta(minutes=1),
    )
    wrong = await handler.handle(ExchangeDesktopCode(code="c" * 20, code_verifier="w" * 64))
    assert wrong.error == IdentityErrors.PKCE_MISMATCH
    # The code was burned by the failed attempt.
    retry = await handler.handle(ExchangeDesktopCode(code="c" * 20, code_verifier=VERIFIER))
    assert retry.error == IdentityErrors.INVALID_CODE

    await cache.set(
        DesktopCode.cache_key("d" * 20),
        DesktopCode(user_id=user.id, code_challenge=pkce_challenge(VERIFIER)),
        timedelta(minutes=1),
    )
    tokens = await handler.handle(ExchangeDesktopCode(code="d" * 20, code_verifier=VERIFIER))
    assert tokens.is_ok and tokens.value.user.email == "ada@example.com"
    assert len(sessions.items) == 1


async def test_refresh_reuse_revocation_is_committed() -> None:
    clock, users, sessions, uow = FakeClock(), UserRepo(), InMemoryRepository(), FakeUnitOfWork()
    user = make_user(clock)
    await users.add(user)
    starter = make_starter(clock, sessions)
    first = await starter.start(user)
    handler = RefreshSessionHandler(sessions, users, starter, uow, clock, CONFIG)  # type: ignore[arg-type]

    second = await handler.handle(RefreshSession(refresh_token=first.refresh_token))
    assert second.is_ok and second.value.refresh_token != first.refresh_token

    replay = await handler.handle(RefreshSession(refresh_token=first.refresh_token))
    assert replay.error == IdentityErrors.SESSION_REVOKED
    assert uow.commits == 1
    session_id = RefreshToken.parse(first.refresh_token).session_id  # type: ignore[union-attr]
    assert sessions.items[session_id].revoked_reason == "token_reused"


class StubGateway:
    def __init__(self, identity: ExternalIdentity) -> None:
        self.identity = identity

    def configured_providers(self) -> list[ProviderInfo]:
        return [ProviderInfo(AuthProvider.GOOGLE, "Google")]

    def authorization_url(
        self, provider: AuthProvider, *, state: str, nonce: str, code_challenge: str
    ) -> str:
        return "https://idp.test/authorize"

    async def exchange_code(
        self, provider: AuthProvider, *, code: str, code_verifier: str, nonce: str
    ) -> Result[ExternalIdentity]:
        return Result.ok(self.identity)


async def test_callback_links_verified_email_and_returns_deep_link() -> None:
    clock, cache, users = FakeClock(), FakeCache(), UserRepo()
    existing = make_user(clock)
    await users.add(existing)
    identity = ExternalIdentity(AuthProvider.MICROSOFT, "ms-9", "ada@example.com", True, "Ada")
    handler = CompleteProviderCallbackHandler(StubGateway(identity), users, cache, clock, CONFIG)  # type: ignore[arg-type]
    pending = PendingSignIn(
        provider=AuthProvider.MICROSOFT,
        desktop_state="desk-state-123456",
        code_challenge=pkce_challenge(VERIFIER),
        nonce="n",
        verifier="v" * 64,
    )
    await cache.set(PendingSignIn.cache_key("s"), pending, timedelta(minutes=5))

    result = await handler.handle(
        CompleteProviderCallback(provider=AuthProvider.MICROSOFT, state="s", code="abc")
    )
    link = urlparse(result.value)
    query = parse_qs(link.query)
    assert link.scheme == "mindos" and query["state"] == ["desk-state-123456"]
    assert "code" in query and len(users.items) == 1
    assert existing.is_linked(AuthProvider.MICROSOFT, "ms-9")


async def test_callback_with_unknown_state_fails() -> None:
    clock = FakeClock()
    identity = ExternalIdentity(AuthProvider.GOOGLE, "g", "a@b.c", True, None)
    handler = CompleteProviderCallbackHandler(
        StubGateway(identity), UserRepo(), FakeCache(), clock, CONFIG
    )  # type: ignore[arg-type]
    result = await handler.handle(
        CompleteProviderCallback(provider=AuthProvider.GOOGLE, state="nope", code="x")
    )
    assert result.error == IdentityErrors.INVALID_STATE


def test_access_tokens_round_trip_and_reject_tampering() -> None:
    # PyJWT checks expiry against the real clock, so issue "now".
    clock = FakeClock(datetime.now(UTC))
    tokens = JwtAccessTokens("k" * 40, "http://test", timedelta(minutes=15), clock)
    user_id, session_id = uuid4(), uuid4()
    issued = tokens.issue(user_id=user_id, session_id=session_id, display_name="Ada")
    verified = tokens.verify(issued.token)
    assert (
        verified is not None and verified.user_id == user_id and verified.session_id == session_id
    )
    assert tokens.verify(issued.token[:-2] + "xx") is None
    other = JwtAccessTokens("z" * 40, "http://test", timedelta(minutes=15), clock)
    assert other.verify(issued.token) is None
