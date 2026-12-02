"""The user's AI configuration aggregate."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from uuid import UUID, uuid4

from mindos.modules.ai_settings.domain.ai_provider import AiProvider
from mindos.modules.ai_settings.domain.provider_key import ProviderKey
from mindos.shared.domain import AggregateRoot, DomainEvent


@dataclass(frozen=True, slots=True, kw_only=True)
class AiSettingsChanged(DomainEvent):
    """A user chose a provider and model. Carries no key material."""

    user_id: UUID
    provider: AiProvider
    model: str
    key_replaced: bool


class AiConfiguration(AggregateRoot[UUID]):
    """Which provider and model a user's conversations run on, plus their stored keys.

    One per user, created the first time they save. Until then the configured defaults
    apply (see ``resolve_model_binding``).

    Invariant: :attr:`provider` and :attr:`model` change together through :meth:`choose`,
    so a Claude model can never be paired with Gemini or the other way round.

    Attributes:
        user_id: The owner.
        provider: The chosen provider.
        model: The chosen model id, as the provider names it.
        keys: Stored keys by provider. A user may keep a key for both.
        updated_at: Last change.
    """

    user_id: UUID
    provider: AiProvider
    model: str
    keys: dict[AiProvider, ProviderKey]
    updated_at: datetime

    def __init__(
        self,
        id: UUID,  # noqa: A002
        user_id: UUID,
        provider: AiProvider,
        model: str,
        updated_at: datetime,
    ) -> None:
        super().__init__(id)
        self.user_id = user_id
        self.provider = provider
        self.model = model
        self.keys = {}
        self.updated_at = updated_at

    @classmethod
    def create(
        cls, *, user_id: UUID, provider: AiProvider, model: str, now: datetime
    ) -> AiConfiguration:
        """Create a user's configuration on their first save.

        Args:
            user_id: The owner.
            provider: The chosen provider.
            model: The chosen model.
            now: Current instant.

        Returns:
            The configuration.
        """
        return cls(uuid4(), user_id, provider, model, now)

    def choose(
        self, provider: AiProvider, model: str, now: datetime, *, key_replaced: bool
    ) -> None:
        """Switch provider and model together.

        Args:
            provider: The provider.
            model: A model id the caller has confirmed exists for that provider.
            now: Current instant.
            key_replaced: Whether a key was replaced in the same save (for the audit event).
        """
        self.provider = provider
        self.model = model
        self.updated_at = now
        self._raise(
            AiSettingsChanged(
                user_id=self.user_id,
                provider=provider,
                model=model,
                key_replaced=key_replaced,
                occurred_at=now,
            )
        )

    def store_key(
        self, provider: AiProvider, ciphertext: bytes, key_id: str, now: datetime
    ) -> None:
        """Store or replace a provider's key, already sealed.

        Args:
            provider: The provider the key is for.
            ciphertext: The sealed envelope.
            key_id: Which master key sealed it.
            now: Current instant.
        """
        existing = self.keys.get(provider)
        if existing is None:
            self.keys[provider] = ProviderKey(uuid4(), provider, ciphertext, key_id, now)
        else:
            existing.ciphertext = ciphertext
            existing.key_id = key_id
            existing.updated_at = now
        self.updated_at = now

    def has_key(self, provider: AiProvider) -> bool:
        """Whether a key is stored for ``provider``."""
        return provider in self.keys
