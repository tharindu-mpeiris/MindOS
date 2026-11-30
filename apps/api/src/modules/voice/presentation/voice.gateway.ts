import { Logger } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';
import { z } from 'zod';
import { WS_EVENTS } from '@mindos/shared';
import { PrismaService } from '../../../core/prisma/prisma.service';
import { wsConnections } from '../../../core/telemetry/metrics';
import { authenticateSocket } from '../../../core/ws/ws-auth';
import { validateWsPayload } from '../../../core/ws/ws-validate';
import { ConfirmationService } from '../../tools/application/confirmation.service';
import { VoiceSessionService } from '../application/voice-session.service';

interface AuthedSocket extends Socket {
  data: { userId?: string; sessionId?: string };
}

const startSchema = z.object({
  agentId: z.string().uuid().optional(),
  locale: z.string().min(2).max(10).default('en-US'),
  recordingEnabled: z.boolean().default(false),
});

const endSchema = z.object({ sessionId: z.string().uuid() });

const confirmReplySchema = z.object({
  turnId: z.string(),
  executionId: z.string(),
  approved: z.boolean(),
});

/**
 * Voice control channel.
 *
 * Media flows over WebRTC via LiveKit; this carries the *UI* event stream —
 * transcripts, agent state, tool progress, confirmations. Keeping them
 * separate means the UI stream survives media reconnects and stays debuggable
 * with the tooling already in the repo.
 */
@WebSocketGateway({
  namespace: '/voice',
  cors: {
    origin: (process.env.WEB_ORIGIN ?? 'http://localhost:3000').split(','),
    credentials: true,
  },
})
export class VoiceGateway implements OnGatewayConnection, OnGatewayDisconnect {
  private readonly logger = new Logger(VoiceGateway.name);

  @WebSocketServer()
  private server!: Server;

  constructor(
    private readonly sessions: VoiceSessionService,
    private readonly confirmations: ConfirmationService,
    private readonly prisma: PrismaService,
  ) {}

  async handleConnection(client: AuthedSocket): Promise<void> {
    const userId = await authenticateSocket(client);
    if (!userId) {
      client.disconnect(true);
      return;
    }
    client.data.userId = userId;
    await client.join(`user:${userId}`);
    wsConnections.inc({ namespace: 'voice' });
    client.emit(WS_EVENTS.CONNECTION_READY, {
      userId,
      serverTime: new Date().toISOString(),
    });
  }

  handleDisconnect(): void {
    wsConnections.dec({ namespace: 'voice' });
  }

  @SubscribeMessage(WS_EVENTS.VOICE_START)
  async onStart(
    @ConnectedSocket() client: AuthedSocket,
    @MessageBody() raw: unknown,
  ): Promise<void> {
    const userId = client.data.userId;
    if (!userId) return;

    const dto = validateWsPayload(client, startSchema, raw, 'voice.error');
    if (!dto) return;

    try {
      const session = await this.sessions.start({ userId, ...dto });
      client.data.sessionId = session.sessionId;
      await client.join(`session:${session.sessionId}`);
      client.emit(WS_EVENTS.VOICE_CONNECTED, session);
    } catch (err) {
      const code = (err as { code?: string }).code ?? 'VOICE_START_FAILED';
      client.emit('voice.error', {
        code,
        message: err instanceof Error ? err.message : 'Failed to start session',
      });
    }
  }

  @SubscribeMessage(WS_EVENTS.VOICE_END)
  async onEnd(
    @ConnectedSocket() client: AuthedSocket,
    @MessageBody() raw: unknown,
  ): Promise<void> {
    const userId = client.data.userId;
    if (!userId) return;

    const dto = validateWsPayload(client, endSchema, raw, 'voice.error');
    if (!dto) return;

    await this.sessions.end(dto.sessionId, userId, 'user_ended');
    client.emit(WS_EVENTS.VOICE_ENDED, { sessionId: dto.sessionId });
  }

  /**
   * User's decision on a WRITE/EXTERNAL tool.
   *
   * Approval is this explicit event carrying the execution id — never inferred
   * from a substring match on the transcript, which would make the gate
   * defeatable by a transcription error.
   */
  @SubscribeMessage(WS_EVENTS.TOOL_CONFIRM_REPLY)
  onConfirmReply(
    @ConnectedSocket() client: AuthedSocket,
    @MessageBody() raw: unknown,
  ): void {
    const dto = validateWsPayload(
      client,
      confirmReplySchema,
      raw,
      'voice.error',
    );
    if (!dto) return;
    this.confirmations.resolve(dto.executionId, dto.approved);
  }

  /** Fan out an event to everyone watching a session. */
  emitToSession(sessionId: string, event: string, payload: unknown): void {
    this.server?.to(`session:${sessionId}`).emit(event, payload);
  }

  /** Resolve the owning user for a session (internal controller helper). */
  async userIdForSession(sessionId: string): Promise<string> {
    const session = await this.prisma.voiceSession.findUnique({
      where: { id: sessionId },
      select: { userId: true },
    });
    if (!session) throw new Error(`Unknown voice session ${sessionId}`);
    return session.userId;
  }
}
