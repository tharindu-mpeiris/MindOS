"""Cross-cutting behaviour wrapped around every handler, in one place.

Order (outermost first): logging → validation → transaction → handler. A new use case gets
all three automatically, which is what keeps handlers to business orchestration only.
"""

from __future__ import annotations

import logging
import time
from abc import ABC, abstractmethod
from collections.abc import Awaitable, Callable
from typing import Any

from opentelemetry import trace

from mindos.shared.application.messages import Command
from mindos.shared.application.unit_of_work import HandlerScope
from mindos.shared.application.validator import ValidatorRegistry
from mindos.shared.domain import Error, Result

type Next = Callable[[], Awaitable[Result[Any]]]
"""Continues to the next behaviour, or to the handler itself."""

_log = logging.getLogger("mindos.usecase")
_tracer = trace.get_tracer("mindos.usecase")


def usecase_name(message: object) -> str:
    """Return the label a message is logged and traced under, e.g. ``ai_settings.SaveAiSettings``.

    Args:
        message: Any command or query.

    Returns:
        ``<module>.<MessageType>``, derived from the message's package.
    """
    parts = type(message).__module__.split(".")
    module = parts[2] if len(parts) > 2 and parts[1] == "modules" else parts[-1]
    return f"{module}.{type(message).__name__}"


class PipelineBehavior(ABC):
    """One step in the chain around a handler."""

    @abstractmethod
    async def __call__(self, message: object, scope: HandlerScope, call_next: Next) -> Result[Any]:
        """Run this behaviour.

        Args:
            message: The command or query being handled.
            scope: The call's scope (its unit of work).
            call_next: Continues the chain. A behaviour may skip it to short-circuit.

        Returns:
            The use case's result, possibly replaced by this behaviour.
        """


class LoggingBehavior(PipelineBehavior):
    """Traces and times every use case, and logs its outcome without its payload.

    Only the use case name, outcome, error code and duration are recorded, never request
    fields, which may contain secrets.
    """

    async def __call__(self, message: object, scope: HandlerScope, call_next: Next) -> Result[Any]:
        """Wrap the rest of the chain in a span and a timing log line."""
        name = usecase_name(message)
        started = time.perf_counter()
        with _tracer.start_as_current_span(f"usecase.{name}") as span:
            result = await call_next()
            elapsed_ms = (time.perf_counter() - started) * 1000
            outcome = "ok" if result.is_ok else result.error.code
            span.set_attribute("usecase.outcome", outcome)
            _log.info(
                "usecase completed",
                extra={"usecase": name, "outcome": outcome, "duration_ms": round(elapsed_ms, 1)},
            )
            return result


class ValidationBehavior(PipelineBehavior):
    """Runs the message's registered validators and stops at the first broken rule."""

    def __init__(self, registry: ValidatorRegistry) -> None:
        self._registry = registry

    async def __call__(self, message: object, scope: HandlerScope, call_next: Next) -> Result[Any]:
        """Fail fast with the first validation error, or continue."""
        for validator in self._registry.for_message(message):
            errors: list[Error] = validator.validate(message)
            if errors:
                return Result.fail(errors[0])
        return await call_next()


class TransactionBehavior(PipelineBehavior):
    """Commits a successful command and rolls back everything else.

    Queries never commit, so a read can't accidentally persist a change made while
    loading.
    """

    async def __call__(self, message: object, scope: HandlerScope, call_next: Next) -> Result[Any]:
        """Commit or roll back around the handler."""
        try:
            result = await call_next()
        except BaseException:
            await scope.unit_of_work.rollback()
            raise
        if isinstance(message, Command) and result.is_ok:
            await scope.unit_of_work.commit()
        else:
            await scope.unit_of_work.rollback()
        return result
