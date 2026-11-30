import { Injectable, Logger } from '@nestjs/common';
import type {
  Citation,
  SearchHit,
  SendMessageInput,
} from '@mindos/shared';
import { RAG_TOP_K } from '@mindos/shared';
import { DEFAULT_CHAT_MODEL } from '@mindos/gemini';
import { AiPort, ChatTurn } from '../../ai/ai.port';
import {
  ChatAccessDeniedError,
  ChatNotFoundError,
} from '../domain/chat.errors';
import {
  ChatRecord,
  ChatRepository,
  MessageRecord,
} from './chat.repository.port';

/** How many prior messages to include as conversational context. */
const HISTORY_WINDOW = 12;

const BASE_SYSTEM_PROMPT = `You are MindOS, the user's AI second brain.
Answer clearly and concisely. When context from the user's knowledge base is
provided, ground your answer in it and cite the sources you used by their [n]
markers. If the context does not contain the answer, say so and answer from
general knowledge, making the distinction explicit.`;

export interface StreamCallbacks {
  onToken: (token: string) => void;
}

@Injectable()
export class ChatService {
  private readonly logger = new Logger(ChatService.name);

  constructor(
    private readonly repo: ChatRepository,
    private readonly ai: AiPort,
  ) {}

  async createChat(
    userId: string,
    input: { title?: string; model?: string },
  ): Promise<ChatRecord> {
    return this.repo.createChat({
      userId,
      title: input.title?.trim() || 'New chat',
      model: input.model ?? DEFAULT_CHAT_MODEL,
    });
  }

  async listChats(userId: string): Promise<ChatRecord[]> {
    return this.repo.listChats(userId);
  }

  /** Load a chat and assert the caller owns it. */
  private async assertOwnedChat(
    userId: string,
    chatId: string,
  ): Promise<ChatRecord> {
    const chat = await this.repo.findChatById(chatId);
    if (!chat) throw new ChatNotFoundError(chatId);
    if (chat.userId !== userId) throw new ChatAccessDeniedError();
    return chat;
  }

  async getMessages(
    userId: string,
    chatId: string,
  ): Promise<MessageRecord[]> {
    await this.assertOwnedChat(userId, chatId);
    return this.repo.listMessages(chatId);
  }

  /**
   * Core RAG + streaming flow:
   *   1. persist the user's message
   *   2. retrieve relevant chunks (optional)
   *   3. compose prompt (system + context + history + user)
   *   4. stream tokens via callback, accumulating the reply
   *   5. persist the assistant message with citations
   */
  async streamReply(
    userId: string,
    chatId: string,
    input: SendMessageInput,
    cb: StreamCallbacks,
  ): Promise<MessageRecord> {
    const chat = await this.assertOwnedChat(userId, chatId);

    await this.repo.createMessage({
      chatId,
      userId,
      role: 'USER',
      content: input.content,
    });

    let hits: SearchHit[] = [];
    if (input.useRag) {
      try {
        hits = await this.ai.search({
          userId,
          query: input.content,
          topK: RAG_TOP_K,
        });
      } catch (err) {
        // RAG is best-effort — a retrieval failure must not break chat.
        this.logger.warn(`RAG retrieval failed, continuing: ${String(err)}`);
      }
    }

    const history = await this.repo.listMessages(chatId);
    const turns = this.composePrompt(history, hits);

    let answer = '';
    for await (const { token } of this.ai.streamChat({
      model: chat.model,
      messages: turns,
    })) {
      answer += token;
      cb.onToken(token);
    }

    const citations = this.toCitations(hits);
    const assistant = await this.repo.createMessage({
      chatId,
      userId,
      role: 'ASSISTANT',
      content: answer,
      metadata: { citations, usedRag: input.useRag && hits.length > 0 },
    });

    // Title a fresh chat from its first exchange.
    if (chat.title === 'New chat') {
      await this.repo.touchChat(chatId, this.deriveTitle(input.content));
    } else {
      await this.repo.touchChat(chatId);
    }

    return assistant;
  }

  /** Build the model input from history + retrieved context. */
  private composePrompt(
    history: MessageRecord[],
    hits: SearchHit[],
  ): ChatTurn[] {
    const contextBlock =
      hits.length > 0
        ? '\n\nContext from the user\'s knowledge base:\n' +
          hits
            .map((h, i) => `[${i + 1}] (${h.ownerType}) ${h.content}`)
            .join('\n')
        : '';

    const system: ChatTurn = {
      role: 'system',
      content: BASE_SYSTEM_PROMPT + contextBlock,
    };

    const recent = history
      .slice(-HISTORY_WINDOW)
      .filter((m) => m.role === 'USER' || m.role === 'ASSISTANT')
      .map<ChatTurn>((m) => ({
        role: m.role === 'USER' ? 'user' : 'assistant',
        content: m.content,
      }));

    return [system, ...recent];
  }

  private toCitations(hits: SearchHit[]): Citation[] {
    return hits.map((h) => ({
      ownerType: h.ownerType,
      ownerId: h.ownerId,
      chunkIndex: h.chunkIndex,
      snippet: h.content.slice(0, 240),
      score: h.score,
    }));
  }

  private deriveTitle(firstMessage: string): string {
    const t = firstMessage.trim().replace(/\s+/g, ' ');
    return t.length > 60 ? `${t.slice(0, 57)}…` : t;
  }
}
