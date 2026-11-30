"""Who the agent is talking to, read from the dispatch metadata.

MindOs.Service writes this into the browser's join token
(`VoiceAgentMetadata` in the Voice slice), and LiveKit hands it to the job.
The agent therefore never calls back to learn who it is speaking with.
"""

from __future__ import annotations

from pydantic import BaseModel, ConfigDict, Field, ValidationError
from pydantic.alias_generators import to_camel


class VoiceJobMetadata(BaseModel):
    """The dispatch metadata. Field names arrive camelCased from .NET."""

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, frozen=True)

    voice_session_id: str = ""
    agent_session_id: str = ""
    user_identity: str = Field(min_length=1)
    user_name: str | None = None
    locale: str = "en-US"
    time_zone: str | None = None
    model: str | None = None

    @property
    def language(self) -> str:
        """The primary language subtag, such as "en" for "en-GB"."""
        return self.locale.split("-", 1)[0].lower() or "en"


class MissingMetadataError(ValueError):
    """The job was not dispatched by MindOs.Service."""


def parse_metadata(raw: str | None) -> VoiceJobMetadata:
    """Parse the job metadata, or explain why it is unusable.

    Without a user identity the agent cannot reach the browser, so a job
    started any other way (a hand-made room, a test dispatch) is refused with
    a message saying how to start voice properly.
    """
    try:
        return VoiceJobMetadata.model_validate_json(raw or "")
    except ValidationError as exc:
        raise MissingMetadataError(
            "The voice job has no usable metadata. Start voice from the MindOS app, "
            "which dispatches the agent with the user's identity."
        ) from exc
