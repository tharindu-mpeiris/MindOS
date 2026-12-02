"""Decide which model a conversation runs on. In-process only; no HTTP route."""

from __future__ import annotations

from uuid import UUID

from mindos.modules.ai_settings.domain import ModelBinding
from mindos.shared.application import Dto, Query


class ResolveModelBinding(Dto, Query[ModelBinding]):
    """Ask for a conversation's model binding.

    Called by the voice worker at the start of every job. The result holds a plaintext key,
    which is why this query never leaves the process.

    Attributes:
        user_id: The signed-in user, or ``None`` for a guest conversation.
    """

    user_id: UUID | None = None
