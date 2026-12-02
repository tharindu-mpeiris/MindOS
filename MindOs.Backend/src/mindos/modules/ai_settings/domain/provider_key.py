"""A stored provider API key, encrypted."""

from __future__ import annotations

from datetime import datetime
from uuid import UUID

from mindos.modules.ai_settings.domain.ai_provider import AiProvider
from mindos.shared.domain import Entity


class ProviderKey(Entity[UUID]):
    """One provider's API key inside an :class:`AiConfiguration`.

    There's deliberately no attribute holding the plaintext. Decrypting is an application
    concern (through the ``SecretCipher`` port), which keeps the key out of anything that
    serialises or logs this entity.

    Attributes:
        provider: Which provider the key is for.
        ciphertext: The sealed envelope.
        key_id: Which master key sealed it.
        updated_at: When it was last replaced.
    """

    provider: AiProvider
    ciphertext: bytes
    key_id: str
    updated_at: datetime

    def __init__(
        self,
        id: UUID,  # noqa: A002
        provider: AiProvider,
        ciphertext: bytes,
        key_id: str,
        updated_at: datetime,
    ) -> None:
        super().__init__(id)
        self.provider = provider
        self.ciphertext = ciphertext
        self.key_id = key_id
        self.updated_at = updated_at

    def __repr__(self) -> str:
        return f"ProviderKey(provider={self.provider.value!r}, key_id={self.key_id!r})"
