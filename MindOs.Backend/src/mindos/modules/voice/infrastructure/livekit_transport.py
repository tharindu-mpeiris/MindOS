"""LiveKit implementation of :class:`~mindos.modules.voice.application.ports.VoiceTransport`."""

from __future__ import annotations

import json
from datetime import datetime

from livekit import api

from mindos.modules.voice.application.ports import VoiceGrant, VoiceGrantRequest


class LiveKitTransport:
    """Signs room tokens that dispatch the agent through ``roomConfig``.

    Dispatching in the token (rather than a separate dispatch API call) means the agent is
    requested at the exact moment the desktop joins: no extra round trip on the start path,
    and never a room without its agent.
    """

    def __init__(self, url: str, api_key: str, api_secret: str, agent_name: str) -> None:
        """Create the transport.

        Args:
            url: LiveKit server URL (``wss://...``).
            api_key: LiveKit API key.
            api_secret: LiveKit API secret.
            agent_name: The worker's registered agent name.
        """
        self._url = url
        self._api_key = api_key
        self._api_secret = api_secret
        self._agent_name = agent_name

    @property
    def is_configured(self) -> bool:
        """Whether all three credentials are present."""
        return bool(self._url and self._api_key and self._api_secret)

    def issue_grant(self, request: VoiceGrantRequest, now: datetime) -> VoiceGrant:
        """Sign a join token that also dispatches the agent.

        Raises:
            RuntimeError: If called without credentials; check :attr:`is_configured` first.
        """
        if not self.is_configured:
            raise RuntimeError("LiveKit isn't configured.")
        token = (
            api.AccessToken(self._api_key, self._api_secret)
            .with_identity(request.identity)
            .with_name(request.display_name or request.identity)
            .with_ttl(request.ttl)
            .with_grants(
                api.VideoGrants(
                    room_join=True,
                    room=request.room_name,
                    can_publish=True,
                    can_subscribe=True,
                    can_publish_data=True,
                )
            )
            .with_room_config(
                api.RoomConfiguration(
                    agents=[
                        api.RoomAgentDispatch(
                            agent_name=self._agent_name,
                            metadata=json.dumps(request.agent_metadata),
                        )
                    ]
                )
            )
            .to_jwt()
        )
        return VoiceGrant(url=self._url, token=token, expires_at=now + request.ttl)
