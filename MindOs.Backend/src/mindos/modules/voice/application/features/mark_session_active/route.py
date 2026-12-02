"""``POST /api/voice/sessions/{session_id}/active``."""

from __future__ import annotations

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Header, Response

from mindos.modules.voice.application.features.mark_session_active.command import (
    MarkSessionActive,
)
from mindos.shared.presentation.dependencies import MediatorDep, OptionalUserDep
from mindos.shared.presentation.responses import respond

router = APIRouter()


@router.post("/sessions/{session_id}/active", status_code=204, summary="The desktop joined")
async def mark_session_active(
    session_id: UUID,
    user: OptionalUserDep,
    mediator: MediatorDep,
    device_id: Annotated[str | None, Header(alias="X-Device-Id")] = None,
) -> Response:
    """Mark the session active. Owner only: the signed-in user, or the guest's device."""
    command = MarkSessionActive(
        session_id=session_id, user_id=user.user_id if user else None, device_id=device_id
    )
    return respond(await mediator.send(command))
