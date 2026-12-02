"""Wire schemas that belong to HTTP itself rather than to any use case."""

from __future__ import annotations

from pydantic import Field

from mindos.shared.application.dto import Dto


class ProblemDetails(Dto):
    """An RFC 9457 error body. Every error response has exactly this shape.

    Attributes:
        type: A URI naming the error type.
        title: Short summary of the error type.
        status: The HTTP status, repeated for clients that lose the status line.
        code: The stable machine code (the domain ``Error.code``).
        detail: Explanation for this occurrence, safe to show.
    """

    type: str = Field(default="about:blank")
    title: str
    status: int
    code: str
    detail: str
