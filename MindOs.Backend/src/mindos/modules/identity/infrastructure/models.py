"""Identity tables, and the imperative mapping of the domain classes onto them."""

from __future__ import annotations

from sqlalchemy import Column, ForeignKey, LargeBinary, String, Table, UniqueConstraint, Uuid
from sqlalchemy.orm import relationship

from mindos.modules.identity.domain import AuthProvider, ExternalAccount, User, UserSession
from mindos.shared.infrastructure.database import UtcDateTime, mapper_registry, metadata, text_enum

users = Table(
    "users",
    metadata,
    Column("id", Uuid, primary_key=True),
    Column("email", String(320), nullable=False, unique=True),
    Column("display_name", String(120)),
    Column("created_at", UtcDateTime, nullable=False),
    Column("updated_at", UtcDateTime, nullable=False),
)

external_accounts = Table(
    "external_accounts",
    metadata,
    Column("id", Uuid, primary_key=True),
    Column("user_id", Uuid, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True),
    Column("provider", text_enum(AuthProvider, "auth_provider"), nullable=False),
    Column("subject", String(255), nullable=False),
    UniqueConstraint("provider", "subject"),
)

user_sessions = Table(
    "user_sessions",
    metadata,
    Column("id", Uuid, primary_key=True),
    Column("user_id", Uuid, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True),
    Column("token_hash", LargeBinary(32), nullable=False),
    Column("previous_token_hash", LargeBinary(32)),
    Column("created_at", UtcDateTime, nullable=False),
    Column("expires_at", UtcDateTime, nullable=False),
    Column("last_seen_at", UtcDateTime, nullable=False),
    Column("revoked_at", UtcDateTime),
    Column("revoked_reason", String(32)),
)

mapper_registry.map_imperatively(ExternalAccount, external_accounts)
mapper_registry.map_imperatively(
    User,
    users,
    properties={
        # Loaded with the user: the aggregate is incomplete without its accounts.
        "external_accounts": relationship(
            ExternalAccount, lazy="selectin", cascade="all, delete-orphan"
        ),
    },
)
mapper_registry.map_imperatively(UserSession, user_sessions)
