import type { MessageRole } from '@mindos/shared';

export interface ChatRecord {
  id: string;
  userId: string;
  title: string;
  model: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface MessageRecord {
  id: string;
  chatId: string;
  userId: string;
  role: MessageRole;
  content: string;
  metadata: Record<string, unknown>;
  createdAt: Date;
}

export interface CreateMessageParams {
  chatId: string;
  userId: string;
  role: MessageRole;
  content: string;
  metadata?: Record<string, unknown>;
}

/**
 * Persistence port for the chat aggregate. The application service depends on
 * this interface; the Prisma implementation lives in infrastructure/.
 */
export abstract class ChatRepository {
  abstract createChat(params: {
    userId: string;
    title: string;
    model: string;
  }): Promise<ChatRecord>;

  abstract findChatById(id: string): Promise<ChatRecord | null>;

  abstract listChats(userId: string): Promise<ChatRecord[]>;

  abstract touchChat(id: string, title?: string): Promise<void>;

  abstract listMessages(chatId: string): Promise<MessageRecord[]>;

  abstract createMessage(params: CreateMessageParams): Promise<MessageRecord>;
}
