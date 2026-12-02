"""``PUT /api/voice/preferences``."""

from __future__ import annotations

from fastapi import APIRouter, Response

from mindos.modules.voice.application.features.save_voice_preferences.command import (
    SaveVoicePreferences,
    SaveVoicePreferencesRequest,
)
from mindos.shared.presentation.dependencies import MediatorDep, UserDep
from mindos.shared.presentation.responses import respond

router = APIRouter()


@router.put("/preferences", status_code=204, summary="Save voice preferences")
async def save_voice_preferences(
    body: SaveVoicePreferencesRequest, user: UserDep, mediator: MediatorDep
) -> Response:
    """Save the preferences. Takes effect from the next conversation."""
    command = SaveVoicePreferences(user_id=user.user_id, **body.model_dump())
    return respond(await mediator.send(command))
