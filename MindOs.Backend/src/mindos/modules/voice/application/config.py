"""Voice session policy, built by the composition root."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import timedelta


@dataclass(frozen=True, slots=True)
class VoiceConfig:
    """Voice policy values.

    Attributes:
        session_lifetime: How long a signed-in session may run before the sweeper ends it.
        guest_lifetime: Cap on an anonymous conversation. Guests can talk normally, so this
            is a cost bound, not a sign-in prompt.
        token_lifetime: How long a join token admits a join.
    """

    session_lifetime: timedelta = timedelta(hours=1)
    guest_lifetime: timedelta = timedelta(minutes=30)
    token_lifetime: timedelta = timedelta(minutes=10)
