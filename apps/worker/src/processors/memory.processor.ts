import { Inject, Logger } from '@nestjs/common';
import { Processor, WorkerHost } from '@nestjs/bullmq';
import type { Job } from 'bullmq';
import { GeminiBudgetExhaustedError, type GeminiClient } from '@mindos/gemini';
import { prisma } from '@mindos/database';
// Pure logic lives in @mindos/shared so the API and the worker use one
// implementation rather than two that drift.
import { EXTRACTION_PROMPT, decideDedup, parseExtraction } from '@mindos/shared';
import { GEMINI_CLIENT } from '../gemini.provider';
import { JOBS } from '../queue.constants';

/**
 * Structured-output schema for extraction.
 *
 * Using the model's JSON mode rather than asking for JSON in the prompt: at
 * extraction volume, prompt-level formatting requests fail often enough that
 * the parse-failure path becomes a real source of lost memories.
 */
const EXTRACTION_SCHEMA = {
  type: 'OBJECT' as const,
  properties: {
    memories: {
      type: 'ARRAY' as const,
      items: {
        type: 'OBJECT' as const,
        properties: {
          content: { type: 'STRING' as const },
          kind: {
            type: 'STRING' as const,
            enum: ['SEMANTIC', 'EPISODIC', 'PROCEDURAL'],
          },
          importance: { type: 'NUMBER' as const },
          confidence: { type: 'NUMBER' as const },
        },
        required: ['content', 'kind', 'importance', 'confidence'],
      },
    },
  },
  required: ['memories'],
};

/**
 * Long-term memory extraction.
 *
 * Runs entirely off the turn's critical path. A 300ms embedding call to store
 * a fact would be 300ms of dead air in a voice conversation, which is why this
 * is a job rather than part of the turn.
 *
 * On Gemini this is also the single largest consumer of free-tier quota — one
 * extraction plus one embedding per completed turn. Both run on the cheap
 * utility model, and a budget exhaustion here is treated as a deferral rather
 * than a failure: the job retries later instead of dropping what the user said.
 */
@Processor('memory', { concurrency: 8 })
export class MemoryProcessor extends WorkerHost {
  private readonly logger = new Logger(MemoryProcessor.name);

  constructor(@Inject(GEMINI_CLIENT) private readonly gemini: GeminiClient) {
    super();
  }

  async process(job: Job): Promise<unknown> {
    switch (job.name) {
      case JOBS.EXTRACT_MEMORIES:
        return this.extract(job);
      case JOBS.DECAY:
        return this.decay();
      default:
        this.logger.warn(`unknown memory job "${job.name}"`);
        return null;
    }
  }

  private async extract(job: Job): Promise<{ stored: number }> {
    const { userId, turnId, transcript, response } = job.data as {
      userId: string;
      turnId: string;
      transcript: string;
      response: string;
    };

    const result = await this.gemini
      .generate({
        systemInstruction: EXTRACTION_PROMPT,
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: `User said: ${transcript}\n\nAssistant replied: ${response}`,
              },
            ],
          },
        ],
        // Extraction is classification: any sampling temperature above zero
        // makes the same turn yield different memories on a retry.
        temperature: 0,
        responseMimeType: 'application/json',
        responseSchema: EXTRACTION_SCHEMA,
        maxOutputTokens: 1024,
      })
      .catch((err: unknown) => {
        if (err instanceof GeminiBudgetExhaustedError) {
          // Rethrowing hands the job back to BullMQ's retry policy. Swallowing
          // it would silently lose everything the user said during a busy hour.
          this.logger.warn(
            `turn ${turnId}: free-tier budget exhausted, deferring for retry`,
          );
        }
        throw err;
      });

    const candidates = parseExtraction(result.text);
    if (candidates.length === 0) return { stored: 0 };

    let stored = 0;

    for (const candidate of candidates) {
      // Dedup against existing memories. Without this, "I work at Acme" is
      // stored on every mention and then dominates every retrieval.
      const neighbours = await this.nearest(userId, candidate.content);
      const decision = decideDedup(candidate.content, neighbours);

      if (decision.action === 'REINFORCE') {
        await prisma.memory.updateMany({
          where: { id: decision.existingId, userId },
          data: {
            accessCount: { increment: 1 },
            lastUsedAt: new Date(),
            importance: { increment: 0.05 },
          },
        });
        continue;
      }

      const created = await prisma.memory.create({
        data: {
          userId,
          content: candidate.content,
          kind: candidate.kind,
          importance: candidate.importance,
          confidence: candidate.confidence,
          source: `turn:${turnId}`,
          sourceTurnId: turnId,
          lastUsedAt: new Date(),
        },
        select: { id: true },
      });
      stored++;

      if (decision.action === 'SUPERSEDE') {
        // The old fact stops being retrieved but stays auditable.
        await prisma.memory.updateMany({
          where: { id: decision.existingId, userId },
          data: { supersededById: created.id },
        });
      }
    }

    this.logger.log(`turn ${turnId}: stored ${stored} memories`);
    return { stored };
  }

  /**
   * Nearest existing memories to a candidate, for the dedup decision.
   *
   * Embeds the candidate and runs a cosine KNN over the user's memories.
   * Superseded rows are excluded — a corrected fact must not be matched
   * against, or a correction would be repeatedly re-applied.
   *
   * `SEMANTIC_SIMILARITY` rather than a retrieval task type: this compares two
   * statements for sameness, which is a symmetric question, unlike matching a
   * query against a document.
   */
  private async nearest(
    userId: string,
    content: string,
  ): Promise<Array<{ id: string; content: string; similarity: number }>> {
    let vector: number[];
    try {
      vector = await this.gemini.embedOne(content, {
        taskType: 'SEMANTIC_SIMILARITY',
      });
    } catch (err) {
      // Without an embedding we cannot dedup. Returning no neighbours means
      // the candidate is INSERTed — a duplicate row is a far better outcome
      // than dropping something the user told us.
      this.logger.warn(`embedding failed, skipping dedup: ${String(err)}`);
      return [];
    }
    if (vector.length === 0) return [];

    const literal = `[${vector.join(',')}]`;
    return prisma.$queryRawUnsafe<
      Array<{ id: string; content: string; similarity: number }>
    >(
      `
      SELECT m.id,
             m.content,
             1 - (e.embedding <=> $1::vector) AS similarity
      FROM memories m
      JOIN embeddings e
        ON e."ownerType" = 'MEMORY' AND e."ownerId" = m.id
      WHERE m."userId" = $2
        AND m."supersededById" IS NULL
        AND e.embedding IS NOT NULL
      ORDER BY e.embedding <=> $1::vector
      LIMIT 5
      `,
      literal,
      userId,
    );
  }

  /**
   * Nightly decay.
   *
   * Recomputes `decayScore` so retrieval ranking stays meaningful without
   * recomputing recency for every candidate at query time.
   */
  private async decay(): Promise<{ updated: number }> {
    const result = await prisma.$executeRawUnsafe(`
      UPDATE memories
         SET "decayScore" = LEAST(1.0, GREATEST(0.0,
               exp(- EXTRACT(EPOCH FROM (now() - COALESCE("lastUsedAt", "createdAt")))
                     / (30 * 86400.0))
               * (0.5 + 0.5 * importance)))
       WHERE "supersededById" IS NULL
    `);
    this.logger.log(`decayed ${result} memories`);
    return { updated: result };
  }
}
