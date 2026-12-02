"""The voice session aggregate."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta
from uuid import UUID, uuid4

from mindos.modules.voice.domain.errors import VoiceErrors
from mindos.modules.voice.domain.session_mode import SessionMode, SessionStatus
from mindos.modules.voice.domain.voice_turn import VoiceTurn
from mindos.shared.domain import AggregateRoot, DomainEvent, Result


@dataclass(frozen=True, slots=True, kw_only=True)
class VoiceSessionEnded(DomainEvent):
    """A conversation finished."""

    session_id: UUID
    mode: SessionMode
    reason: str
    turns: int


@dataclass(frozen=True, slots=True, kw_only=True)
class VoiceSessionClaimed(DomainEvent):
    """A guest signed in mid-conversation; the session now belongs to them."""

    session_id: UUID
    user_id: UUID


class VoiceSession(AggregateRoot[UUID]):
    """One conversation in one LiveKit room.

    Transitions are enforced here: a session can be activated only while pending, turns are
    recorded only before it ends, and ending is idempotent so client and worker can both
    report it without racing each other.

    Attributes:
        user_id: The signed-in user, or ``None`` for a guest.
        device_id: The desktop's install id for guests (ownership check), else ``None``.
        mode: Guest or signed-in.
        status: Where it is in its lifecycle.
        room_name: The LiveKit room, unique.
        locale: Spoken locale, e.g. ``en-GB``.
        time_zone: IANA zone of the desktop, for a natural greeting.
        started_at: When the grant was issued.
        expires_at: After this, the sweeper ends it.
        activated_at: When the desktop joined.
        ended_at: When it ended.
        end_reason: Why it ended.
        turns: Reported agent replies.
    """

    user_id: UUID | None
    device_id: str | None
    mode: SessionMode
    status: SessionStatus
    room_name: str
    locale: str
    time_zone: str | None
    started_at: datetime
    expires_at: datetime
    activated_at: datetime | None
    ended_at: datetime | None
    end_reason: str | None
    turns: list[VoiceTurn]

    def __init__(
        self,
        id: UUID,  # noqa: A002
        *,
        user_id: UUID | None,
        device_id: str | None,
        mode: SessionMode,
        locale: str,
        time_zone: str | None,
        started_at: datetime,
        expires_at: datetime,
    ) -> None:
        super().__init__(id)
        self.user_id = user_id
        self.device_id = device_id
        self.mode = mode
        self.status = SessionStatus.PENDING
        self.room_name = f"mindos-{id.hex}"
        self.locale = locale
        self.time_zone = time_zone
        self.started_at = started_at
        self.expires_at = expires_at
        self.activated_at = None
        self.ended_at = None
        self.end_reason = None
        self.turns = []

    @classmethod
    def provision(
        cls,
        *,
        mode: SessionMode,
        user_id: UUID | None,
        device_id: str | None,
        locale: str,
        time_zone: str | None,
        now: datetime,
        lifetime: timedelta,
    ) -> VoiceSession:
        """Create a pending session.

        Args:
            mode: Guest or signed-in.
            user_id: Required for signed-in sessions.
            device_id: Required for guest sessions.
            locale: Spoken locale.
            time_zone: Desktop time zone.
            now: Current instant.
            lifetime: How long before the sweeper may end it.

        Returns:
            The session.

        Raises:
            ValueError: If the owner doesn't match the mode. That's a programming error.
        """
        if (mode is SessionMode.SIGNED_IN) != (user_id is not None):
            raise ValueError("Signed-in sessions need a user; guest sessions must not have one.")
        if mode is SessionMode.GUEST and not device_id:
            raise ValueError("Guest sessions need a device id.")
        return cls(
            uuid4(),
            user_id=user_id,
            device_id=device_id,
            mode=mode,
            locale=locale,
            time_zone=time_zone,
            started_at=now,
            expires_at=now + lifetime,
        )

    @property
    def participant_identity(self) -> str:
        """The desktop's identity in the room; the agent listens only to it.

        Derived from the session, not the user, so it stays the same when a guest signs in
        mid-conversation (:meth:`claim`) while the desktop is still connected.
        """
        return f"desktop-{self.id}"

    def is_owned_by(self, user_id: UUID | None, device_id: str | None) -> bool:
        """Whether a caller may act on this session.

        Args:
            user_id: The signed-in caller, if any.
            device_id: The caller's ``X-Device-Id``, for guest sessions.
        """
        if self.user_id is not None:
            return self.user_id == user_id
        return device_id is not None and device_id == self.device_id

    def activate(self, now: datetime) -> Result[None]:
        """Mark the room as joined. Repeating it is harmless."""
        if self.status is SessionStatus.ENDED:
            return Result.fail(VoiceErrors.SESSION_ENDED)
        if self.status is SessionStatus.PENDING:
            self.status = SessionStatus.ACTIVE
            self.activated_at = now
        return Result.ok(None)

    def claim(
        self, user_id: UUID, device_id: str | None, now: datetime, lifetime: timedelta
    ) -> Result[None]:
        """Attach a guest conversation to a user who just signed in, without hanging up.

        Only the device that started the guest session may claim it. Claiming a session the
        same user already owns is a no-op, so a retried request succeeds.

        Args:
            user_id: The user who signed in.
            device_id: The caller's ``X-Device-Id``; must match the guest session's.
            now: Current instant.
            lifetime: The signed-in session lifetime, applied from now.

        Returns:
            Success, ``VoiceErrors.SESSION_ENDED``, or ``VoiceErrors.SESSION_NOT_FOUND`` when
            the caller doesn't own the session (never "forbidden", so ids can't be probed).
        """
        if self.status is SessionStatus.ENDED:
            return Result.fail(VoiceErrors.SESSION_ENDED)
        if self.mode is SessionMode.SIGNED_IN:
            return (
                Result.ok(None)
                if self.user_id == user_id
                else Result.fail(VoiceErrors.SESSION_NOT_FOUND)
            )
        if device_id is None or device_id != self.device_id:
            return Result.fail(VoiceErrors.SESSION_NOT_FOUND)

        self.user_id = user_id
        self.mode = SessionMode.SIGNED_IN
        self.expires_at = now + lifetime
        self._raise(VoiceSessionClaimed(session_id=self.id, user_id=user_id, occurred_at=now))
        return Result.ok(None)

    def record_turn(
        self, first_audio_ms: int | None, interrupted: bool, now: datetime
    ) -> Result[None]:
        """Record one agent reply.

        Args:
            first_audio_ms: Measured latency, if any.
            interrupted: Whether the user barged in.
            now: Current instant.
        """
        if self.status is SessionStatus.ENDED:
            return Result.fail(VoiceErrors.SESSION_ENDED)
        self.turns.append(VoiceTurn(uuid4(), first_audio_ms, interrupted, now))
        return Result.ok(None)

    def end(self, reason: str, now: datetime) -> None:
        """End the session. Ending an ended session keeps the first reason.

        Args:
            reason: Short machine reason, e.g. ``user_left``, ``stale``, ``declined``.
            now: Current instant.
        """
        if self.status is SessionStatus.ENDED:
            return
        self.status = SessionStatus.ENDED
        self.ended_at = now
        self.end_reason = reason[:64]
        self._raise(
            VoiceSessionEnded(
                session_id=self.id,
                mode=self.mode,
                reason=self.end_reason,
                turns=len(self.turns),
                occurred_at=now,
            )
        )

    def is_stale(self, now: datetime) -> bool:
        """Whether the session outlived its lifetime without ending."""
        return self.status is not SessionStatus.ENDED and now >= self.expires_at
