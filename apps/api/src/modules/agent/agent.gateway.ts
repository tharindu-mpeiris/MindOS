import { Logger } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
} from '@nestjs/websockets';
import type { Socket } from 'socket.io';
import { agentAskSchema, WS_EVENTS } from '@mindos/shared';
import { authenticateSocket } from '../../core/ws/ws-auth';
import { validateWsPayload } from '../../core/ws/ws-validate';
import { wsConnections } from '../../core/telemetry/metrics';
import {
  ConversationService,
  type ConversationSession,
} from './application/conversation.service';

interface AuthedSocket extends Socket {
  data: {
    userId?: string;
    session?: ConversationSession;
  };
}

/**
 * MINDOS realtime channel.
 *
 * On connect the socket opens a conversation — profile, knowledge graph and
 * the previous session's summary are loaded, and the greeting is pushed before
 * the user has said anything. Each `agent:ask` then streams tokens as they are
 * generated, so the client begins speaking mid-generation rather than after it.
 *
 * The gateway holds no conversation logic; it translates socket events onto
 * ConversationService and back. Session state lives on `socket.data` because a
 * socket *is* the session boundary here — a reconnect should start fresh
 * rather than silently resume a conversation the user walked away from.
 */
@WebSocketGateway({
  namespace: '/agent',
  cors: {
    origin: (process.env.WEB_ORIGIN ?? 'http://localhost:3000').split(','),
    credentials: true,
  },
})
export class AgentGateway implements OnGatewayConnection, OnGatewayDisconnect {
  private readonly logger = new Logger(AgentGateway.name);

  constructor(private readonly conversation: ConversationService) {}

  async handleConnection(client: AuthedSocket): Promise<void> {
    const userId = await authenticateSocket(client);
    if (!userId) {
      client.disconnect(true);
      return;
    }
    client.data.userId = userId;
    wsConnections.inc({ namespace: 'agent' });

    try {
      const opened = await this.conversation.open(userId, { modality: 'voice' });
      client.data.session = {
        sessionId: opened.sessionId,
        agentId: opened.agentId,
      };

      // The greeting is spoken by the client, so it travels the same path as a
      // generated reply — one code path for "the assistant said something".
      client.emit(WS_EVENTS.AGENT_STATE, { state: 'speaking' });
      client.emit(WS_EVENTS.AGENT_REPLY, {
        text: opened.greeting,
        graphMutations: 0,
      });
      client.emit(WS_EVENTS.AGENT_STATE, { state: 'idle' });
    } catch (err) {
      // A failed bootstrap must not leave a dead socket. The user can still
      // talk; they just do not get greeted.
      this.logger.error(`session open failed: ${String(err)}`);
      client.emit(WS_EVENTS.AGENT_STATE, { state: 'idle' });
    }
  }

  handleDisconnect(client: AuthedSocket): void {
    wsConnections.dec({ namespace: 'agent' });
    const { userId, session } = client.data;
    if (!userId || !session) return;

    // Fire-and-forget: the socket is already gone, and summarisation is a
    // background job regardless.
    void this.conversation
      .close(userId, session.sessionId)
      .catch((err: unknown) =>
        this.logger.warn(`session close failed: ${String(err)}`),
      );
  }

  @SubscribeMessage(WS_EVENTS.AGENT_ASK)
  async onAsk(
    @ConnectedSocket() client: AuthedSocket,
    @MessageBody() raw: unknown,
  ): Promise<void> {
    const userId = client.data.userId;
    if (!userId) {
      client.emit(WS_EVENTS.AGENT_ERROR, { message: 'Unauthorized' });
      return;
    }

    const payload = validateWsPayload(
      client,
      agentAskSchema,
      raw,
      WS_EVENTS.AGENT_ERROR,
    );
    if (!payload) return;

    // A socket that connected while the database was briefly unavailable has
    // no session; recover rather than refusing every subsequent utterance.
    const session = client.data.session ?? (await this.reopen(client, userId));
    if (!session) {
      client.emit(WS_EVENTS.AGENT_ERROR, {
        message: 'Could not start a conversation',
      });
      return;
    }

    client.emit(WS_EVENTS.AGENT_STATE, { state: 'thinking' });

    let stepIndex = 0;
    let speaking = false;

    try {
      const result = await this.conversation.ask(
        userId,
        session,
        payload.transcript,
        { useRag: payload.useRag, modality: 'voice' },
        {
          onToken: (token) => {
            // The first token is the moment the client can start speaking.
            if (!speaking) {
              speaking = true;
              client.emit(WS_EVENTS.AGENT_STATE, { state: 'speaking' });
            }
            client.emit(WS_EVENTS.AGENT_TOKEN, { token });
          },
          onToolStarted: (tool, label) =>
            client.emit(WS_EVENTS.AGENT_STEP, {
              index: stepIndex++,
              type: 'tool_call',
              label,
              tool,
            }),
          onToolCompleted: (tool, ok, durationMs) =>
            client.emit(WS_EVENTS.AGENT_STEP, {
              index: stepIndex++,
              type: 'tool_result',
              label: ok ? `${tool} finished` : `${tool} failed`,
              tool,
              detail: `${Math.round(durationMs)}ms`,
            }),
          // Emitted the moment the tool runs rather than with the final reply,
          // so the panel opens while the agent is still composing what to say
          // about it.
          onUiAction: (action) =>
            client.emit(WS_EVENTS.AGENT_UI_ACTION, action),
        },
      );

      client.emit(WS_EVENTS.AGENT_REPLY, {
        text: result.text,
        graphMutations: 0,
      });
      client.emit(WS_EVENTS.AGENT_STATE, { state: 'idle' });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Agent failed to respond';
      this.logger.error(`agent ask failed: ${message}`);
      client.emit(WS_EVENTS.AGENT_ERROR, { message });
      client.emit(WS_EVENTS.AGENT_STATE, { state: 'idle' });
    }
  }

  private async reopen(
    client: AuthedSocket,
    userId: string,
  ): Promise<ConversationSession | null> {
    try {
      const opened = await this.conversation.open(userId, { modality: 'voice' });
      const session = {
        sessionId: opened.sessionId,
        agentId: opened.agentId,
      };
      client.data.session = session;
      return session;
    } catch (err) {
      this.logger.error(`session reopen failed: ${String(err)}`);
      return null;
    }
  }
}
