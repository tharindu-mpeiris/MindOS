import { Injectable } from '@nestjs/common';
import { context, trace } from '@opentelemetry/api';

/**
 * Reads the ambient trace context.
 *
 * Two uses:
 *  - Every log line carries `traceId`, so a log search leads to a trace.
 *  - Every error response carries `traceId`, so a user-reported failure maps
 *    directly to a Jaeger trace instead of a guessing game.
 */
@Injectable()
export class TraceContextService {
  /** Current trace id, or undefined when tracing is disabled. */
  traceId(): string | undefined {
    const span = trace.getSpan(context.active());
    const id = span?.spanContext().traceId;
    // All-zero is the "invalid context" sentinel — treat it as absent.
    return id && id !== '00000000000000000000000000000000' ? id : undefined;
  }

  spanId(): string | undefined {
    const span = trace.getSpan(context.active());
    const id = span?.spanContext().spanId;
    return id && id !== '0000000000000000' ? id : undefined;
  }

  /**
   * W3C `traceparent` header for outbound internal calls, so the trace spans
   * service boundaries. Auto-instrumentation injects this for `http`, but the
   * global `fetch` used by our internal clients is not always patched — this
   * makes propagation explicit rather than hoping.
   */
  traceparent(): Record<string, string> {
    const span = trace.getSpan(context.active());
    if (!span) return {};
    const { traceId, spanId, traceFlags } = span.spanContext();
    if (traceId === '00000000000000000000000000000000') return {};
    const flags = traceFlags.toString(16).padStart(2, '0');
    return { traceparent: `00-${traceId}-${spanId}-${flags}` };
  }
}
