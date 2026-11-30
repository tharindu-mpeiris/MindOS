import { Module } from '@nestjs/common';
import { ChatController } from './chat.controller';
import { ChatGateway } from './chat.gateway';
import { ChatService } from './application/chat.service';
import { ChatRepository } from './application/chat.repository.port';
import { PrismaChatRepository } from './infrastructure/prisma-chat.repository';

/**
 * Chat feature module. Binds the repository port to its Prisma implementation
 * and wires the REST controller + WebSocket gateway to the application service.
 * AiPort and PrismaService come from global modules.
 */
@Module({
  controllers: [ChatController],
  providers: [
    ChatService,
    ChatGateway,
    { provide: ChatRepository, useClass: PrismaChatRepository },
  ],
  exports: [ChatService],
})
export class ChatModule {}
