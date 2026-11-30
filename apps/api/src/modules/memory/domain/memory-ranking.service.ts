export interface ScoredMemory {
  id: string;
  content: string;
  kind: 'SEMANTIC' | 'EPISODIC' | 'PROCEDURAL';
  /** Cosine similarity to the query, 0..1. */
  similarity: number;
  /** Stored importance, 0..1. */
  importance: number;
  lastUsedAt: Date | null;
  createdAt: Date;
}

export interface RankedMemory extends ScoredMemory {
  score: number;
  recency: number;
}

/** Half-life of a memory's recency contribution, in days. */
export const MEMORY_HALF_LIFE_DAYS = 30;

const W_SIMILARITY = 0.55;
const W_RECENCY = 0.25;
const W_IMPORTANCE = 0.2;

/**
 * Blends semantic similarity with recency decay and stored importance.
 *
 * Similarity alone is the wrong ranking: it surfaces stale, unimportant facts
 * that happen to be lexically close to the query. Blending in recency and
 * importance is what makes retrieved memory feel like the assistant knows the
 * user rather than grepping them.
 *
 * Pure function of its inputs — no I/O, so it is exhaustively unit-testable
 * (docs/architecture/03-backend.md#domain-services).
 */
export class MemoryRankingService {
  rank(candidates: readonly ScoredMemory[], now: Date = new Date()): RankedMemory[] {
    return candidates
      .map((memory) => {
        const reference = memory.lastUsedAt ?? memory.createdAt;
        const ageDays = Math.max(
          0,
          (now.getTime() - reference.getTime()) / 86_400_000,
        );
        const recency = Math.exp(-ageDays / MEMORY_HALF_LIFE_DAYS);

        const score =
          W_SIMILARITY * clamp01(memory.similarity) +
          W_RECENCY * recency +
          W_IMPORTANCE * clamp01(memory.importance);

        return { ...memory, recency, score };
      })
      .sort((a, b) => b.score - a.score);
  }

  /**
   * Nightly decay. Frequently retrieved memories have `lastUsedAt` bumped, so
   * they resist decay — a lightweight reinforcement signal that keeps useful
   * facts alive and lets one-off noise fade.
   */
  decayScore(memory: Pick<ScoredMemory, 'lastUsedAt' | 'createdAt' | 'importance'>, now = new Date()): number {
    const reference = memory.lastUsedAt ?? memory.createdAt;
    const ageDays = Math.max(0, (now.getTime() - reference.getTime()) / 86_400_000);
    const recency = Math.exp(-ageDays / MEMORY_HALF_LIFE_DAYS);
    // Important memories decay more slowly.
    return clamp01(recency * (0.5 + 0.5 * clamp01(memory.importance)));
  }
}

function clamp01(value: number): number {
  if (Number.isNaN(value)) return 0;
  return Math.min(1, Math.max(0, value));
}
