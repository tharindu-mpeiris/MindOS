import { Logger } from '@nestjs/common';
import { Processor, WorkerHost } from '@nestjs/bullmq';
import type { Job } from 'bullmq';
import { prisma } from '@mindos/database';
import { JOBS } from '../queue.constants';

/**
 * Retention jobs (docs/architecture/06-data-model.md#retention).
 *
 * `agent_turns` is the fastest-growing table. `fullResponse` is only needed for
 * interrupt analysis, so trimming it at 90 days keeps every metric while
 * shedding most of the storage.
 */
@Processor('maintenance', { concurrency: 1 })
export class MaintenanceProcessor extends WorkerHost {
  private readonly logger = new Logger(MaintenanceProcessor.name);

  async process(job: Job): Promise<unknown> {
    switch (job.name) {
      case JOBS.PRUNE_SESSIONS:
        return this.prune();
      case JOBS.EXPIRE_RECORDINGS:
        return this.expireRecordings();
      default:
        return null;
    }
  }

  private async prune(): Promise<{ trimmed: number; audits: number }> {
    // Keep the row (metrics live on it), drop the bulky field.
    const trimmed = await prisma.$executeRawUnsafe(`
      UPDATE agent_turns
         SET "fullResponse" = NULL
       WHERE "startedAt" < now() - interval '90 days'
         AND "fullResponse" IS NOT NULL
    `);

    const audits = await prisma.auditLog.deleteMany({
      where: { createdAt: { lt: daysAgo(365) } },
    });

    this.logger.log(
      `pruned: trimmed ${trimmed} turns, deleted ${audits.count} audit rows`,
    );
    return { trimmed, audits: audits.count };
  }

  /**
   * Expire call recordings.
   *
   * Recordings are the highest-sensitivity data in the system. This clears the
   * database pointer; the S3 object is removed by a lifecycle rule, so a failed
   * job here cannot leave an object alive indefinitely.
   */
  private async expireRecordings(): Promise<{ expired: number }> {
    const result = await prisma.voiceSession.updateMany({
      where: {
        recordingKey: { not: null },
        recordingExpiresAt: { lt: new Date() },
      },
      data: { recordingKey: null, recordingEnabled: false },
    });

    if (result.count > 0) {
      this.logger.log(`expired ${result.count} recordings`);
    }
    return { expired: result.count };
  }
}

function daysAgo(days: number): Date {
  return new Date(Date.now() - days * 86_400_000);
}
