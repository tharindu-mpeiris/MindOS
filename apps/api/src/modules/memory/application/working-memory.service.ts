import { Injectable, Logger } from '@nestjs/common';
import { RedisService } from '../../../core/redis/redis.service';

export interface TurnRecord {
  role: 'user' | 'assistant';
  content: string;
  at: number;
}

/** Session state expires an hour past last activity, refreshed every turn. */
const SESSION_TTL_SECONDS = 3_600;

/** Verbatim turns kept before compaction. */
const VERBATIM_TURNS = 8;

/** Rough character budget before we ask a worker to compact. */
const COMPACTION_THRESHOLD_CHARS = 6_000;

/**
 * Working and short-term memory, held in Redis.
 *
 * Keeping the most recent turns verbatim is deliberate. Summarising them
 * destroys pronoun resolution and follow-ups — "do that again", "the second
 * one" — which is exactly what conversation depends on. Only older turns are
 * compacted into the rolling summary.
 *
 * State lives in Redis rather than process memory so a worker crash mid-session
 * is recoverable: a replacement picks up the same key and resumes with context.
 */
@Injectable()
export class WorkingMemoryService {
  private readonly logger = new Logger(WorkingMemoryService.name);

  constructor(private readonly redis: RedisService) {}

  private turnsKey(sessionId: string): string {
    return `session:${sessionId}:turns`;
  }

  private summaryKey(sessionId: string): string {
    return `session:${sessionId}:summary`;
  }

  async append(sessionId: string, record: TurnRecord): Promise<void> {
    const client = this.redis.client;
    const key = this.turnsKey(sessionId);

    await client
      .multi()
      .rpush(key, JSON.stringify(record))
      // Trim eagerly so the list cannot grow without bound if compaction lags.
      .ltrim(key, -VERBATIM_TURNS * 2, -1)
      .expire(key, SESSION_TTL_SECONDS)
      .exec();

    await client.expire(this.summaryKey(sessionId), SESSION_TTL_SECONDS);
  }

  async recent(sessionId: string, limit = VERBATIM_TURNS): Promise<TurnRecord[]> {
    const raw = await this.redis.client.lrange(
      this.turnsKey(sessionId),
      -limit,
      -1,
    );
    return raw
      .map((entry) => {
        try {
          return JSON.parse(entry) as TurnRecord;
        } catch {
          return null;
        }
      })
      .filter((r): r is TurnRecord => r !== null);
  }

  async summary(sessionId: string): Promise<string | null> {
    return this.redis.client.get(this.summaryKey(sessionId));
  }

  async setSummary(sessionId: string, summary: string): Promise<void> {
    await this.redis.client.set(
      this.summaryKey(sessionId),
      summary,
      'EX',
      SESSION_TTL_SECONDS,
    );
  }

  /** Whether the buffer has grown enough to warrant a compaction job. */
  async needsCompaction(sessionId: string): Promise<boolean> {
    const turns = await this.recent(sessionId, VERBATIM_TURNS * 2);
    const chars = turns.reduce((sum, t) => sum + t.content.length, 0);
    return chars > COMPACTION_THRESHOLD_CHARS;
  }

  async clear(sessionId: string): Promise<void> {
    await this.redis.client.del(
      this.turnsKey(sessionId),
      this.summaryKey(sessionId),
    );
  }
}
