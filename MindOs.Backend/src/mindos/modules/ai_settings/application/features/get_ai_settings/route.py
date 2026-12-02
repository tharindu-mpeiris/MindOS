"""``GET /api/ai/settings``."""

from __future__ import annotations

from fastapi import APIRouter, Response

from mindos.modules.ai_settings.application.dtos import AiSettingsView
from mindos.modules.ai_settings.application.features.get_ai_settings.query import GetAiSettings
from mindos.shared.presentation.dependencies import MediatorDep, UserDep
from mindos.shared.presentation.responses import respond

router = APIRouter()


@router.get("/settings", response_model=AiSettingsView, summary="Current AI configuration")
async def get_ai_settings(user: UserDep, mediator: MediatorDep) -> Response:
    """Return the caller's provider, model and which keys are stored."""
    return respond(await mediator.send(GetAiSettings(user_id=user.user_id)))
