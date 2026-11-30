import { Global, Module } from '@nestjs/common';
import { GeminiService } from './gemini.service';

/**
 * Provides the Gemini client app-wide.
 *
 * Global, and deliberately a singleton: the free-tier request budget is a
 * process-wide resource, and the rate limiter inside `GeminiService` only
 * works if every consumer shares one instance. Re-providing this module in a
 * feature module would hand that feature its own budget and overrun the quota.
 */
@Global()
@Module({
  providers: [GeminiService],
  exports: [GeminiService],
})
export class GeminiModule {}
