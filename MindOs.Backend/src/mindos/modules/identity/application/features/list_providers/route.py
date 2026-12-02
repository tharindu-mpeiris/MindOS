"""``GET /api/auth/providers``."""

from __future__ import annotations

from fastapi import APIRouter, Response

from mindos.modules.identity.application.features.list_providers.query import (
    ListProviders,
    ProviderList,
)
from mindos.shared.presentation.dependencies import MediatorDep
from mindos.shared.presentation.responses import respond

router = APIRouter()


@router.get("/providers", response_model=ProviderList, summary="Sign-in providers on offer")
async def list_providers(mediator: MediatorDep) -> Response:
    """Return the providers the login window should show."""
    return respond(await mediator.send(ListProviders()))
