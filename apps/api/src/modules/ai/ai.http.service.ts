import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { SearchHit } from '@mindos/shared';
import type { Env } from '../../core/config/env.validation';
import { TraceContextService } from '../../core/telemetry/trace-context.service';
import { ragRetrievalDuration } from '../../core/telemetry/metrics';
import {
  AiPort,
  ChatStreamParams,
  EmbedParams,
  IngestParams,
  SearchParams,
} from './ai.port';

/**
 * HTTP adapter implementing AiPort against the FastAPI service. Uses the shared
 * internal service token; the AI service is never exposed to the browser.
 */
@Injectable()
export class AiHttpService extends AiPort {
  private readonly logger = new Logger(AiHttpService.name);
  private readonly baseUrl: string;
  private readonly token: string;

  constructor(
    config: ConfigService<Env, true>,
    private readonly traceContext: TraceContextService,
  ) {
    super();
    this.baseUrl = config.get('AI_SERVICE_URL', { infer: true });
    this.token = config.get('INTERNAL_SERVICE_TOKEN', { infer: true });
  }

  private headers(): Record<string, string> {
    return {
      'content-type': 'application/json',
      'x-internal-token': this.token,
      // Propagate W3C trace context so a turn is one trace across
      // api → ai → model, not three disconnected fragments.
      ...this.traceContext.traceparent(),
    };
  }

  async ingest(params: IngestParams): Promise<{ chunks: number }> {
    const res = await this.post('/ingest', params);
    return (await res.json()) as { chunks: number };
  }

  async search(params: SearchParams): Promise<SearchHit[]> {
    const started = performance.now();
    try {
      const res = await this.post('/search', params);
      const body = (await res.json()) as { hits: SearchHit[] };
      return body.hits;
    } finally {
      // Observe on both paths — a retrieval that fails slowly is exactly the
      // case worth seeing on the dashboard.
      ragRetrievalDuration.observe(performance.now() - started);
    }
  }

  async embed(params: EmbedParams): Promise<number[][]> {
    if (params.texts.length === 0) return [];
    const res = await this.post('/embed', params);
    const body = (await res.json()) as {
      embeddings: number[][];
      dimensions: number;
    };
    return body.embeddings;
  }

  async *streamChat(
    params: ChatStreamParams,
  ): AsyncIterable<{ token: string }> {
    const res = await this.post('/chat', params);
    if (!res.body) throw new ServiceUnavailableException('AI stream empty');

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    // The AI service emits newline-delimited JSON: {"token": "..."}\n
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      let nl: number;
      while ((nl = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        if (!line) continue;
        try {
          yield JSON.parse(line) as { token: string };
        } catch {
          this.logger.warn(`Skipping malformed AI stream line: ${line}`);
        }
      }
    }
  }

  private async post(path: string, body: unknown): Promise<Response> {
    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}${path}`, {
        method: 'POST',
        headers: this.headers(),
        body: JSON.stringify(body),
      });
    } catch (err) {
      this.logger.error(`AI service unreachable at ${path}: ${String(err)}`);
      throw new ServiceUnavailableException('AI service unreachable');
    }
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      this.logger.error(`AI ${path} → ${res.status}: ${text}`);
      throw new ServiceUnavailableException(`AI service error (${res.status})`);
    }
    return res;
  }
}
