import { Logger } from '@nestjs/common';
import { Processor, WorkerHost } from '@nestjs/bullmq';
import type { Job } from 'bullmq';
import { prisma } from '@mindos/database';
import { JOBS } from '../queue.constants';

/**
 * Hourly turn-metric rollups.
 *
 * Keeps dashboards off the hot `agent_turns` table — the fastest-growing table
 * in the schema. Percentiles are computed in Postgres rather than in Node so a
 * month of turns never has to be pulled into memory.
 */
@Processor('analytics', { concurrency: 4 })
export class AnalyticsProcessor extends WorkerHost {
  private readonly logger = new Logger(AnalyticsProcessor.name);

  async process(job: Job): Promise<unknown> {
    if (job.name !== JOBS.ROLLUP_TURN_METRICS) return null;

    const bucket = (job.data as { bucket?: string }).bucket
      ? new Date((job.data as { bucket: string }).bucket)
      : previousHour();

    // Idempotent: the unique (userId, bucket, modality) index means a replayed
    // job overwrites rather than duplicating.
    const rows = await prisma.$executeRawUnsafe(
      `
      INSERT INTO turn_metrics (
        id, "userId", bucket, modality, "turnCount", interruptions, failures,
        "p50FirstAudioMs", "p95FirstAudioMs", "p50TtftMs", "p95TtftMs",
        "totalTokens", "totalCostUsd"
      )
      SELECT
        gen_random_uuid(),
        t."userId",
        date_trunc('hour', t."startedAt"),
        s.modality,
        count(*)::int,
        count(*) FILTER (WHERE t.status = 'INTERRUPTED')::int,
        count(*) FILTER (WHERE t.status IN ('FAILED','TIMED_OUT'))::int,
        percentile_cont(0.5) WITHIN GROUP (ORDER BY t."firstAudioMs")::int,
        percentile_cont(0.95) WITHIN GROUP (ORDER BY t."firstAudioMs")::int,
        percentile_cont(0.5) WITHIN GROUP (ORDER BY t."ttftMs")::int,
        percentile_cont(0.95) WITHIN GROUP (ORDER BY t."ttftMs")::int,
        sum(t."inputTokens" + t."outputTokens")::int,
        sum(t."costUsd")
      FROM agent_turns t
      JOIN agent_sessions s ON s.id = t."sessionId"
      WHERE t."startedAt" >= $1 AND t."startedAt" < $1 + interval '1 hour'
      GROUP BY t."userId", date_trunc('hour', t."startedAt"), s.modality
      ON CONFLICT ("userId", bucket, modality) DO UPDATE SET
        "turnCount"       = EXCLUDED."turnCount",
        interruptions     = EXCLUDED.interruptions,
        failures          = EXCLUDED.failures,
        "p50FirstAudioMs" = EXCLUDED."p50FirstAudioMs",
        "p95FirstAudioMs" = EXCLUDED."p95FirstAudioMs",
        "p50TtftMs"       = EXCLUDED."p50TtftMs",
        "p95TtftMs"       = EXCLUDED."p95TtftMs",
        "totalTokens"     = EXCLUDED."totalTokens",
        "totalCostUsd"    = EXCLUDED."totalCostUsd"
      `,
      bucket,
    );

    this.logger.log(`rolled up ${rows} metric rows for ${bucket.toISOString()}`);
    return { rows };
  }
}

function previousHour(): Date {
  const d = new Date();
  d.setUTCMinutes(0, 0, 0);
  d.setUTCHours(d.getUTCHours() - 1);
  return d;
}
