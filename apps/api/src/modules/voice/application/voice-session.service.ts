import { Inject, Injectable, Logger } from '@nestjs/common';
import { voiceActiveSessions } from '../../../core/telemetry/metrics';
import {
  ConcurrentVoiceSessionError,
  VoiceSessionNotFoundError,
  type EndReason,
} from '../domain/voice-session';
import {
  REALTIME_TRANSPORT,
  type RealtimeTransportPort,
} from './ports/realtime-transport.port';
import {
  ActiveSessionConflict,
  VOICE_SESSION_REPOSITORY,
  type VoiceSessionRecord,
  type VoiceSessionRepositoryPort,
} from './ports/voice-session.repository.port';

export interface StartVoiceSessionInput {
  userId: string;
  agentId?: string;
  locale?: string;
  recordingEnabled?: boolean;
}

export interface VoiceSessionResponse {
  sessionId: string;
  agentSessionId: string;
  roomName: string;
  token: string;
  url: string;
  expiresAt: string;
}

/**
 * Voice session lifecycle.
 *
 * Depends only on ports — no Prisma, no LiveKit SDK. That is what makes this
 * unit-testable with fakes: the compensation path below (room provisioning
 * fails, session must be marked FAILED rather than orphaned) is exactly the
 * kind of logic that gets skipped under deadline and causes mystery rows in
 * production, so it needs to be testable without a database.
 */
@Injectable()
export class VoiceSessionService {
  private readonly logger = new Logger(VoiceSessionService.name);

  constructor(
    @Inject(VOICE_SESSION_REPOSITORY)
    private readonly sessions: VoiceSessionRepositoryPort,
    @Inject(REALTIME_TRANSPORT)
    private readonly transport: RealtimeTransportPort,
  ) {}

  /**
   * Start a session.
   *
   * Concurrency is enforced by the `voice_sessions_one_active` partial unique
   * index, surfaced by the adapter as `ActiveSessionConflict`. A read-then-write
   * check would not close the race — two simultaneous "start call" clicks both
   * pass a check, but only one can win an index.
   */
  async start(input: StartVoiceSessionInput): Promise<VoiceSessionResponse> {
    const agentId =
      input.agentId ?? (await this.sessions.resolveDefaultAgentId(input.userId));

    let created;
    try {
      created = await this.sessions.create({
        userId: input.userId,
        agentId,
        locale: input.locale ?? 'en-US',
        recordingEnabled: input.recordingEnabled ?? false,
      });
    } catch (err) {
      if (err instanceof ActiveSessionConflict) {
        throw new ConcurrentVoiceSessionError(err.existingSessionId ?? 'unknown');
      }
      throw err;
    }

    // Room provisioning is external and can fail. Compensate rather than
    // leaving a PROVISIONING row that blocks every future call.
    try {
      const grant = await this.transport.createRoom(
        created.voiceSessionId,
        input.userId,
        {
          voiceSessionId: created.voiceSessionId,
          agentSessionId: created.agentSessionId,
          agentId,
          userId: input.userId,
        },
      );

      await this.sessions.attachRoom(created.voiceSessionId, grant.roomName);
      voiceActiveSessions.inc();

      return {
        sessionId: created.voiceSessionId,
        agentSessionId: created.agentSessionId,
        roomName: grant.roomName,
        token: grant.token,
        url: grant.url,
        expiresAt: grant.expiresAt.toISOString(),
      };
    } catch (err) {
      await this.sessions.markFailed(created.voiceSessionId, 'error');
      this.logger.warn(
        `room provisioning failed for ${created.voiceSessionId}; session marked FAILED`,
      );
      throw err;
    }
  }

  async refreshToken(
    sessionId: string,
    userId: string,
  ): Promise<{ token: string; url: string; expiresAt: string }> {
    const session = await this.sessions.findById(sessionId, userId);
    if (!session) throw new VoiceSessionNotFoundError(sessionId);

    const grant = await this.transport.refreshToken(session.roomName, userId);
    return {
      token: grant.token,
      url: grant.url,
      expiresAt: grant.expiresAt.toISOString(),
    };
  }

  async markConnected(sessionId: string, userId: string): Promise<void> {
    await this.sessions.markConnected(sessionId, userId);
  }

  async end(
    sessionId: string,
    userId: string,
    reason: EndReason = 'user_ended',
  ): Promise<void> {
    const session = await this.sessions.findById(sessionId, userId);
    if (!session) throw new VoiceSessionNotFoundError(sessionId);

    await this.transport.closeRoom(session.roomName);
    await this.sessions.end(sessionId, userId, reason);

    if (session.status !== 'ENDED') voiceActiveSessions.dec();
  }

  async get(sessionId: string, userId: string): Promise<VoiceSessionRecord> {
    const session = await this.sessions.findById(sessionId, userId);
    if (!session) throw new VoiceSessionNotFoundError(sessionId);
    return session;
  }

  /** Record an interrupt against the session's quality counters. */
  async recordInterruption(sessionId: string): Promise<void> {
    await this.sessions.incrementInterruptions(sessionId);
  }
}
