"""``POST /api/voice/sessions/{session_id}/claim``."""

from __future__ import annotations

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Header, Response

from mindos.modules.voice.application.features.claim_voice_session.command import (
    ClaimVoiceSession,
)
from mindos.shared.presentation.dependencies import MediatorDep, UserDep
from mindos.shared.presentation.responses import respond

router = APIRouter()


@router.post(
    "/sessions/{session_id}/claim",
    status_code=204,
    summary="Hand a guest conversation to the user who just signed in",
)
async def claim_voice_session(
    session_id: UUID,
    user: UserDep,
    device_id: Annotated[str, Header(alias="X-Device-Id")],
    mediator: MediatorDep,
) -> Response:
    """Claim the guest session. Needs both the new bearer token and the original device id."""
    command = ClaimVoiceSession(
        session_id=session_id,
        user_id=user.user_id,
        device_id=device_id,
        display_name=user.display_name,
    )
    return respond(await mediator.send(command))
