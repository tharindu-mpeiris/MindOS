"""``GET /api/auth/desktop/{provider}/start``."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Query, Response
from fastapi.responses import RedirectResponse

from mindos.modules.identity.application.features.start_desktop_sign_in.command import (
    StartDesktopSignIn,
)
from mindos.modules.identity.domain import AuthProvider
from mindos.shared.presentation.dependencies import MediatorDep
from mindos.shared.presentation.responses import respond

router = APIRouter()


@router.get(
    "/desktop/{provider}/start",
    status_code=302,
    summary="Open the provider's sign-in page (system browser)",
)
async def start_desktop_sign_in(
    provider: AuthProvider,
    state: Annotated[str, Query()],
    code_challenge: Annotated[str, Query(alias="codeChallenge")],
    mediator: MediatorDep,
) -> Response:
    """Redirect the browser to the provider. Opened by the desktop, never fetched."""
    result = await mediator.send(
        StartDesktopSignIn(provider=provider, desktop_state=state, code_challenge=code_challenge)
    )
    return RedirectResponse(result.value, status_code=302) if result.is_ok else respond(result)
