import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import {
  ChatDTO,
  ChatMessageDTO,
  createChatSchema,
  type CreateChatInput,
} from '@mindos/shared';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { ZodValidationPipe } from '../../core/pipes/zod-validation.pipe';
import { ChatService } from './application/chat.service';
import type {
  ChatRecord,
  MessageRecord,
} from './application/chat.repository.port';

/**
 * REST surface for chats. Message *streaming* happens over WebSocket
 * (chat.gateway); these endpoints handle CRUD/history.
 */
@Controller('chats')
export class ChatController {
  constructor(private readonly chat: ChatService) {}

  @Post()
  async create(
    @CurrentUser('id') userId: string,
    @Body(new ZodValidationPipe(createChatSchema)) dto: CreateChatInput,
  ): Promise<ChatDTO> {
    const chat = await this.chat.createChat(userId, dto);
    return this.toChatDTO(chat);
  }

  @Get()
  async list(@CurrentUser('id') userId: string): Promise<ChatDTO[]> {
    const chats = await this.chat.listChats(userId);
    return chats.map((c) => this.toChatDTO(c));
  }

  @Get(':id/messages')
  async messages(
    @CurrentUser('id') userId: string,
    @Param('id') chatId: string,
  ): Promise<ChatMessageDTO[]> {
    const messages = await this.chat.getMessages(userId, chatId);
    return messages.map((m) => this.toMessageDTO(m));
  }

  private toChatDTO(c: ChatRecord): ChatDTO {
    return {
      id: c.id,
      title: c.title,
      model: c.model,
      createdAt: c.createdAt.toISOString(),
      updatedAt: c.updatedAt.toISOString(),
    };
  }

  private toMessageDTO(m: MessageRecord): ChatMessageDTO {
    return {
      id: m.id,
      chatId: m.chatId,
      role: m.role,
      content: m.content,
      metadata: m.metadata,
      createdAt: m.createdAt.toISOString(),
    };
  }
}
