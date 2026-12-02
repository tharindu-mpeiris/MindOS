"""``POST /api/voice/guest-sessions``."""

from __future__ import annotations

from datetime import timedelta
from typing import Annotated

from fastapi import APIRouter, Depends, Header, Response

from mindos.modules.voice.application.dtos import SessionRequest, VoiceSessionGrant
from mindos.modules.voice.application.features.start_guest_session.command import (
    StartGuestSession,
)
from mindos.shared.presentation.dependencies import MediatorDep
from mindos.shared.presentation.rate_limit import by_ip_and_device, rate_limited
from mindos.shared.presentation.responses import respond

router = APIRouter()


@router.post(
    "/guest-sessions",
    status_code=201,
    response_model=VoiceSessionGrant,
    summary="Start an anonymous conversation (no sign-in needed)",
    dependencies=[
        Depends(rate_limited("voice.guest", 5, timedelta(minutes=10), key=by_ip_and_device))
    ],
)
async def start_guest_session(
    body: SessionRequest,
    device_id: Annotated[str, Header(alias="X-Device-Id")],
    mediator: MediatorDep,
) -> Response:
    """Provision an anonymous conversation. Sign-in is only needed to change settings."""
    command = StartGuestSession(device_id=device_id, **body.model_dump())
    return respond(await mediator.send(command), status_code=201)
