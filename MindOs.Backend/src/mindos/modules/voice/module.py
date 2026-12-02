"""Voice module composition."""

from __future__ import annotations

from dataclasses import dataclass, field

from fastapi import APIRouter

from mindos.modules.voice.application.config import VoiceConfig
from mindos.modules.voice.application.features.claim_voice_session import route as claim_route
from mindos.modules.voice.application.features.claim_voice_session.command import (
    ClaimVoiceSession,
)
from mindos.modules.voice.application.features.claim_voice_session.handler import (
    ClaimVoiceSessionHandler,
)
from mindos.modules.voice.application.features.end_voice_session import route as end_route
from mindos.modules.voice.application.features.end_voice_session.command import EndVoiceSession
from mindos.modules.voice.application.features.end_voice_session.handler import (
    EndVoiceSessionHandler,
)
from mindos.modules.voice.application.features.get_session_owner.handler import (
    GetSessionOwnerHandler,
)
from mindos.modules.voice.application.features.get_session_owner.query import GetSessionOwner
from mindos.modules.voice.application.features.get_voice_availability import (
    route as availability_route,
)
from mindos.modules.voice.application.features.get_voice_availability.handler import (
    GetVoiceAvailabilityHandler,
)
from mindos.modules.voice.application.features.get_voice_availability.query import (
    GetVoiceAvailability,
)
from mindos.modules.voice.application.features.mark_session_active import route as active_route
from mindos.modules.voice.application.features.mark_session_active.command import (
    MarkSessionActive,
)
from mindos.modules.voice.application.features.mark_session_active.handler import (
    MarkSessionActiveHandler,
)
from mindos.modules.voice.application.features.record_voice_turn.command import RecordVoiceTurn
from mindos.modules.voice.application.features.record_voice_turn.handler import (
    RecordVoiceTurnHandler,
)
from mindos.modules.voice.application.features.start_guest_session import route as guest_route
from mindos.modules.voice.application.features.start_guest_session.command import (
    StartGuestSession,
)
from mindos.modules.voice.application.features.start_guest_session.handler import (
    StartGuestSessionHandler,
)
from mindos.modules.voice.application.features.start_voice_session import route as start_route
from mindos.modules.voice.application.features.start_voice_session.command import (
    StartVoiceSession,
)
from mindos.modules.voice.application.features.start_voice_session.handler import (
    StartVoiceSessionHandler,
)
from mindos.modules.voice.application.features.sweep_stale_sessions.command import (
    SweepStaleSessions,
)
from mindos.modules.voice.application.features.sweep_stale_sessions.handler import (
    SweepStaleSessionsHandler,
)
from mindos.modules.voice.application.session_grants import SessionGrants
from mindos.modules.voice.infrastructure.livekit_transport import LiveKitTransport
from mindos.modules.voice.infrastructure.repositories import SqlVoiceSessionRepository
from mindos.shared.infrastructure.database import SqlScope
from mindos.shared.infrastructure.module_context import ModuleContext


@dataclass(frozen=True, slots=True)
class VoiceSettings:
    """Everything the voice module needs from configuration.

    Attributes:
        livekit_url: LiveKit server URL ("" disables voice).
        livekit_api_key: LiveKit API key.
        livekit_api_secret: LiveKit API secret.
        agent_name: The worker's registered agent name.
        policy: Session lifetimes.
    """

    livekit_url: str = ""
    livekit_api_key: str = ""
    livekit_api_secret: str = field(default="", repr=False)
    agent_name: str = "mindos"
    policy: VoiceConfig = field(default_factory=VoiceConfig)


def register(context: ModuleContext, settings: VoiceSettings) -> APIRouter:
    """Wire the voice module into the application.

    Args:
        context: Shared services.
        settings: Voice configuration.

    Returns:
        The module's router, mounted at ``/api/voice``.
    """
    clock, policy = context.clock, settings.policy
    transport = LiveKitTransport(
        settings.livekit_url,
        settings.livekit_api_key,
        settings.livekit_api_secret,
        settings.agent_name,
    )
    grants = SessionGrants(transport, clock, policy)

    def sessions(scope: SqlScope) -> SqlVoiceSessionRepository:
        return SqlVoiceSessionRepository(scope.session)

    m = context.mediator
    m.register(GetVoiceAvailability, lambda s: GetVoiceAvailabilityHandler(transport))
    m.register(
        StartVoiceSession,
        lambda s: StartVoiceSessionHandler(sessions(s), transport, grants, clock, policy),
    )
    m.register(
        StartGuestSession,
        lambda s: StartGuestSessionHandler(sessions(s), transport, grants, clock, policy),
    )
    m.register(MarkSessionActive, lambda s: MarkSessionActiveHandler(sessions(s), clock))
    m.register(EndVoiceSession, lambda s: EndVoiceSessionHandler(sessions(s), clock))
    m.register(GetSessionOwner, lambda s: GetSessionOwnerHandler(sessions(s)))
    m.register(ClaimVoiceSession, lambda s: ClaimVoiceSessionHandler(sessions(s), clock, policy))
    m.register(RecordVoiceTurn, lambda s: RecordVoiceTurnHandler(sessions(s), clock))
    m.register(SweepStaleSessions, lambda s: SweepStaleSessionsHandler(sessions(s), clock))

    router = APIRouter(prefix="/api/voice", tags=["Voice"])
    for slice_route in (
        availability_route,
        start_route,
        guest_route,
        claim_route,
        active_route,
        end_route,
    ):
        router.include_router(slice_route.router)
    return router
