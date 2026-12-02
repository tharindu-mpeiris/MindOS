"""The time source every module depends on instead of calling ``datetime.now``."""

from __future__ import annotations

from datetime import datetime
from typing import Protocol


class Clock(Protocol):
    """Provides the current instant.

    Injected everywhere time matters (expiries, timestamps, staleness), so tests can fix
    or advance time without patching the standard library.
    """

    def now(self) -> datetime:
        """Return the current instant as a timezone-aware UTC ``datetime``."""
        ...
