import { Injectable } from '@nestjs/common';
import type { MessageRole } from '@mindos/shared';
import { PrismaService } from '../../../core/prisma/prisma.service';
import {
  ChatRecord,
  ChatRepository,
  CreateMessageParams,
  MessageRecord,
} from '../application/chat.repository.port';

/** Prisma-backed implementation of the ChatRepository port. */
@Injectable()
export class PrismaChatRepository extends ChatRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async createChat(params: {
    userId: string;
    title: string;
    model: string;
  }): Promise<ChatRecord> {
    return this.prisma.chat.create({ data: params });
  }

  async findChatById(id: string): Promise<ChatRecord | null> {
    return this.prisma.chat.findUnique({ where: { id } });
  }

  async listChats(userId: string): Promise<ChatRecord[]> {
    return this.prisma.chat.findMany({
      where: { userId },
      orderBy: { updatedAt: 'desc' },
    });
  }

  async touchChat(id: string, title?: string): Promise<void> {
    await this.prisma.chat.update({
      where: { id },
      data: { updatedAt: new Date(), ...(title ? { title } : {}) },
    });
  }

  async listMessages(chatId: string): Promise<MessageRecord[]> {
    const rows = await this.prisma.message.findMany({
      where: { chatId },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((m) => ({
      id: m.id,
      chatId: m.chatId,
      userId: m.userId,
      role: m.role as MessageRole,
      content: m.content,
      metadata: (m.metadata ?? {}) as Record<string, unknown>,
      createdAt: m.createdAt,
    }));
  }

  async createMessage(params: CreateMessageParams): Promise<MessageRecord> {
    const m = await this.prisma.message.create({
      data: {
        chatId: params.chatId,
        userId: params.userId,
        role: params.role,
        content: params.content,
        metadata: (params.metadata ?? {}) as object,
      },
    });
    return {
      id: m.id,
      chatId: m.chatId,
      userId: m.userId,
      role: m.role as MessageRole,
      content: m.content,
      metadata: (m.metadata ?? {}) as Record<string, unknown>,
      createdAt: m.createdAt,
    };
  }
}
