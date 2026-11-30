import { Logger } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  SubscribeMessage,
  WebSocketGateway,
} from '@nestjs/websockets';
import type { Socket } from 'socket.io';
import { sendMessageSchema, WS_EVENTS } from '@mindos/shared';
import { authenticateSocket } from '../../core/ws/ws-auth';
import { ChatService } from './application/chat.service';

interface AuthedSocket extends Socket {
  data: { userId?: string };
}

/**
 * Realtime chat streaming. Auth is enforced at connection time via the Better
 * Auth session cookie sent with the Socket.IO handshake; each socket is bound
 * to a userId and joins a per-user room.
 */
@WebSocketGateway({
  namespace: '/chat',
  cors: {
    origin: (process.env.WEB_ORIGIN ?? 'http://localhost:3000').split(','),
    credentials: true,
  },
})
export class ChatGateway implements OnGatewayConnection {
  private readonly logger = new Logger(ChatGateway.name);

  constructor(private readonly chat: ChatService) {}

  async handleConnection(client: AuthedSocket): Promise<void> {
    const userId = await authenticateSocket(client);
    if (!userId) {
      client.emit(WS_EVENTS.CHAT_ERROR, { message: 'Unauthorized' });
      client.disconnect(true);
      return;
    }
    client.data.userId = userId;
    await client.join(`user:${userId}`);
  }

  @SubscribeMessage('chat:send')
  async onSend(
    @ConnectedSocket() client: AuthedSocket,
    @MessageBody() raw: unknown,
  ): Promise<void> {
    const userId = client.data.userId;
    if (!userId) {
      client.emit(WS_EVENTS.CHAT_ERROR, { message: 'Unauthorized' });
      return;
    }

    // The client sends { chatId, content, useRag?, agentId? }. Validate the
    // message body with the shared schema and read chatId from the envelope.
    const envelope = raw as { chatId?: string };
    const body = sendMessageSchema.safeParse(raw);
    if (!body.success || !envelope.chatId) {
      client.emit(WS_EVENTS.CHAT_ERROR, {
        message: 'Invalid payload: chatId and content are required',
      });
      return;
    }

    try {
      const assistant = await this.chat.streamReply(
        userId,
        envelope.chatId,
        body.data,
        { onToken: (token) => client.emit(WS_EVENTS.CHAT_TOKEN, { token }) },
      );

      client.emit(WS_EVENTS.CHAT_DONE, {
        id: assistant.id,
        chatId: assistant.chatId,
        role: assistant.role,
        content: assistant.content,
        metadata: assistant.metadata,
        createdAt: assistant.createdAt.toISOString(),
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Failed to generate reply';
      this.logger.error(`chat:send failed: ${message}`);
      client.emit(WS_EVENTS.CHAT_ERROR, { message });
    }
  }
}
