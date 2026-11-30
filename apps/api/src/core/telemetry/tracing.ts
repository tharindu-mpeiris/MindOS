import { NodeSDK, tracing } from '@opentelemetry/sdk-node';
import { getNodeAutoInstrumentations } from '@opentelemetry/auto-instrumentations-node';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { resourceFromAttributes } from '@opentelemetry/resources';
import {
  ATTR_SERVICE_NAME,
  ATTR_SERVICE_VERSION,
} from '@opentelemetry/semantic-conventions';

let sdk: NodeSDK | undefined;

/**
 * Start OpenTelemetry.
 *
 * MUST be called before any instrumented module is imported — auto-
 * instrumentation patches modules at require time, so importing Prisma or
 * Express first means those spans are silently missing. That is why `main.ts`
 * calls this before importing `AppModule`.
 *
 * A voice turn spans apps/voice → apps/api → apps/ai → the model provider.
 * Without W3C traceparent propagation across every hop the trace fragments
 * into unusable pieces, so http instrumentation stays enabled everywhere.
 *
 * No exporter endpoint configured means tracing is off and the app runs
 * normally — observability must never be a hard startup dependency.
 */
export function startTracing(): void {
  const endpoint = process.env.OTEL_EXPORTER_OTLP_ENDPOINT;
  if (!endpoint) return;

  const ratio = Number(process.env.OTEL_TRACE_SAMPLE_RATIO ?? '1');

  sdk = new NodeSDK({
    resource: resourceFromAttributes({
      [ATTR_SERVICE_NAME]: 'mindos-api',
      [ATTR_SERVICE_VERSION]: process.env.APP_VERSION ?? '0.1.0',
      'deployment.environment.name': process.env.NODE_ENV ?? 'development',
    }),
    traceExporter: new OTLPTraceExporter({ url: `${endpoint}/v1/traces` }),
    instrumentations: [
      getNodeAutoInstrumentations({
        // Filesystem spans drown out everything useful.
        '@opentelemetry/instrumentation-fs': { enabled: false },
      }),
      // Prisma queries are captured by the `pg` instrumentation at the driver
      // level. @prisma/instrumentation is deliberately not used — its current
      // major targets Prisma 6+, and this repo is on 5.22.
    ],
    // Sample by ratio at the root, but always follow an upstream decision so a
    // sampled voice turn stays sampled end to end.
    sampler: new tracing.ParentBasedSampler({
      root: new tracing.TraceIdRatioBasedSampler(ratio),
    }),
  });

  sdk.start();
}

export async function stopTracing(): Promise<void> {
  await sdk?.shutdown();
}
