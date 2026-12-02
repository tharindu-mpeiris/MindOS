"""Voice: session lifecycle, ownership and the start handlers."""

from __future__ import annotations

from datetime import timedelta
from uuid import uuid4

import pytest

from mindos.modules.voice.application.config import VoiceConfig
from mindos.modules.voice.application.features.end_voice_session.command import EndVoiceSession
from mindos.modules.voice.application.features.end_voice_session.handler import (
    EndVoiceSessionHandler,
)
from mindos.modules.voice.application.features.start_guest_session.command import (
    StartGuestSession,
)
from mindos.modules.voice.application.features.start_guest_session.handler import (
    StartGuestSessionHandler,
)
from mindos.modules.voice.application.features.start_voice_session.command import (
    StartVoiceSession,
)
from mindos.modules.voice.application.features.start_voice_session.handler import (
    StartVoiceSessionHandler,
)
from mindos.modules.voice.application.features.sweep_stale_sessions.command import (
    SweepStaleSessions,
)
from mindos.modules.voice.application.features.sweep_stale_sessions.handler import (
    SweepStaleSessionsHandler,
)
from mindos.modules.voice.application.session_grants import SessionGrants
from mindos.modules.voice.domain import SessionMode, SessionStatus, VoiceErrors, VoiceSession
from tests.fakes import FakeClock, FakeTransport, VoiceSessionRepo

CONFIG = VoiceConfig()


def guest_session(clock: FakeClock) -> VoiceSession:
    return VoiceSession.provision(
        mode=SessionMode.GUEST,
        user_id=None,
        device_id="device-1234",
        locale="en-GB",
        time_zone=None,
        now=clock.now(),
        lifetime=CONFIG.guest_lifetime,
    )


def test_lifecycle_rules() -> None:
    clock = FakeClock()
    session = guest_session(clock)
    assert session.activate(clock.now()).is_ok and session.status is SessionStatus.ACTIVE
    assert session.record_turn(420, interrupted=False, now=clock.now()).is_ok
    session.end("declined", clock.now())
    session.end("later", clock.now())
    assert session.end_reason == "declined"
    assert (
        session.record_turn(1, interrupted=False, now=clock.now()).error
        == VoiceErrors.SESSION_ENDED
    )
    assert session.activate(clock.now()).error == VoiceErrors.SESSION_ENDED


def test_owner_must_match_mode() -> None:
    with pytest.raises(ValueError):
        VoiceSession.provision(
            mode=SessionMode.GUEST,
            user_id=uuid4(),
            device_id="d-12345678",
            locale="en",
            time_zone=None,
            now=FakeClock().now(),
            lifetime=timedelta(minutes=1),
        )


async def test_start_replaces_open_session_and_never_sends_secrets() -> None:
    clock, repo, transport, user = FakeClock(), VoiceSessionRepo(), FakeTransport(), uuid4()
    handler = StartVoiceSessionHandler(
        repo, transport, SessionGrants(transport, clock, CONFIG), clock, CONFIG
    )  # type: ignore[arg-type]

    first = await handler.handle(StartVoiceSession(user_id=user, display_name="Ada Lovelace"))
    second = await handler.handle(StartVoiceSession(user_id=user, display_name="Ada Lovelace"))

    assert repo.items[first.value.session_id].end_reason == "replaced"
    assert repo.items[second.value.session_id].status is SessionStatus.PENDING
    metadata = transport.requests[-1].agent_metadata
    assert metadata["userName"] == "Ada" and metadata["mode"] == "signed_in"
    assert set(metadata) == {
        "voiceSessionId",
        "mode",
        "userIdentity",
        "userName",
        "locale",
        "timeZone",
    }


async def test_unconfigured_transport_reports_unavailable() -> None:
    clock, transport = FakeClock(), FakeTransport(configured=False)
    handler = StartGuestSessionHandler(
        VoiceSessionRepo(), transport, SessionGrants(transport, clock, CONFIG), clock, CONFIG
    )  # type: ignore[arg-type]
    result = await handler.handle(StartGuestSession(device_id="device-1234"))
    assert result.error == VoiceErrors.UNAVAILABLE


async def test_only_the_owner_or_worker_can_end_a_session() -> None:
    clock, repo = FakeClock(), VoiceSessionRepo()
    session = guest_session(clock)
    await repo.add(session)
    handler = EndVoiceSessionHandler(repo, clock)  # type: ignore[arg-type]

    stranger = await handler.handle(
        EndVoiceSession(session_id=session.id, device_id="other-device")
    )
    assert stranger.error == VoiceErrors.SESSION_NOT_FOUND
    assert (await handler.handle(EndVoiceSession(session_id=session.id, from_worker=True))).is_ok
    assert session.status is SessionStatus.ENDED


async def test_sweeper_ends_only_expired_sessions() -> None:
    clock, repo = FakeClock(), VoiceSessionRepo()
    old = guest_session(clock)
    clock.advance(CONFIG.guest_lifetime - timedelta(minutes=1))
    fresh = guest_session(clock)
    await repo.add(old)
    await repo.add(fresh)
    clock.advance(timedelta(minutes=2))  # old is past its lifetime; fresh is not

    ended = await SweepStaleSessionsHandler(repo, clock).handle(SweepStaleSessions())  # type: ignore[arg-type]
    assert ended.value == 1
    assert old.end_reason == "stale" and fresh.status is SessionStatus.PENDING


def test_guest_claim_hands_conversation_to_user() -> None:
    clock = FakeClock()
    session = guest_session(clock)
    identity_before = session.participant_identity
    user = uuid4()

    wrong_device = session.claim(user, "someone-else", clock.now(), CONFIG.session_lifetime)
    assert wrong_device.error == VoiceErrors.SESSION_NOT_FOUND

    assert session.claim(user, "device-1234", clock.now(), CONFIG.session_lifetime).is_ok
    assert session.mode is SessionMode.SIGNED_IN and session.user_id == user
    # The desktop is still connected under the same identity.
    assert session.participant_identity == identity_before
    assert session.expires_at == clock.now() + CONFIG.session_lifetime
    # Retrying is harmless; another user can't take it over.
    assert session.claim(user, "device-1234", clock.now(), CONFIG.session_lifetime).is_ok
    other = session.claim(uuid4(), "device-1234", clock.now(), CONFIG.session_lifetime)
    assert other.error == VoiceErrors.SESSION_NOT_FOUND


async def test_claim_ends_the_users_other_open_sessions() -> None:
    from mindos.modules.voice.application.features.claim_voice_session.command import (
        ClaimVoiceSession,
    )
    from mindos.modules.voice.application.features.claim_voice_session.handler import (
        ClaimVoiceSessionHandler,
    )

    clock, repo, user = FakeClock(), VoiceSessionRepo(), uuid4()
    older = VoiceSession.provision(
        mode=SessionMode.SIGNED_IN,
        user_id=user,
        device_id=None,
        locale="en",
        time_zone=None,
        now=clock.now(),
        lifetime=CONFIG.session_lifetime,
    )
    guest = guest_session(clock)
    await repo.add(older)
    await repo.add(guest)

    handler = ClaimVoiceSessionHandler(repo, clock, CONFIG)  # type: ignore[arg-type]
    result = await handler.handle(
        ClaimVoiceSession(session_id=guest.id, user_id=user, device_id="device-1234")
    )
    assert result.is_ok
    assert older.end_reason == "replaced" and guest.status is not SessionStatus.ENDED
