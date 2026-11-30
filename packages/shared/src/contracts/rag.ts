import { z } from 'zod';

export const searchSchema = z.object({
  query: z.string().min(1).max(2_000),
  topK: z.coerce.number().int().min(1).max(50).default(8),
  // Restrict the search to certain sources.
  sources: z
    .array(z.enum(['NOTE', 'FILE', 'MEMORY']))
    .max(3)
    .optional(),
});
export type SearchInput = z.infer<typeof searchSchema>;

export interface SearchHit {
  ownerType: 'NOTE' | 'FILE' | 'MEMORY';
  ownerId: string;
  chunkIndex: number;
  content: string;
  score: number; // cosine similarity, 0..1
  metadata: Record<string, unknown>;
}

export interface SearchResponse {
  query: string;
  hits: SearchHit[];
}

/** Payload the api sends to the ai service to embed + upsert chunks. */
export interface IngestRequest {
  userId: string;
  ownerType: 'NOTE' | 'FILE' | 'MEMORY';
  ownerId: string;
  text: string;
}
