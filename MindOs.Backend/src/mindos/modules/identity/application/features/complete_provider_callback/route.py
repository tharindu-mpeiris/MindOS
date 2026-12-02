"""``GET /api/auth/callback/{provider}``."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Query, Response
from fastapi.responses import RedirectResponse

from mindos.modules.identity.application.features.complete_provider_callback.command import (
    CompleteProviderCallback,
)
from mindos.modules.identity.domain import AuthProvider
from mindos.shared.presentation.dependencies import MediatorDep
from mindos.shared.presentation.responses import respond

router = APIRouter()


@router.get("/callback/{provider}", status_code=302, summary="Provider redirect target")
async def complete_provider_callback(
    provider: AuthProvider,
    mediator: MediatorDep,
    state: Annotated[str, Query()],
    code: Annotated[str | None, Query()] = None,
    error: Annotated[str | None, Query()] = None,
) -> Response:
    """Finish the provider leg and send the browser back to the desktop app."""
    result = await mediator.send(
        CompleteProviderCallback(provider=provider, state=state, code=code, error=error)
    )
    return RedirectResponse(result.value, status_code=302) if result.is_ok else respond(result)
