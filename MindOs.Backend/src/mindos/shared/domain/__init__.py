"""Shared domain building blocks: entities, aggregates, results, events and time."""

from mindos.shared.domain.clock import Clock
from mindos.shared.domain.entity import AggregateRoot, Entity
from mindos.shared.domain.events import DomainEvent
from mindos.shared.domain.result import Error, ErrorKind, Result

__all__ = ["AggregateRoot", "Clock", "DomainEvent", "Entity", "Error", "ErrorKind", "Result"]
