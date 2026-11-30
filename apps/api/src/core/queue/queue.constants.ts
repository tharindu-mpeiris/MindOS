import type { JobsOptions } from 'bullmq';

/**
 * Queue names and job types.
 *
 * Shared between the API (which enqueues) and apps/worker (which consumes), so
 * a rename cannot silently orphan a producer from its consumer.
 */
export const QUEUES = {
  MEMORY: 'memory',
  CONVERSATION: 'conversation',
  DOCUMENT: 'document',
  GRAPH: 'graph',
  ANALYTICS: 'analytics',
  MAINTENANCE: 'maintenance',
} as const;

export type QueueName = (typeof QUEUES)[keyof typeof QUEUES];

export const JOBS = {
  // memory
  EXTRACT_MEMORIES: 'extract-memories',
  CONSOLIDATE: 'consolidate',
  DECAY: 'decay',
  // conversation
  SUMMARIZE: 'summarize',
  TITLE: 'title',
  COMPACT: 'compact',
  // document
  INGEST: 'ingest',
  REINDEX: 'reindex',
  // graph
  EXTRACT_ENTITIES: 'extract-entities',
  // analytics
  ROLLUP_TURN_METRICS: 'rollup-turn-metrics',
  // maintenance
  PRUNE_SESSIONS: 'prune-sessions',
  EXPIRE_RECORDINGS: 'expire-recordings',
} as const;

/**
 * Defaults.
 *
 * `removeOnFail` keeps failures for a day so a dead-letter sweep can see them;
 * silently discarding them is how memory extraction stops working for a month
 * before anyone notices.
 */
export const DEFAULT_JOB_OPTIONS: JobsOptions = {
  attempts: 3,
  backoff: { type: 'exponential', delay: 2_000 },
  removeOnComplete: { age: 3_600, count: 1_000 },
  removeOnFail: { age: 24 * 3_600 },
};

export interface ExtractMemoriesJob {
  userId: string;
  turnId: string;
  transcript: string;
  response: string;
}

export interface SummarizeSessionJob {
  userId: string;
  sessionId: string;
}

export interface RollupTurnMetricsJob {
  /** ISO hour bucket, UTC. */
  bucket: string;
}
