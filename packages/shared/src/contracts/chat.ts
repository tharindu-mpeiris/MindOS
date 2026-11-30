import { z } from 'zod';

export const messageRole = z.enum(['SYSTEM', 'USER', 'ASSISTANT', 'TOOL']);
export type MessageRole = z.infer<typeof messageRole>;

export const createChatSchema = z.object({
  title: z.string().min(1).max(200).optional(),
  model: z.string().optional(),
});
export type CreateChatInput = z.infer<typeof createChatSchema>;

export const sendMessageSchema = z.object({
  content: z.string().min(1).max(32_000),
  // When true, the assistant may retrieve from notes/files/memory (RAG).
  useRag: z.boolean().default(true),
  // Optional explicit agent to route through.
  agentId: z.string().uuid().optional(),
});
export type SendMessageInput = z.infer<typeof sendMessageSchema>;

export interface ChatMessageDTO {
  id: string;
  chatId: string;
  role: MessageRole;
  content: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface ChatDTO {
  id: string;
  title: string;
  model: string;
  createdAt: string;
  updatedAt: string;
}

/** Citation attached to an assistant message when RAG was used. */
export interface Citation {
  ownerType: 'NOTE' | 'FILE' | 'MEMORY';
  ownerId: string;
  chunkIndex: number;
  snippet: string;
  score: number;
}
