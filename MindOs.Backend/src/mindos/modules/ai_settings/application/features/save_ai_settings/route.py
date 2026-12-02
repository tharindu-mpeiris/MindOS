"""``PUT /api/ai/settings``."""

from __future__ import annotations

from fastapi import APIRouter, Response

from mindos.modules.ai_settings.application.features.save_ai_settings.command import (
    SaveAiSettings,
    SaveAiSettingsRequest,
)
from mindos.shared.presentation.dependencies import MediatorDep, UserDep
from mindos.shared.presentation.responses import respond

router = APIRouter()


@router.put("/settings", status_code=204, summary="Save provider, model and key")
async def save_ai_settings(
    body: SaveAiSettingsRequest, user: UserDep, mediator: MediatorDep
) -> Response:
    """Save the configuration. Takes effect from the next conversation."""
    command = SaveAiSettings(user_id=user.user_id, **body.model_dump())
    return respond(await mediator.send(command))
