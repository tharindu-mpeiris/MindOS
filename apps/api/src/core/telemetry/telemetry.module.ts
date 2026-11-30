import { Global, Module } from '@nestjs/common';
import { MetricsController } from './metrics.controller';
import { TraceContextService } from './trace-context.service';

/**
 * Telemetry wiring. Tracing itself is started in `main.ts` before AppModule is
 * imported (see tracing.ts) — this module only exposes the scrape endpoint and
 * the trace-context helper for enriching logs.
 */
@Global()
@Module({
  controllers: [MetricsController],
  providers: [TraceContextService],
  exports: [TraceContextService],
})
export class TelemetryModule {}
