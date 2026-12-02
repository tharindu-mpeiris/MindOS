"""Expected outcomes of a use case: a value on success, an :class:`Error` on failure.

Handlers return ``Result`` instead of raising for anything the caller is expected to
handle (bad input, missing record, rejected key). Exceptions stay reserved for bugs and
infrastructure faults, so a ``try`` block never hides a business rule.
"""

from __future__ import annotations

from dataclasses import dataclass
from enum import StrEnum


class ErrorKind(StrEnum):
    """What category of failure an :class:`Error` is.

    Transport-agnostic on purpose: the presentation layer maps each kind to an HTTP
    status once, in one place, so no handler ever chooses a status code.
    """

    VALIDATION = "validation"
    NOT_FOUND = "not_found"
    CONFLICT = "conflict"
    UNAUTHORIZED = "unauthorized"
    FORBIDDEN = "forbidden"
    UNAVAILABLE = "unavailable"
    RATE_LIMITED = "rate_limited"


@dataclass(frozen=True, slots=True)
class Error:
    """A failure the caller is expected to handle.

    Attributes:
        code: Stable, machine-readable identifier such as ``"ai.key_invalid"``. Clients
            branch on this, so it never changes once published.
        message: Human-readable explanation, safe to show to the user.
        kind: The failure category, used to pick the transport status.
    """

    code: str
    message: str
    kind: ErrorKind

    @classmethod
    def validation(cls, code: str, message: str) -> Error:
        """Build a :attr:`ErrorKind.VALIDATION` error."""
        return cls(code, message, ErrorKind.VALIDATION)

    @classmethod
    def not_found(cls, code: str, message: str) -> Error:
        """Build a :attr:`ErrorKind.NOT_FOUND` error."""
        return cls(code, message, ErrorKind.NOT_FOUND)

    @classmethod
    def conflict(cls, code: str, message: str) -> Error:
        """Build a :attr:`ErrorKind.CONFLICT` error."""
        return cls(code, message, ErrorKind.CONFLICT)

    @classmethod
    def unauthorized(cls, code: str, message: str) -> Error:
        """Build a :attr:`ErrorKind.UNAUTHORIZED` error."""
        return cls(code, message, ErrorKind.UNAUTHORIZED)

    @classmethod
    def forbidden(cls, code: str, message: str) -> Error:
        """Build a :attr:`ErrorKind.FORBIDDEN` error."""
        return cls(code, message, ErrorKind.FORBIDDEN)

    @classmethod
    def unavailable(cls, code: str, message: str) -> Error:
        """Build a :attr:`ErrorKind.UNAVAILABLE` error."""
        return cls(code, message, ErrorKind.UNAVAILABLE)

    @classmethod
    def rate_limited(cls, code: str, message: str) -> Error:
        """Build a :attr:`ErrorKind.RATE_LIMITED` error."""
        return cls(code, message, ErrorKind.RATE_LIMITED)


@dataclass(frozen=True, slots=True)
class Result[T]:
    """Either a success carrying a value, or a failure carrying an :class:`Error`.

    Build one with :meth:`ok` or :meth:`fail`; never construct it directly.

    Example:
        >>> Result.ok(42).value
        42
        >>> Result.fail(Error.not_found("x.missing", "Not here.")).is_ok
        False
    """

    _value: T | None
    _error: Error | None

    @staticmethod
    def ok[V](value: V) -> Result[V]:
        """Create a successful result.

        Args:
            value: The use case's output. ``None`` for commands with no output.

        Returns:
            A successful result wrapping ``value``.
        """
        return Result(value, None)

    @staticmethod
    def fail[V](error: Error) -> Result[V]:
        """Create a failed result.

        Args:
            error: Why the use case could not complete.

        Returns:
            A failed result wrapping ``error``.
        """
        return Result(None, error)

    @property
    def is_ok(self) -> bool:
        """Whether the use case succeeded."""
        return self._error is None

    @property
    def value(self) -> T:
        """The success value.

        Raises:
            ValueError: If read from a failed result. That is a programming error:
                check :attr:`is_ok` first.
        """
        if self._error is not None:
            raise ValueError(f"Result is a failure ({self._error.code}); it has no value.")
        return self._value  # type: ignore[return-value]

    @property
    def error(self) -> Error:
        """The failure.

        Raises:
            ValueError: If read from a successful result.
        """
        if self._error is None:
            raise ValueError("Result is a success; it has no error.")
        return self._error
