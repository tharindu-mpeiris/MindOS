"""``GET /api/auth/me``."""

from __future__ import annotations

from fastapi import APIRouter, Response

from mindos.modules.identity.application.dtos import UserView
from mindos.modules.identity.application.features.get_current_user.query import GetCurrentUser
from mindos.shared.presentation.dependencies import MediatorDep, UserDep
from mindos.shared.presentation.responses import respond

router = APIRouter()


@router.get("/me", response_model=UserView, summary="The signed-in user")
async def get_current_user(user: UserDep, mediator: MediatorDep) -> Response:
    """Return the caller's profile."""
    return respond(await mediator.send(GetCurrentUser(user_id=user.user_id)))
