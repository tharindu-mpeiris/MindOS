"""The HTTP entry point: ``uvicorn mindos.bootstrap.api:create_app --factory``."""

from __future__ import annotations

import asyncio
import contextlib
import logging
import time
import uuid
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import ValidationError
from sqlalchemy import text
from starlette.exceptions import HTTPException as StarletteHTTPException

from mindos.bootstrap.container import Container, build_container
from mindos.bootstrap.logging import configure_logging
from mindos.bootstrap.settings import AppSettings
from mindos.modules.voice.contracts import SweepStaleSessions
from mindos.shared.domain import Error, ErrorKind
from mindos.shared.presentation.responses import ProblemError, problem_response

_log = logging.getLogger("mindos.http")


def create_app(container: Container | None = None) -> FastAPI:
    """Build the FastAPI application.

    Args:
        container: A pre-built container (tests pass one with fakes). Built from the
            environment when omitted.

    Returns:
        The application, with every module's routes mounted.
    """
    services = container or build_container(AppSettings.model_validate({}))
    configure_logging(services.settings.log_level)

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        sweeper = asyncio.create_task(_sweep_forever(services))
        try:
            yield
        finally:
            sweeper.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await sweeper
            await services.aclose()

    app = FastAPI(
        title="MindOS Backend",
        version="0.1.0",
        summary="Modular monolith serving the MindOS desktop robot.",
        lifespan=lifespan,
    )
    app.state.services = services
    app.add_middleware(
        CORSMiddleware,
        allow_origins=services.settings.cors_origins,
        allow_methods=["GET", "POST", "PUT"],
        allow_headers=["Authorization", "Content-Type", "X-Device-Id", "X-Request-Id"],
    )
    app.middleware("http")(_request_context)
    _register_error_handlers(app)
    for router in services.routers:
        app.include_router(router)
    _register_health(app, services)
    return app


async def _request_context(
    request: Request, call_next: Callable[[Request], Awaitable[Response]]
) -> Response:
    """Tag each request with an id, and log method, route, status and duration (never bodies)."""
    request_id = request.headers.get("X-Request-Id") or uuid.uuid4().hex
    started = time.perf_counter()
    response = await call_next(request)
    response.headers["X-Request-Id"] = request_id
    _log.info(
        "request",
        extra={
            "request_id": request_id,
            "method": request.method,
            "path": request.url.path,
            "status": response.status_code,
            "duration_ms": round((time.perf_counter() - started) * 1000, 1),
        },
    )
    return response


def _register_error_handlers(app: FastAPI) -> None:
    """Make every error, from any layer, a ProblemDetails response."""

    @app.exception_handler(ProblemError)
    async def on_problem(request: Request, exc: ProblemError) -> JSONResponse:
        return problem_response(exc.error, exc.headers)

    @app.exception_handler(RequestValidationError)
    @app.exception_handler(ValidationError)
    async def on_invalid(
        request: Request, exc: RequestValidationError | ValidationError
    ) -> JSONResponse:
        first = exc.errors()[0] if exc.errors() else {"msg": "Invalid request."}
        field = ".".join(str(part) for part in first.get("loc", ()) if part != "body")
        detail = f"{field}: {first['msg']}" if field else str(first["msg"])
        return problem_response(Error.validation("request.invalid", detail))

    @app.exception_handler(StarletteHTTPException)
    async def on_http(request: Request, exc: StarletteHTTPException) -> JSONResponse:
        kind = ErrorKind.NOT_FOUND if exc.status_code == 404 else ErrorKind.VALIDATION
        return problem_response(Error("http.error", str(exc.detail), kind))

    @app.exception_handler(Exception)
    async def on_unhandled(request: Request, exc: Exception) -> JSONResponse:
        _log.exception("unhandled error", extra={"path": request.url.path})
        return problem_response(
            Error.unavailable("internal_error", "Something went wrong on our side. Try again.")
        )


def _register_health(app: FastAPI, services: Container) -> None:
    """Liveness (process up) and readiness (database and Redis reachable)."""

    @app.get("/health", include_in_schema=False)
    async def health() -> dict[str, str]:
        return {"status": "ok"}

    @app.get("/health/ready", include_in_schema=False, response_model=None)
    async def ready() -> dict[str, str] | JSONResponse:
        try:
            async with services.engine.connect() as connection:
                await connection.execute(text("SELECT 1"))
            if services.redis is not None:
                await services.redis.ping()
        except Exception:
            return problem_response(Error.unavailable("not_ready", "Dependencies unavailable."))
        return {"status": "ready"}


async def _sweep_forever(services: Container) -> None:
    """End stale voice sessions on an interval, for the life of the process."""
    interval = services.settings.voice_sweep_seconds
    while True:
        await asyncio.sleep(interval)
        try:
            await services.mediator.send(SweepStaleSessions())
        except Exception:
            _log.exception("voice sweep failed")
