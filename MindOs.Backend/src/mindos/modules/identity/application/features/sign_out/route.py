"""``POST /api/auth/signout``."""

from __future__ import annotations

from fastapi import APIRouter, Response

from mindos.modules.identity.application.features.sign_out.command import SignOut
from mindos.shared.presentation.dependencies import MediatorDep, UserDep
from mindos.shared.presentation.responses import respond

router = APIRouter()


@router.post("/signout", status_code=204, summary="Sign out of this device")
async def sign_out(user: UserDep, mediator: MediatorDep) -> Response:
    """End the session the access token belongs to."""
    return respond(await mediator.send(SignOut(user_id=user.user_id, session_id=user.session_id)))
