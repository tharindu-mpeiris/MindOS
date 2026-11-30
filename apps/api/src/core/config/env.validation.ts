import { z } from 'zod';

/**
 * Validated environment. The app refuses to boot with a misconfigured env,
 * which is far safer than discovering a missing secret at request time.
 */
export const envSchema = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  API_PORT: z.coerce.number().int().default(4000),

  DATABASE_URL: z.string().url(),
  REDIS_URL: z.string().url().default('redis://localhost:6379'),

  // Single-user mode (auth disabled): the local user every request runs as.
  LOCAL_USER_EMAIL: z.string().email().default('demo@mindos.dev'),
  LOCAL_USER_NAME: z.string().min(1).default('Demo User'),

  // Comma-separated list of allowed browser origins for CORS.
  WEB_ORIGIN: z.string().default('http://localhost:3000'),

  AI_SERVICE_URL: z.string().url().default('http://localhost:8000'),
  INTERNAL_SERVICE_TOKEN: z.string().min(8),

  // ── Models ────────────────────────────────────────────────────────────────
  // Gemini is the only provider. There is no fallback path to another vendor:
  // a partial migration is how two prompt dialects and two tool formats end up
  // coexisting, which is worse than being down.
  GEMINI_API_KEY: z.string().min(1),
  GEMINI_CHAT_MODEL: z.string().min(1).default('gemini-3.5-flash'),
  /** Extraction and summarisation. Off the critical path, so cheapest wins. */
  GEMINI_UTILITY_MODEL: z.string().min(1).default('gemini-3.5-flash-lite'),
  /**
   * Reply ceiling. The prompt asks for 1-4 spoken sentences; this is what
   * bounds the cost when the model ignores that.
   */
  GEMINI_MAX_OUTPUT_TOKENS: z.coerce.number().int().positive().default(1024),
  /**
   * Reasoning budget. Zero disables thinking, which is the correct
   * default for conversational turns: thinking tokens bill as output and can
   * multiply a short reply several times over against a free-tier quota.
   */
  GEMINI_THINKING_BUDGET: z.coerce.number().int().min(0).default(0),
  /**
   * Local free-tier budget. Held under the published ceiling so the local
   * limiter, not a server-side 429 mid-utterance, is what shapes traffic.
   */
  GEMINI_CHAT_RPM: z.coerce.number().int().positive().default(8),
  GEMINI_CHAT_RPD: z.coerce.number().int().positive().default(200),

  // ── Agent runtime budgets ─────────────────────────────────────────────────
  // A turn has a wall-clock budget so retries and tool loops cannot run away.
  TURN_TIMEOUT_MS: z.coerce.number().int().positive().default(30_000),
  TOOL_TIMEOUT_MS: z.coerce.number().int().positive().default(10_000),
  MAX_TOOL_ITERATIONS: z.coerce.number().int().positive().max(20).default(8),

  // ── LiveKit ───────────────────────────────────────────────────────────────
  // Optional: unset keeps the legacy browser Web Speech voice path. The voice
  // module refuses to start a session rather than failing mid-call.
  LIVEKIT_URL: z.string().url().optional(),
  LIVEKIT_API_KEY: z.string().min(1).optional(),
  LIVEKIT_API_SECRET: z.string().min(1).optional(),

  // ── Observability ─────────────────────────────────────────────────────────
  OTEL_EXPORTER_OTLP_ENDPOINT: z.string().url().optional(),
  OTEL_TRACE_SAMPLE_RATIO: z.coerce.number().min(0).max(1).default(1),
  METRICS_PORT: z.coerce.number().int().default(9464),
})
  // LiveKit is all-or-nothing. A partial config would boot fine and then fail
  // when a user tries to start a call, which is the worst time to find out.
  .refine(
    (env) => {
      const parts = [
        env.LIVEKIT_URL,
        env.LIVEKIT_API_KEY,
        env.LIVEKIT_API_SECRET,
      ].filter(Boolean).length;
      return parts === 0 || parts === 3;
    },
    {
      message:
        'LIVEKIT_URL, LIVEKIT_API_KEY and LIVEKIT_API_SECRET must all be set, or all be empty',
      path: ['LIVEKIT_URL'],
    },
  );

export type Env = z.infer<typeof envSchema>;

export function validateEnv(config: Record<string, unknown>): Env {
  const parsed = envSchema.safeParse(config);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `  - ${i.path.join('.') || '(root)'}: ${i.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  return parsed.data;
}
