"""The single mapping from a use-case :class:`Result` to an HTTP response."""

from __future__ import annotations

from http import HTTPStatus
from typing import Any

from fastapi import Response
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from mindos.shared.domain import Error, ErrorKind, Result
from mindos.shared.presentation.schemas import ProblemDetails

#: The only place an error kind becomes an HTTP status.
STATUS_BY_KIND: dict[ErrorKind, HTTPStatus] = {
    ErrorKind.VALIDATION: HTTPStatus.UNPROCESSABLE_CONTENT,
    ErrorKind.NOT_FOUND: HTTPStatus.NOT_FOUND,
    ErrorKind.CONFLICT: HTTPStatus.CONFLICT,
    ErrorKind.UNAUTHORIZED: HTTPStatus.UNAUTHORIZED,
    ErrorKind.FORBIDDEN: HTTPStatus.FORBIDDEN,
    ErrorKind.UNAVAILABLE: HTTPStatus.SERVICE_UNAVAILABLE,
    ErrorKind.RATE_LIMITED: HTTPStatus.TOO_MANY_REQUESTS,
}


class ProblemError(Exception):
    """Raised by route dependencies (auth, rate limits) to stop a request with an error.

    The app's exception handler turns it into a ProblemDetails response, so dependencies
    produce exactly the same error shape as handlers.
    """

    def __init__(self, error: Error, headers: dict[str, str] | None = None) -> None:
        """Wrap a domain error.

        Args:
            error: The error to report.
            headers: Extra response headers, such as ``Retry-After``.
        """
        super().__init__(error.message)
        self.error = error
        self.headers = headers or {}


def problem_response(error: Error, headers: dict[str, str] | None = None) -> JSONResponse:
    """Render an error as an RFC 9457 ProblemDetails response.

    Args:
        error: The domain error.
        headers: Extra response headers.

    Returns:
        A ``application/problem+json`` response with the mapped status.
    """
    status = STATUS_BY_KIND[error.kind]
    body = ProblemDetails(title=status.phrase, status=status, code=error.code, detail=error.message)
    return JSONResponse(
        body.model_dump(by_alias=True),
        status_code=status,
        headers=headers,
        media_type="application/problem+json",
    )


def respond(result: Result[Any], *, status_code: int = HTTPStatus.OK) -> Response:
    """Turn a use-case result into the HTTP response every route returns.

    Args:
        result: The handler's outcome.
        status_code: The success status. Ignored when the value is ``None`` (204).

    Returns:
        JSON for a value, ``204 No Content`` for ``None``, or ProblemDetails on failure.
    """
    if not result.is_ok:
        return problem_response(result.error)
    value = result.value
    if value is None:
        return Response(status_code=HTTPStatus.NO_CONTENT)
    if isinstance(value, BaseModel):
        return JSONResponse(value.model_dump(by_alias=True, mode="json"), status_code=status_code)
    return JSONResponse(value, status_code=status_code)
