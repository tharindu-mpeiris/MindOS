import { Injectable, Logger } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import {
  JOBS,
  QUEUES,
  type ExtractMemoriesJob,
  type SummarizeSessionJob,
} from './queue.constants';

/**
 * Typed enqueue helpers.
 *
 * Every method is fire-and-forget from the caller's perspective and swallows
 * enqueue failures. Post-turn work must never fail a turn — a memory that
 * doesn't get extracted is a small loss; a conversation that dies because
 * Redis hiccuped is a large one.
 */
@Injectable()
export class QueueService {
  private readonly logger = new Logger(QueueService.name);

  constructor(
    @InjectQueue(QUEUES.MEMORY) private readonly memory: Queue,
    @InjectQueue(QUEUES.CONVERSATION) private readonly conversation: Queue,
    @InjectQueue(QUEUES.GRAPH) private readonly graph: Queue,
  ) {}

  /**
   * Extract durable facts from a completed turn.
   *
   * `jobId` is derived from the turn id, which gives idempotency for free —
   * a redelivered event cannot double-process the same turn.
   */
  async extractMemories(job: ExtractMemoriesJob): Promise<void> {
    await this.enqueue(this.memory, JOBS.EXTRACT_MEMORIES, job, {
      jobId: `mem:${job.turnId}`,
    });
  }

  async summarizeSession(job: SummarizeSessionJob): Promise<void> {
    await this.enqueue(this.conversation, JOBS.SUMMARIZE, job, {
      jobId: `sum:${job.sessionId}:${Date.now()}`,
    });
  }

  async compactSession(sessionId: string, userId: string): Promise<void> {
    await this.enqueue(
      this.conversation,
      JOBS.COMPACT,
      { sessionId, userId },
      { jobId: `compact:${sessionId}` },
    );
  }

  async extractGraphEntities(turnId: string, userId: string): Promise<void> {
    await this.enqueue(
      this.graph,
      JOBS.EXTRACT_ENTITIES,
      { turnId, userId },
      { jobId: `graph:${turnId}` },
    );
  }

  private async enqueue(
    queue: Queue,
    name: string,
    data: unknown,
    opts: { jobId: string },
  ): Promise<void> {
    try {
      await queue.add(name, data, opts);
    } catch (err) {
      this.logger.error(
        `failed to enqueue ${name} (${opts.jobId}): ${String(err)}`,
      );
    }
  }
}
