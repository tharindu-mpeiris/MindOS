import { Controller, Get, Header } from '@nestjs/common';
import { registry } from './metrics';

/**
 * Prometheus scrape endpoint.
 *
 * Served on the main port under `/api/metrics`. In a cluster this should be
 * excluded from the public ingress path — it is scraped in-cluster, and
 * exposing per-turn cost and latency externally leaks usage patterns.
 */
@Controller('metrics')
export class MetricsController {
  @Get()
  @Header('content-type', 'text/plain; version=0.0.4; charset=utf-8')
  async scrape(): Promise<string> {
    return registry.metrics();
  }
}
