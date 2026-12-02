"""``POST /api/voice/sessions/{session_id}/end``."""

from __future__ import annotations

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Header, Response

from mindos.modules.voice.application.features.end_voice_session.command import (
    EndSessionRequest,
    EndVoiceSession,
)
from mindos.shared.presentation.dependencies import MediatorDep, OptionalUserDep
from mindos.shared.presentation.responses import respond

router = APIRouter()


@router.post("/sessions/{session_id}/end", status_code=204, summary="End a conversation")
async def end_voice_session(
    session_id: UUID,
    body: EndSessionRequest,
    user: OptionalUserDep,
    mediator: MediatorDep,
    device_id: Annotated[str | None, Header(alias="X-Device-Id")] = None,
) -> Response:
    """End the session. Owner only."""
    command = EndVoiceSession(
        session_id=session_id,
        user_id=user.user_id if user else None,
        device_id=device_id,
        reason=body.reason,
    )
    return respond(await mediator.send(command))
