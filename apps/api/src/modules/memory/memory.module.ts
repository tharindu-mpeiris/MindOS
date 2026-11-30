import { Module } from '@nestjs/common';
import { MemoryRankingService } from './domain/memory-ranking.service';
import { WorkingMemoryService } from './application/working-memory.service';
import { ContextBuilderService } from './application/context-builder.service';
import { PrismaMemoryRepository } from './infrastructure/prisma-memory.repository';
import { MEMORY_REPOSITORY } from './application/ports/memory.repository.port';

/**
 * Memory tiers and turn-context assembly.
 *
 * The `Memory` table has existed since the initial schema and nothing ever read
 * or wrote it. This module makes it real: working memory in Redis, a rolling
 * short-term summary, and decay-ranked long-term retrieval from pgvector.
 */
@Module({
  providers: [
    MemoryRankingService,
    WorkingMemoryService,
    ContextBuilderService,
    PrismaMemoryRepository,
    { provide: MEMORY_REPOSITORY, useExisting: PrismaMemoryRepository },
  ],
  exports: [
    MemoryRankingService,
    WorkingMemoryService,
    ContextBuilderService,
    PrismaMemoryRepository,
    MEMORY_REPOSITORY,
  ],
})
export class MemoryModule {}
