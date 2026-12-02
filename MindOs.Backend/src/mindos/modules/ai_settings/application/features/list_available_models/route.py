"""``POST /api/ai/models``."""

from __future__ import annotations

from datetime import timedelta

from fastapi import APIRouter, Depends, Response

from mindos.modules.ai_settings.application.dtos import ModelList
from mindos.modules.ai_settings.application.features.list_available_models.query import (
    ListAvailableModels,
    ModelsRequest,
)
from mindos.shared.presentation.dependencies import MediatorDep, UserDep
from mindos.shared.presentation.rate_limit import rate_limited
from mindos.shared.presentation.responses import respond

router = APIRouter()


@router.post(
    "/models",
    response_model=ModelList,
    summary="Models available to a provider key",
    dependencies=[Depends(rate_limited("ai.models", 10, timedelta(minutes=1)))],
)
async def list_available_models(
    body: ModelsRequest, user: UserDep, mediator: MediatorDep
) -> Response:
    """List the provider's chat models for the supplied or stored key."""
    query = ListAvailableModels(user_id=user.user_id, **body.model_dump())
    return respond(await mediator.send(query))
