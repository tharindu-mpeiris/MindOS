"""AI settings tables, and the imperative mapping of the domain classes onto them."""

from __future__ import annotations

from sqlalchemy import Column, ForeignKey, LargeBinary, String, Table, UniqueConstraint, Uuid
from sqlalchemy.orm import attribute_keyed_dict, relationship

from mindos.modules.ai_settings.domain import AiConfiguration, AiProvider, ProviderKey
from mindos.shared.infrastructure.database import UtcDateTime, mapper_registry, metadata, text_enum

ai_configurations = Table(
    "ai_configurations",
    metadata,
    Column("id", Uuid, primary_key=True),
    # Cross-module reference by id only: identity owns users; no ORM relationship crosses.
    Column(
        "user_id", Uuid, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, unique=True
    ),
    Column("provider", text_enum(AiProvider, "ai_provider"), nullable=False),
    Column("model", String(128), nullable=False),
    Column("updated_at", UtcDateTime, nullable=False),
)

provider_keys = Table(
    "provider_keys",
    metadata,
    Column("id", Uuid, primary_key=True),
    Column(
        "configuration_id",
        Uuid,
        ForeignKey("ai_configurations.id", ondelete="CASCADE"),
        nullable=False,
    ),
    Column("provider", text_enum(AiProvider, "provider_key_provider"), nullable=False),
    Column("ciphertext", LargeBinary, nullable=False),
    Column("key_id", String(32), nullable=False),
    Column("updated_at", UtcDateTime, nullable=False),
    UniqueConstraint("configuration_id", "provider"),
)

mapper_registry.map_imperatively(ProviderKey, provider_keys)
mapper_registry.map_imperatively(
    AiConfiguration,
    ai_configurations,
    properties={
        "keys": relationship(
            ProviderKey,
            collection_class=attribute_keyed_dict("provider"),
            lazy="selectin",
            cascade="all, delete-orphan",
        ),
    },
)
