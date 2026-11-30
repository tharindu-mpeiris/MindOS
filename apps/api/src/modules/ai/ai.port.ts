import type { SearchHit } from '@mindos/shared';

export interface IngestParams {
  userId: string;
  ownerType: 'NOTE' | 'FILE' | 'MEMORY';
  ownerId: string;
  text: string;
}

export interface SearchParams {
  userId: string;
  query: string;
  topK?: number;
  sources?: Array<'NOTE' | 'FILE' | 'MEMORY'>;
}

export interface ChatTurn {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ChatStreamParams {
  /** Omit to use the AI service's configured default. */
  model?: string;
  messages: ChatTurn[];
}

/**
 * Embedding intent.
 *
 * Gemini embeds queries and documents into deliberately asymmetric spaces, so
 * this is required rather than defaulted: getting it backwards degrades recall
 * silently, with no error to notice.
 */
export type EmbedTaskType =
  | 'RETRIEVAL_QUERY'
  | 'RETRIEVAL_DOCUMENT'
  | 'SEMANTIC_SIMILARITY'
  | 'CLASSIFICATION'
  | 'CLUSTERING';

export interface EmbedParams {
  texts: string[];
  taskType: EmbedTaskType;
}

/**
 * Port to the AI (FastAPI) service. The chat/notes/files modules depend on this
 * abstraction, never on HTTP — so the AI service can be swapped, mocked in
 * tests, or split into more services without touching domain code.
 */
export abstract class AiPort {
  /** Chunk, embed, and upsert content into the vector store. */
  abstract ingest(params: IngestParams): Promise<{ chunks: number }>;

  /** Semantic (RAG) retrieval scoped to the user. */
  abstract search(params: SearchParams): Promise<SearchHit[]>;

  /**
   * Raw embeddings, in request order.
   *
   * Exists so callers that own their own vector queries — long-term memory
   * retrieval, in particular — can produce a query vector without duplicating
   * the provider credentials or, worse, the model choice. The vector must come
   * from the same model that wrote the rows being searched.
   */
  abstract embed(params: EmbedParams): Promise<number[][]>;

  /** Stream a chat completion token-by-token. */
  abstract streamChat(
    params: ChatStreamParams,
  ): AsyncIterable<{ token: string }>;
}
