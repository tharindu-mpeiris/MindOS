import { z } from 'zod';

export const memoryKind = z.enum(['SEMANTIC', 'EPISODIC', 'PROCEDURAL']);
export type MemoryKind = z.infer<typeof memoryKind>;

export const createMemorySchema = z.object({
  content: z.string().min(1).max(8_000),
  kind: memoryKind.default('SEMANTIC'),
  importance: z.number().min(0).max(1).default(0.5),
  source: z.string().max(200).optional(),
});
export type CreateMemoryInput = z.infer<typeof createMemorySchema>;

export const updateMemorySchema = createMemorySchema.partial();
export type UpdateMemoryInput = z.infer<typeof updateMemorySchema>;

export interface MemoryDTO {
  id: string;
  content: string;
  kind: MemoryKind;
  importance: number;
  source: string | null;
  lastUsedAt: string | null;
  createdAt: string;
  updatedAt: string;
}
