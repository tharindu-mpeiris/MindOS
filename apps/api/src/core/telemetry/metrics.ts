import { Counter, Gauge, Histogram, Registry, collectDefaultMetrics } from 'prom-client';

/**
 * Domain metrics.
 *
 * The three that predict user-visible problems earliest, and are worth
 * alerting on before anything else:
 *
 *  1. `mindos_voice_first_audio_ms` p95 — the number users actually feel.
 *  2. `mindos_voice_interruptions_total` rate — a rise means responses got too
 *     long or endpointing regressed. Neither shows up as an error.
 *  3. `mindos_context_prefetch_hits_total` — a falling hit rate means the
 *     speculative prefetch heuristic drifted and latency is quietly rising.
 *
 * See docs/architecture/11-standards.md#monitoring-metrics.
 */
export const registry = new Registry();

collectDefaultMetrics({ register: registry, prefix: 'mindos_' });

// Latency buckets are chosen around the budgets in doc 05, not log-spaced —
// the interesting question is "did we breach 1.2s", so there are bucket edges
// either side of it.
const LATENCY_BUCKETS = [50, 100, 250, 500, 800, 1200, 2000, 3500, 6000, 12000];

export const turnDuration = new Histogram({
  name: 'mindos_turn_duration_ms',
  help: 'End-to-end turn duration',
  labelNames: ['modality', 'status'] as const,
  buckets: LATENCY_BUCKETS,
  registers: [registry],
});

export const turnTtft = new Histogram({
  name: 'mindos_turn_ttft_ms',
  help: 'Time to first token from the model',
  labelNames: ['modality'] as const,
  buckets: LATENCY_BUCKETS,
  registers: [registry],
});

export const voiceFirstAudio = new Histogram({
  name: 'mindos_voice_first_audio_ms',
  help: 'Time from end of user speech to first agent audio',
  buckets: LATENCY_BUCKETS,
  registers: [registry],
});

export const voiceActiveSessions = new Gauge({
  name: 'mindos_voice_active_sessions',
  help: 'Currently active voice sessions',
  registers: [registry],
});

export const voiceInterruptions = new Counter({
  name: 'mindos_voice_interruptions_total',
  help: 'Turns interrupted by user barge-in',
  registers: [registry],
});

export const toolExecutions = new Counter({
  name: 'mindos_tool_executions_total',
  help: 'Tool executions',
  labelNames: ['tool', 'ok'] as const,
  registers: [registry],
});

export const toolDuration = new Histogram({
  name: 'mindos_tool_duration_ms',
  help: 'Tool execution duration',
  labelNames: ['tool'] as const,
  buckets: [10, 50, 100, 250, 500, 1000, 2500, 5000, 10000],
  registers: [registry],
});

export const toolCircuitState = new Gauge({
  name: 'mindos_tool_circuit_state',
  help: 'Circuit breaker state per tool (0=closed, 1=half-open, 2=open)',
  labelNames: ['tool'] as const,
  registers: [registry],
});

export const ragRetrievalDuration = new Histogram({
  name: 'mindos_rag_retrieval_duration_ms',
  help: 'RAG retrieval duration',
  buckets: [10, 25, 50, 100, 150, 250, 500, 1000],
  registers: [registry],
});

export const contextPrefetchHits = new Counter({
  name: 'mindos_context_prefetch_hits_total',
  help: 'Speculative context prefetch outcomes',
  labelNames: ['hit'] as const,
  registers: [registry],
});

export const contextBuildDuration = new Histogram({
  name: 'mindos_context_build_duration_ms',
  help: 'Turn context assembly duration',
  buckets: [5, 20, 50, 100, 120, 250, 500, 1000],
  registers: [registry],
});

export const memoryRetrievedCount = new Histogram({
  name: 'mindos_memory_retrieved_count',
  help: 'Long-term memories injected into a turn',
  buckets: [0, 1, 2, 4, 8, 16],
  registers: [registry],
});

export const modelTokens = new Counter({
  name: 'mindos_model_tokens_total',
  help: 'Model tokens consumed',
  labelNames: ['model', 'type'] as const,
  registers: [registry],
});

export const modelCostUsd = new Counter({
  name: 'mindos_model_cost_usd_total',
  help: 'Estimated model spend',
  labelNames: ['model'] as const,
  registers: [registry],
});

export const modelRetries = new Counter({
  name: 'mindos_model_retries_total',
  help: 'Model call retries, by error class',
  labelNames: ['model', 'reason'] as const,
  registers: [registry],
});

/**
 * Free-tier throttling.
 *
 * Worth alerting on separately from `modelRetries`: a sustained rate here is
 * not a fault, it is the quota ceiling being reached, and the fix is a budget
 * change rather than a code change. It also leads user-visible latency, so it
 * is the earliest warning that turns are about to feel slow.
 */
export const modelRateLimited = new Counter({
  name: 'mindos_model_rate_limited_total',
  help: 'Model calls throttled by the provider or the local budget',
  labelNames: ['model'] as const,
  registers: [registry],
});

/** Remaining local free-tier allowance, for capacity dashboards. */
export const modelBudgetRemaining = new Gauge({
  name: 'mindos_model_budget_remaining',
  help: 'Remaining local request budget (window = minute | day)',
  labelNames: ['model', 'window'] as const,
  registers: [registry],
});

export const wsConnections = new Gauge({
  name: 'mindos_ws_connections_active',
  help: 'Active WebSocket connections',
  labelNames: ['namespace'] as const,
  registers: [registry],
});
