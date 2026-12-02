"""Business validation of a request, run by the pipeline before its handler."""

from __future__ import annotations

from abc import ABC, abstractmethod
from collections import defaultdict
from typing import Any

from mindos.shared.domain import Error


class Validator[TMessage](ABC):
    """Checks the rules a request must meet before its use case runs.

    Shape and type checks (required fields, lengths) belong to the request schema at the
    HTTP boundary. A validator covers what a schema can't express, such as "the key must
    look like this provider's key format".

    Type Args:
        TMessage: The command or query it validates.
    """

    @abstractmethod
    def validate(self, message: TMessage) -> list[Error]:
        """Return every rule the message breaks.

        Args:
            message: The request to check.

        Returns:
            One error per broken rule; an empty list means valid.
        """


class ValidatorRegistry:
    """Maps a message type to its validators, filled in by each module at start-up."""

    def __init__(self) -> None:
        self._validators: defaultdict[type[Any], list[Validator[Any]]] = defaultdict(list)

    def add[M](self, message_type: type[M], validator: Validator[M]) -> None:
        """Register a validator.

        Args:
            message_type: The command or query type.
            validator: The validator to run for it.
        """
        self._validators[message_type].append(validator)

    def for_message(self, message: object) -> list[Validator[Any]]:
        """Return the validators for a message's exact type.

        Args:
            message: The request about to be handled.

        Returns:
            Its validators, possibly none.
        """
        return self._validators.get(type(message), [])
