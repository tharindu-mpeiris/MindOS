import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  GeminiClient,
  RateLimiter,
  type GeminiStreamEvent,
  type GenerateParams,
  type GenerateResult,
} from '@mindos/gemini';
import type { Env } from '../../core/config/env.validation';
import { modelRateLimited, modelRetries } from '../../core/telemetry/metrics';

/**
 * Nest-managed Gemini client.
 *
 * A thin composition root, not a wrapper: it reads config, wires telemetry
 * into the retry hook, and shares one `RateLimiter` across every consumer in
 * the process. That sharing is the point — a per-injection limiter would let
 * the turn runtime and the greeting service each believe they owned the whole
 * free-tier budget and jointly overrun it.
 *
 * Consumers depend on this class, never on `@google/genai`, so the provider
 * can be faked in tests without a network boundary.
 */
@Injectable()
export class GeminiService {
  private readonly logger = new Logger(GeminiService.name);
  private readonly client: GeminiClient;

  readonly chatModel: string;
  readonly utilityModel: string;
  readonly maxOutputTokens: number;
  readonly thinkingBudget: number;

  constructor(config: ConfigService<Env, true>) {
    this.chatModel = config.get('GEMINI_CHAT_MODEL', { infer: true });
    this.utilityModel = config.get('GEMINI_UTILITY_MODEL', { infer: true });
    this.maxOutputTokens = config.get('GEMINI_MAX_OUTPUT_TOKENS', {
      infer: true,
    });
    this.thinkingBudget = config.get('GEMINI_THINKING_BUDGET', { infer: true });

    const rpm = config.get('GEMINI_CHAT_RPM', { infer: true });
    const rpd = config.get('GEMINI_CHAT_RPD', { infer: true });

    this.client = new GeminiClient({
      apiKey: config.get('GEMINI_API_KEY', { infer: true }),
      defaultModel: this.chatModel,
      rateLimiter: new RateLimiter({
        [this.chatModel]: { rpm, rpd },
      }),
      onRetry: ({ attempt, errorClass, delayMs, model }) => {
        modelRetries.inc({ model, reason: errorClass });
        if (errorClass === 'RATE_LIMITED') modelRateLimited.inc({ model });
        this.logger.warn(
          `${model} retry ${attempt} (${errorClass}) in ${Math.round(delayMs)}ms`,
        );
      },
    });
  }

  /**
   * Stream a generation.
   *
   * The default path. Defaults for output ceiling and thinking budget are
   * applied here so no call site can forget them and quietly cost a multiple
   * of the expected tokens.
   */
  streamGenerate(params: GenerateParams): AsyncIterable<GeminiStreamEvent> {
    return this.client.streamGenerate(this.withDefaults(params));
  }

  /** Collect a full generation — for work with nobody waiting on token one. */
  generate(params: GenerateParams): Promise<GenerateResult> {
    return this.client.generate(this.withDefaults(params));
  }

  /** Structured output via the model's JSON mode, not prompt-level pleading. */
  generateJson<T>(params: GenerateParams): Promise<T | null> {
    return this.client.generateJson<T>(this.withDefaults(params));
  }

  /**
   * Embed a search query.
   *
   * Query-side only. Document embedding belongs to the AI service, which owns
   * the pgvector write path; splitting that across two processes is how the
   * two sides end up on different models.
   */
  embedQuery(
    text: string,
    opts: { signal?: AbortSignal; deadlineAt?: number } = {},
  ): Promise<number[]> {
    return this.client.embedOne(text, { ...opts, taskType: 'RETRIEVAL_QUERY' });
  }

  /**
   * Remaining local budget.
   *
   * Callers use this to degrade deliberately — dropping retrieval or skipping
   * extraction — rather than queueing into a stall the user hears as silence.
   */
  budget(model = this.chatModel): { minuteRemaining: number; dayRemaining: number } {
    return this.client.budget(model);
  }

  private withDefaults(params: GenerateParams): GenerateParams {
    return {
      ...params,
      model: params.model ?? this.chatModel,
      maxOutputTokens: params.maxOutputTokens ?? this.maxOutputTokens,
      thinkingBudget: params.thinkingBudget ?? this.thinkingBudget,
    };
  }
}
