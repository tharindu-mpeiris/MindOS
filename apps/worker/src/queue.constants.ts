/**
 * Re-exported from the API's queue constants so producer and consumer cannot
 * drift. Kept as a thin file rather than a cross-app import — the worker is a
 * separate deployable and should not reach into another app's source tree.
 *
 * If these ever diverge, jobs are enqueued that nothing consumes, which fails
 * silently. Keep them identical.
 */
export const QUEUES = {
  MEMORY: 'memory',
  CONVERSATION: 'conversation',
  DOCUMENT: 'document',
  GRAPH: 'graph',
  ANALYTICS: 'analytics',
  MAINTENANCE: 'maintenance',
} as const;

export const JOBS = {
  EXTRACT_MEMORIES: 'extract-memories',
  CONSOLIDATE: 'consolidate',
  DECAY: 'decay',
  SUMMARIZE: 'summarize',
  TITLE: 'title',
  COMPACT: 'compact',
  INGEST: 'ingest',
  REINDEX: 'reindex',
  EXTRACT_ENTITIES: 'extract-entities',
  ROLLUP_TURN_METRICS: 'rollup-turn-metrics',
  PRUNE_SESSIONS: 'prune-sessions',
  EXPIRE_RECORDINGS: 'expire-recordings',
} as const;
