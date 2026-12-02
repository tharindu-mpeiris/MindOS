"""Routes each command or query to its handler, through the pipeline."""

from __future__ import annotations

from collections.abc import Callable, Sequence
from contextlib import AbstractAsyncContextManager
from functools import partial
from typing import Any

from mindos.shared.application.handler import Handler
from mindos.shared.application.messages import Command, Query
from mindos.shared.application.pipeline import Next, PipelineBehavior
from mindos.shared.application.unit_of_work import HandlerScope
from mindos.shared.domain import Result

type HandlerFactory[S: HandlerScope] = Callable[[S], Handler[Any, Any]]
"""Builds a handler for one call, from that call's scope."""


class Mediator[S: HandlerScope]:
    """The single entry point into the application layer.

    Routes, the voice worker and background tasks all call :meth:`send`, so every use case
    gets the same logging, validation and transaction handling whichever way it's started.

    Each module registers a factory per message type at start-up. A factory receives the
    call's scope and returns a fresh handler, so per-call state (the ORM session) is never
    shared between calls.

    Type Args:
        S: The concrete scope type the factories expect.
    """

    def __init__(
        self,
        scope_factory: Callable[[], AbstractAsyncContextManager[S]],
        behaviors: Sequence[PipelineBehavior],
    ) -> None:
        """Create the mediator.

        Args:
            scope_factory: Opens one scope (one unit of work) per call.
            behaviors: Pipeline behaviours, outermost first.
        """
        self._scope_factory = scope_factory
        self._behaviors = list(behaviors)
        self._factories: dict[type[Any], HandlerFactory[S]] = {}

    def register[R](
        self,
        message_type: type[Command[R]] | type[Query[R]],
        factory: Callable[[S], Handler[Any, R]],
    ) -> None:
        """Register the handler factory for a message type.

        Args:
            message_type: The command or query class.
            factory: Builds its handler from the call's scope.

        Raises:
            ValueError: If the type already has a handler. One message, one handler.
        """
        if message_type in self._factories:
            raise ValueError(f"{message_type.__name__} already has a handler.")
        self._factories[message_type] = factory

    async def send[R](self, message: Command[R] | Query[R]) -> Result[R]:
        """Handle a command or query.

        Args:
            message: The request.

        Returns:
            The handler's result, after every pipeline behaviour has run.

        Raises:
            LookupError: If no handler is registered for the message type.
        """
        factory = self._factories.get(type(message))
        if factory is None:
            raise LookupError(f"No handler registered for {type(message).__name__}.")

        async with self._scope_factory() as scope:

            async def run_handler() -> Result[Any]:
                return await factory(scope).handle(message)

            chain: Next = run_handler
            for behavior in reversed(self._behaviors):
                chain = partial(behavior, message, scope, chain)
            result: Result[R] = await chain()
            return result
