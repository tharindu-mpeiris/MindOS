"""Loads a session only for its owner. Shared by every slice that acts on an existing session."""

from __future__ import annotations

from uuid import UUID

from mindos.modules.voice.application.ports import VoiceSessionRepository
from mindos.modules.voice.domain import VoiceErrors, VoiceSession
from mindos.shared.domain import Result


async def load_owned_session(
    sessions: VoiceSessionRepository,
    session_id: UUID,
    *,
    user_id: UUID | None,
    device_id: str | None,
) -> Result[VoiceSession]:
    """Return the session if the caller owns it.

    Someone else's session reports "not found", never "forbidden", so ids can't be probed.

    Args:
        sessions: Session persistence.
        session_id: The session.
        user_id: The signed-in caller, if any.
        device_id: The caller's device id, for guest sessions.

    Returns:
        The session, or ``VoiceErrors.SESSION_NOT_FOUND``.
    """
    session = await sessions.get(session_id)
    if session is None or not session.is_owned_by(user_id, device_id):
        return Result.fail(VoiceErrors.SESSION_NOT_FOUND)
    return Result.ok(session)
