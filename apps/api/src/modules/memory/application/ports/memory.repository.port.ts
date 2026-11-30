import type { DedupCandidate } from '@mindos/shared';
import type { ScoredMemory } from '../../domain/memory-ranking.service';

export const MEMORY_REPOSITORY = Symbol('MemoryRepository');

export interface CreateMemoryInput {
  userId: string;
  content: string;
  kind: 'SEMANTIC' | 'EPISODIC' | 'PROCEDURAL';
  importance: number;
  confidence: number;
  source?: string;
  sourceTurnId?: string;
}

/**
 * Long-term memory persistence.
 *
 * Exists so ContextBuilderService can retrieve memories without importing the
 * Prisma adapter directly — application code depends on this interface, and
 * the binding happens in the module. That is not ceremony: retrieval is the
 * part of this system most likely to move (a dedicated vector store, a hybrid
 * keyword pass), and the port is what makes that a one-file change.
 */
export interface MemoryRepositoryPort {
  /** Nearest memories by cosine distance, excluding superseded rows. */
  searchByVector(
    userId: string,
    embedding: number[],
    limit?: number,
  ): Promise<ScoredMemory[]>;

  /** Nearest neighbours for the dedup decision, sorted by similarity desc. */
  nearestForDedup(
    userId: string,
    embedding: number[],
    limit?: number,
  ): Promise<DedupCandidate[]>;

  create(input: CreateMemoryInput): Promise<{ id: string }>;

  /** Same fact restated — strengthen it instead of inserting a duplicate. */
  reinforce(id: string, userId: string): Promise<void>;

  /** Record `newId` as the correction of `oldId`. */
  supersede(oldId: string, newId: string, userId: string): Promise<void>;

  /**
   * Bump usage for retrieved memories.
   *
   * Deliberately synchronous and fire-and-forget: this is a reinforcement
   * signal, and awaiting a database round-trip for it would put writes on the
   * critical path of a voice turn for no user-visible benefit.
   */
  markUsed(ids: string[], userId: string): void;
}
