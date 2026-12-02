"""Who the agent is talking to, read from the dispatch metadata in the join token."""

from __future__ import annotations

from pydantic import BaseModel, ConfigDict, Field, ValidationError
from pydantic.alias_generators import to_camel

from mindos.modules.voice.domain import SessionMode


class VoiceJobMetadata(BaseModel):
    """The metadata ``SessionGrants`` puts in the join token. Never contains a secret.

    Attributes:
        voice_session_id: The session, for telemetry and model resolution.
        mode: Guest or signed-in, at the time the session started.
        user_identity: The desktop's participant identity; the agent listens only to it.
        user_name: First name for the greeting, if signed in.
        locale: Spoken locale, e.g. ``en-GB``.
        time_zone: The desktop's IANA zone, for a natural greeting.
    """

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, frozen=True)

    voice_session_id: str = Field(min_length=1)
    mode: SessionMode = SessionMode.GUEST
    user_identity: str = Field(min_length=1)
    user_name: str | None = None
    locale: str = "en-US"
    time_zone: str | None = None

    @property
    def language(self) -> str:
        """The primary language subtag, such as ``en`` for ``en-GB``."""
        return self.locale.split("-", 1)[0].lower() or "en"


class MissingMetadataError(ValueError):
    """The job wasn't dispatched by the backend."""


def parse_metadata(raw: str | None) -> VoiceJobMetadata:
    """Parse the job metadata, or explain why it can't be used.

    Raises:
        MissingMetadataError: For a job started any other way (a hand-made room, a test
            dispatch). Without the desktop's identity the agent can't reach it.
    """
    try:
        return VoiceJobMetadata.model_validate_json(raw or "")
    except ValidationError as exc:
        raise MissingMetadataError(
            "The voice job has no usable metadata. Start a conversation from the MindOS "
            "desktop app, which dispatches the agent with the session's details."
        ) from exc
