"""The one base class every use-case handler derives from."""

from __future__ import annotations

from abc import ABC, abstractmethod

from mindos.shared.domain import Result


class Handler[TMessage, TResult](ABC):
    """Executes exactly one use case.

    A handler orchestrates: it loads aggregates through ports, calls their methods (which
    hold the business rules) and returns a :class:`~mindos.shared.domain.Result`. It
    doesn't commit, log or validate request shape; the mediator's pipeline does that
    around every handler.

    Type Args:
        TMessage: The command or query type this handler serves.
        TResult: The success value it returns.
    """

    @abstractmethod
    async def handle(self, message: TMessage) -> Result[TResult]:
        """Run the use case.

        Args:
            message: The request, already validated by the pipeline.

        Returns:
            The outcome. Expected failures come back as ``Result.fail``, never as
            exceptions.
        """
