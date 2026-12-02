"""``GET /api/voice/availability``."""

from __future__ import annotations

from fastapi import APIRouter, Response

from mindos.modules.voice.application.dtos import VoiceAvailability
from mindos.modules.voice.application.features.get_voice_availability.query import (
    GetVoiceAvailability,
)
from mindos.shared.presentation.dependencies import MediatorDep
from mindos.shared.presentation.responses import respond

router = APIRouter()


@router.get("/availability", response_model=VoiceAvailability, summary="Whether voice is available")
async def get_voice_availability(mediator: MediatorDep) -> Response:
    """Return whether a conversation can be started."""
    return respond(await mediator.send(GetVoiceAvailability()))
