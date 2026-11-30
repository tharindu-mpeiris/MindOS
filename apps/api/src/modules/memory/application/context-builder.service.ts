import { Inject, Injectable, Logger } from '@nestjs/common';
import type { SearchHit } from '@mindos/shared';
import {
  contextBuildDuration,
  memoryRetrievedCount,
} from '../../../core/telemetry/metrics';
import { AiPort } from '../../ai/ai.port';
import {
  MemoryRankingService,
  type RankedMemory,
} from '../domain/memory-ranking.service';
import {
  MEMORY_REPOSITORY,
  type MemoryRepositoryPort,
} from './ports/memory.repository.port';
import {
  fitToBudget,
  tierAllowance,
  type Modality,
} from '../domain/token-budget';
import { WorkingMemoryService, type TurnRecord } from './working-memory.service';

export interface BuildContextInput {
  userId: string;
  sessionId: string;
  query: string;
  modality: Modality;
  useRag?: boolean;
}

export interface ContextBlock {
  source: string;
  content: string;
}

export interface TurnContext {
  blocks: ContextBlock[];
  history: TurnRecord[];
  retrievedMemoryIds: string[];
  retrievedChunkIds: string[];
  buildMs: number;
}

/** Long-term memory candidates pulled before ranking narrows them. */
const MEMORY_CANDIDATE_LIMIT = 20;

/**
 * Below this blended score a memory is noise.
 *
 * Injecting weakly-related facts costs tokens and actively degrades answers —
 * the model treats anything in context as relevant — so a floor is not merely
 * a cost control.
 */
const MEMORY_SCORE_FLOOR = 0.35;

/**
 * Assembles everything the model sees for a turn.
 *
 * The highest-leverage component in the system, and the one with the hardest
 * latency constraint: p95 under 120ms (docs/architecture/05-voice.md).
 *
 * All sources are independent, so they are fetched in parallel. Done
 * sequentially this costs roughly 400ms; in parallel it costs the slowest.
 *
 * Every source is also independently failure-tolerant — retrieval being down
 * should lower answer quality, not kill the conversation.
 *
 * This is the RAG boundary for the whole product: full conversation history is
 * never sent to the model. Recent turns go verbatim, older ones are
 * represented by the rolling summary, and everything else has to earn its
 * place through retrieval.
 */
@Injectable()
export class ContextBuilderService {
  private readonly logger = new Logger(ContextBuilderService.name);

  constructor(
    private readonly ai: AiPort,
    private readonly working: WorkingMemoryService,
    @Inject(MEMORY_REPOSITORY)
    private readonly memories: MemoryRepositoryPort,
    private readonly ranking: MemoryRankingService,
  ) {}

  async build(input: BuildContextInput): Promise<TurnContext> {
    const started = Date.now();

    const [history, documents, memories, summary] = await Promise.all([
      this.loadHistory(input.sessionId),
      input.useRag === false
        ? Promise.resolve<SearchHit[]>([])
        : this.retrieveDocuments(input.userId, input.query),
      this.retrieveMemories(input.userId, input.query),
      this.working.summary(input.sessionId).catch(() => null),
    ]);

    const blocks: ContextBlock[] = [];
    const retrievedChunkIds: string[] = [];
    const retrievedMemoryIds: string[] = [];

    if (summary) {
      blocks.push({ source: 'session_summary', content: summary });
    }

    if (memories.length > 0) {
      const fitted = fitToBudget(
        memories.map((memory) => ({
          id: memory.id,
          content: memory.content,
          score: memory.score,
        })),
        tierAllowance(input.modality, 'memories'),
      );

      for (const item of fitted.kept) {
        if (item.id) retrievedMemoryIds.push(item.id);
      }

      if (fitted.kept.length > 0) {
        blocks.push({
          source: 'long_term_memory',
          content: fitted.kept.map((item) => `- ${item.content}`).join('\n'),
        });
      }
    }

    if (documents.length > 0) {
      const fitted = fitToBudget(
        documents.map((hit) => ({
          id: `${hit.ownerType}:${hit.ownerId}`,
          content: hit.content,
          score: hit.score ?? 0,
        })),
        tierAllowance(input.modality, 'documents'),
      );

      for (const item of fitted.kept) {
        if (item.id) retrievedChunkIds.push(item.id);
      }

      if (fitted.kept.length > 0) {
        blocks.push({
          source: 'knowledge_base',
          content: fitted.kept
            .map((item, i) => `[${i + 1}] ${item.content}`)
            .join('\n\n'),
        });
      }

      if (fitted.dropped > 0) {
        this.logger.debug(
          `dropped ${fitted.dropped} chunks to fit the ${input.modality} budget`,
        );
      }
    }

    // Retrieval is a reinforcement signal: a memory that keeps proving useful
    // should resist decay. Fire-and-forget, so it stays off the critical path.
    if (retrievedMemoryIds.length > 0) {
      this.memories.markUsed(retrievedMemoryIds, input.userId);
    }

    const buildMs = Date.now() - started;
    contextBuildDuration.observe(buildMs);
    memoryRetrievedCount.observe(retrievedMemoryIds.length);

    return {
      blocks,
      history,
      retrievedMemoryIds,
      retrievedChunkIds,
      buildMs,
    };
  }

  private async loadHistory(sessionId: string): Promise<TurnRecord[]> {
    try {
      return await this.working.recent(sessionId);
    } catch (err) {
      // Redis down: degrade to stateless turns rather than failing.
      this.logger.warn(`working memory unavailable: ${String(err)}`);
      return [];
    }
  }

  private async retrieveDocuments(
    userId: string,
    query: string,
  ): Promise<SearchHit[]> {
    try {
      return await this.ai.search({ userId, query, topK: 6 });
    } catch (err) {
      // Proceed without retrieved context; the turn is still answerable.
      this.logger.warn(`RAG retrieval failed, continuing without: ${String(err)}`);
      return [];
    }
  }

  /**
   * Long-term memory: embed the query, KNN over the user's memories, then rank.
   *
   * The ranking pass is what makes this feel like an assistant that knows the
   * user rather than one grepping them — pure cosine similarity surfaces stale,
   * unimportant facts that happen to be lexically close, so recency and stored
   * importance are blended in (see MemoryRankingService).
   *
   * The query vector comes from AiPort rather than a local embedder because it
   * must be produced by the same model that wrote the stored vectors.
   */
  private async retrieveMemories(
    userId: string,
    query: string,
  ): Promise<RankedMemory[]> {
    try {
      const [vector] = await this.ai.embed({
        texts: [query],
        taskType: 'RETRIEVAL_QUERY',
      });
      if (!vector || vector.length === 0) return [];

      const candidates = await this.memories.searchByVector(
        userId,
        vector,
        MEMORY_CANDIDATE_LIMIT,
      );

      return this.ranking
        .rank(candidates)
        .filter((memory) => memory.score >= MEMORY_SCORE_FLOOR);
    } catch (err) {
      // An assistant that has forgotten the user is worse than one that has
      // not, but far better than one that will not answer at all.
      this.logger.warn(`memory retrieval failed, continuing: ${String(err)}`);
      return [];
    }
  }
}
