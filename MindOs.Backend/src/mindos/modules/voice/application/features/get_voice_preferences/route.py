"""``GET /api/voice/preferences``."""

from __future__ import annotations

from fastapi import APIRouter, Response

from mindos.modules.voice.application.dtos import VoicePreferencesView
from mindos.modules.voice.application.features.get_voice_preferences.query import (
    GetVoicePreferences,
)
from mindos.shared.presentation.dependencies import MediatorDep, UserDep
from mindos.shared.presentation.responses import respond

router = APIRouter()


@router.get(
    "/preferences", response_model=VoicePreferencesView, summary="Current voice preferences"
)
async def get_voice_preferences(user: UserDep, mediator: MediatorDep) -> Response:
    """Return the caller's voice, speed and thinking-sound choice, plus the voices offered."""
    return respond(await mediator.send(GetVoicePreferences(user_id=user.user_id)))
