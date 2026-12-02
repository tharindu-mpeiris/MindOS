"""Marker bases for the two kinds of use-case request.

A slice declares its request as a frozen dataclass deriving from :class:`Command` or
:class:`Query`, parameterised by what its handler returns. The mediator uses the
distinction for cross-cutting policy: commands run inside a transaction, queries don't.
"""

from __future__ import annotations


class Command[TResult]:
    """A request that changes state. Its handler runs inside a transaction.

    Type Args:
        TResult: What the handler returns on success (``None`` when there's nothing).
    """


class Query[TResult]:
    """A request that only reads. Its handler never commits anything.

    Type Args:
        TResult: What the handler returns on success.
    """


type Message[TResult] = Command[TResult] | Query[TResult]
"""Either kind of request."""
