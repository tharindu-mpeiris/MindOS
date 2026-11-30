import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../../core/prisma/prisma.service';
import type { DedupCandidate } from '@mindos/shared';
import type { ScoredMemory } from '../domain/memory-ranking.service';
import type {
  CreateMemoryInput,
  MemoryRepositoryPort,
} from '../application/ports/memory.repository.port';

/**
 * Long-term memory persistence.
 *
 * Retrieval is a pgvector KNN filtered by user; the blended ranking is applied
 * in the domain service afterwards, so the SQL stays simple and the ranking
 * stays testable without a database.
 */
@Injectable()
export class PrismaMemoryRepository implements MemoryRepositoryPort {
  private readonly logger = new Logger(PrismaMemoryRepository.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Nearest memories by cosine distance.
   *
   * Superseded memories are excluded: a corrected fact must stop being
   * retrieved, but stays in the table for audit.
   */
  async searchByVector(
    userId: string,
    embedding: number[],
    limit = 20,
  ): Promise<ScoredMemory[]> {
    const vector = `[${embedding.join(',')}]`;

    const rows = await this.prisma.$queryRawUnsafe<
      Array<{
        id: string;
        content: string;
        kind: ScoredMemory['kind'];
        importance: number;
        similarity: number;
        lastUsedAt: Date | null;
        createdAt: Date;
      }>
    >(
      `
      SELECT m.id,
             m.content,
             m.kind,
             m.importance,
             m."lastUsedAt",
             m."createdAt",
             1 - (e.embedding <=> $1::vector) AS similarity
      FROM memories m
      JOIN embeddings e
        ON e."ownerType" = 'MEMORY' AND e."ownerId" = m.id
      WHERE m."userId" = $2
        AND m."supersededById" IS NULL
        AND e.embedding IS NOT NULL
      ORDER BY e.embedding <=> $1::vector
      LIMIT $3
      `,
      vector,
      userId,
      limit,
    );

    return rows.map((r) => ({
      id: r.id,
      content: r.content,
      kind: r.kind,
      similarity: Number(r.similarity),
      importance: Number(r.importance),
      lastUsedAt: r.lastUsedAt,
      createdAt: r.createdAt,
    }));
  }

  /** Nearest neighbours for the dedup decision, sorted by similarity desc. */
  async nearestForDedup(
    userId: string,
    embedding: number[],
    limit = 5,
  ): Promise<DedupCandidate[]> {
    const hits = await this.searchByVector(userId, embedding, limit);
    return hits.map((h) => ({
      id: h.id,
      content: h.content,
      similarity: h.similarity,
    }));
  }

  async create(input: CreateMemoryInput): Promise<{ id: string }> {
    return this.prisma.memory.create({
      data: {
        userId: input.userId,
        content: input.content,
        kind: input.kind,
        importance: input.importance,
        confidence: input.confidence,
        source: input.source ?? null,
        sourceTurnId: input.sourceTurnId ?? null,
        lastUsedAt: new Date(),
      },
      select: { id: true },
    });
  }

  /** Same fact restated — strengthen it instead of inserting a duplicate. */
  async reinforce(id: string, userId: string): Promise<void> {
    await this.prisma.memory.updateMany({
      where: { id, userId },
      data: {
        accessCount: { increment: 1 },
        lastUsedAt: new Date(),
        importance: { increment: 0.05 },
      },
    });
  }

  /** Record `newId` as the correction of `oldId`. */
  async supersede(oldId: string, newId: string, userId: string): Promise<void> {
    await this.prisma.memory.updateMany({
      where: { id: oldId, userId },
      data: { supersededById: newId },
    });
  }

  /**
   * Bump usage for retrieved memories.
   *
   * Fire-and-forget: this is a reinforcement signal, and blocking a voice turn
   * on it would put a database round-trip on the critical path for no user
   * benefit.
   */
  markUsed(ids: string[], userId: string): void {
    if (ids.length === 0) return;
    void this.prisma.memory
      .updateMany({
        where: { id: { in: ids }, userId },
        data: { lastUsedAt: new Date(), accessCount: { increment: 1 } },
      })
      .catch((err: unknown) =>
        this.logger.warn(`failed to mark memories used: ${String(err)}`),
      );
  }
}
