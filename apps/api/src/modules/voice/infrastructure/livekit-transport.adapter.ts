import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  AccessToken,
  AgentDispatchClient,
  RoomServiceClient,
} from 'livekit-server-sdk';
import type { Env } from '../../../core/config/env.validation';
import {
  TOKEN_TTL_SECONDS,
  VoiceNotConfiguredError,
  VoiceTransportError,
  roomNameFor,
} from '../domain/voice-session';
import type {
  AgentDispatchMetadata,
  RealtimeTransportPort,
  RoomGrant,
} from '../application/ports/realtime-transport.port';

/**
 * LiveKit adapter.
 *
 * Token grants are deliberately minimal: one room, publish + subscribe, and
 * nothing else. No `roomAdmin`, no `roomCreate` — a leaked client token must
 * not be able to enumerate or destroy other rooms
 * (docs/architecture/08-security.md#voice-specific-concerns).
 */
@Injectable()
export class LiveKitTransportAdapter implements RealtimeTransportPort {
  private readonly logger = new Logger(LiveKitTransportAdapter.name);
  private readonly url?: string;
  private readonly apiKey?: string;
  private readonly apiSecret?: string;
  private readonly rooms?: RoomServiceClient;
  private readonly dispatch?: AgentDispatchClient;

  /**
   * Must match `agent_name` in apps/voice WorkerOptions. The worker uses
   * explicit dispatch, so a room with no dispatch request gets no agent — it
   * just sits empty until `emptyTimeout`.
   */
  private static readonly AGENT_NAME = 'mindos';

  constructor(config: ConfigService<Env, true>) {
    this.url = config.get('LIVEKIT_URL', { infer: true });
    this.apiKey = config.get('LIVEKIT_API_KEY', { infer: true });
    this.apiSecret = config.get('LIVEKIT_API_SECRET', { infer: true });

    if (this.isConfigured()) {
      // The management API speaks HTTP(S); the client URL is ws(s).
      const httpUrl = this.url!.replace(/^ws/, 'http');
      this.rooms = new RoomServiceClient(httpUrl, this.apiKey, this.apiSecret);
      this.dispatch = new AgentDispatchClient(
        httpUrl,
        this.apiKey,
        this.apiSecret,
      );
      this.logger.log('LiveKit transport configured');
    } else {
      this.logger.warn(
        'LiveKit not configured — voice sessions will be refused. ' +
          'The legacy browser Web Speech path still works.',
      );
    }
  }

  isConfigured(): boolean {
    return Boolean(this.url && this.apiKey && this.apiSecret);
  }

  async createRoom(
    sessionId: string,
    userId: string,
    dispatch: AgentDispatchMetadata,
  ): Promise<RoomGrant> {
    this.assertConfigured();
    const roomName = roomNameFor(sessionId);

    try {
      await this.rooms!.createRoom({
        name: roomName,
        emptyTimeout: 300,
        maxParticipants: 2, // the user and the agent, nothing else
      });

      // Request a worker. Without this the room is created but no agent ever
      // joins — the user connects to silence. Metadata carries the ids the
      // worker needs to call back into the turn runtime.
      await this.dispatch!.createDispatch(
        roomName,
        LiveKitTransportAdapter.AGENT_NAME,
        { metadata: JSON.stringify(dispatch) },
      );
    } catch (err) {
      throw new VoiceTransportError(
        err instanceof Error ? err.message : String(err),
      );
    }

    return this.mintToken(roomName, userId);
  }

  async refreshToken(roomName: string, userId: string): Promise<RoomGrant> {
    this.assertConfigured();
    return this.mintToken(roomName, userId);
  }

  async closeRoom(roomName: string): Promise<void> {
    if (!this.isConfigured()) return;
    try {
      await this.rooms!.deleteRoom(roomName);
    } catch (err) {
      // Already gone is a success for our purposes — the goal is "no room".
      this.logger.warn(`closeRoom(${roomName}) failed: ${String(err)}`);
    }
  }

  private async mintToken(
    roomName: string,
    userId: string,
  ): Promise<RoomGrant> {
    const token = new AccessToken(this.apiKey, this.apiSecret, {
      identity: userId,
      ttl: TOKEN_TTL_SECONDS,
    });

    token.addGrant({
      room: roomName,
      roomJoin: true,
      canPublish: true,
      canSubscribe: true,
      canPublishData: true,
      // Deliberately omitted: roomAdmin, roomCreate, roomList.
    });

    return {
      roomName,
      token: await token.toJwt(),
      url: this.url!,
      expiresAt: new Date(Date.now() + TOKEN_TTL_SECONDS * 1_000),
    };
  }

  private assertConfigured(): void {
    if (!this.isConfigured()) throw new VoiceNotConfiguredError();
  }
}
