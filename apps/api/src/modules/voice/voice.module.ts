import { Module } from '@nestjs/common';
import { AgentModule } from '../agent/agent.module';
import { ToolsModule } from '../tools/tools.module';
import { REALTIME_TRANSPORT } from './application/ports/realtime-transport.port';
import { VOICE_SESSION_REPOSITORY } from './application/ports/voice-session.repository.port';
import { VoiceSessionService } from './application/voice-session.service';
import { LiveKitTransportAdapter } from './infrastructure/livekit-transport.adapter';
import { PrismaVoiceSessionRepository } from './infrastructure/prisma-voice-session.repository';
import { VoiceController } from './presentation/voice.controller';
import { InternalVoiceController } from './presentation/internal-voice.controller';
import { VoiceGateway } from './presentation/voice.gateway';

/**
 * Voice session lifecycle, LiveKit token minting, and the internal API the
 * `apps/voice` worker calls.
 *
 * LiveKit sits behind `REALTIME_TRANSPORT` so the media provider stays an
 * infrastructure detail. When it is unconfigured the adapter reports so and
 * session creation is refused cleanly — the legacy Web Speech path keeps
 * working rather than the app failing to boot.
 */
@Module({
  imports: [AgentModule, ToolsModule],
  controllers: [VoiceController, InternalVoiceController],
  providers: [
    VoiceSessionService,
    VoiceGateway,
    { provide: REALTIME_TRANSPORT, useClass: LiveKitTransportAdapter },
    { provide: VOICE_SESSION_REPOSITORY, useClass: PrismaVoiceSessionRepository },
  ],
  exports: [VoiceSessionService],
})
export class VoiceModule {}
