import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  DEFAULT_EMBEDDING_MODEL,
  DEFAULT_UTILITY_MODEL,
  GeminiClient,
  RateLimiter,
} from '@mindos/gemini';

export const GEMINI_CLIENT = Symbol('GeminiClient');

/**
 * One Gemini client for the worker process.
 *
 * A singleton specifically because the free-tier request budget is
 * process-wide: the rate limiter inside the client only shapes traffic if
 * every processor shares it. Per-processor clients would each believe they
 * owned the whole quota and jointly overrun it — which, for background jobs
 * running at concurrency 8, happens almost immediately.
 *
 * Provided by factory rather than as an injectable class so processors depend
 * on the client interface and can be constructed with a stub in tests.
 */
export const geminiClientProvider = {
  provide: GEMINI_CLIENT,
  inject: [ConfigService],
  useFactory: (config: ConfigService): GeminiClient => {
    const logger = new Logger('GeminiClient');
    const utilityModel =
      config.get<string>('GEMINI_UTILITY_MODEL') ?? DEFAULT_UTILITY_MODEL;
    const embeddingModel =
      config.get<string>('GEMINI_EMBEDDING_MODEL') ?? DEFAULT_EMBEDDING_MODEL;

    return new GeminiClient({
      apiKey: config.get<string>('GEMINI_API_KEY') ?? '',
      // Background work uses the cheap model by default. Extraction and
      // summarisation are classification tasks with nobody waiting on them,
      // and they are the highest-volume model calls in the system.
      defaultModel: utilityModel,
      embeddingModel,
      // Extraction is classification — reasoning tokens buy nothing here and
      // this is the highest-volume model call in the system.
      defaultThinkingBudget: 0,
      rateLimiter: new RateLimiter({
        [utilityModel]: {
          rpm: config.get<number>('GEMINI_UTILITY_RPM') ?? 12,
          rpd: config.get<number>('GEMINI_UTILITY_RPD') ?? 800,
        },
      }),
      onRetry: ({ attempt, errorClass, delayMs, model }) =>
        logger.warn(
          `${model} retry ${attempt} (${errorClass}) in ${Math.round(delayMs)}ms`,
        ),
    });
  },
};
