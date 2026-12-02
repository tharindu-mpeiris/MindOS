"""``POST /api/voice/sessions``."""

from __future__ import annotations

from datetime import timedelta

from fastapi import APIRouter, Depends, Response

from mindos.modules.voice.application.dtos import SessionRequest, VoiceSessionGrant
from mindos.modules.voice.application.features.start_voice_session.command import (
    StartVoiceSession,
)
from mindos.shared.presentation.dependencies import MediatorDep, UserDep
from mindos.shared.presentation.rate_limit import rate_limited
from mindos.shared.presentation.responses import respond

router = APIRouter()


@router.post(
    "/sessions",
    status_code=201,
    response_model=VoiceSessionGrant,
    summary="Start a signed-in conversation",
    dependencies=[Depends(rate_limited("voice.start", 6, timedelta(minutes=1)))],
)
async def start_voice_session(
    body: SessionRequest, user: UserDep, mediator: MediatorDep
) -> Response:
    """Provision a session and return its join token."""
    command = StartVoiceSession(
        user_id=user.user_id, display_name=user.display_name, **body.model_dump()
    )
    return respond(await mediator.send(command), status_code=201)
