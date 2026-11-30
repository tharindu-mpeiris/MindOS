import { Inject, Injectable, Logger } from '@nestjs/common';
import type {
  CreateMcpServerInput,
  UpdateMcpServerInput,
} from '@mindos/shared';
import { RedisService } from '../../../core/redis/redis.service';
import {
  McpServerNameTakenError,
  McpServerNotFoundError,
} from '../domain/mcp.errors';
import {
  MCP_CONNECTION_PROBE,
  type McpConnectionProbePort,
  type ProbeOutcome,
} from './mcp-connection-probe.port';
import {
  McpServerRecord,
  McpServerRepository,
} from './mcp-server.repository.port';

/**
 * The server list is read on every workspace mount but changes rarely, so it is
 * cached in Redis and invalidated on write. TTL is a safety net for the case
 * where a row is changed out-of-band (e.g. via Prisma Studio).
 */
const CACHE_TTL_SECONDS = 300;
const cacheKey = (userId: string) => `mcp:servers:${userId}`;

/** Prisma's unique-constraint violation. */
const UNIQUE_VIOLATION = 'P2002';

@Injectable()
export class McpServerService {
  private readonly logger = new Logger(McpServerService.name);

  constructor(
    private readonly repo: McpServerRepository,
    @Inject(MCP_CONNECTION_PROBE)
    private readonly probe: McpConnectionProbePort,
    private readonly redis: RedisService,
  ) {}

  async list(userId: string): Promise<McpServerRecord[]> {
    const cached = await this.readCache(userId);
    if (cached) return cached;

    const rows = await this.repo.list(userId);
    await this.writeCache(userId, rows);
    return rows;
  }

  async create(
    userId: string,
    input: CreateMcpServerInput,
  ): Promise<McpServerRecord> {
    const existing = await this.repo.list(userId);
    // The very first server a user adds becomes the default automatically —
    // otherwise the agent would have no server to route to.
    const isDefault = input.isDefault || existing.length === 0;

    let created: McpServerRecord;
    try {
      created = await this.repo.create({
        userId,
        name: input.name.trim(),
        description: input.description?.trim() || null,
        transport: input.transport,
        command: input.command?.trim() || null,
        args: input.args,
        url: input.url?.trim() || null,
        headers: input.headers,
        env: input.env,
        enabled: input.enabled,
        isDefault,
      });
    } catch (err) {
      throw this.mapWriteError(err, input.name);
    }

    if (isDefault) await this.repo.setDefault(userId, created.id);
    await this.invalidate(userId);

    return (await this.repo.findById(created.id)) ?? created;
  }

  async update(
    userId: string,
    id: string,
    input: UpdateMcpServerInput,
  ): Promise<McpServerRecord> {
    const server = await this.assertOwned(userId, id);

    try {
      await this.repo.update(id, {
        ...(input.name !== undefined && { name: input.name.trim() }),
        ...(input.description !== undefined && {
          description: input.description?.trim() || null,
        }),
        ...(input.transport !== undefined && { transport: input.transport }),
        ...(input.command !== undefined && {
          command: input.command?.trim() || null,
        }),
        ...(input.args !== undefined && { args: input.args }),
        ...(input.url !== undefined && { url: input.url?.trim() || null }),
        ...(input.headers !== undefined && { headers: input.headers }),
        ...(input.env !== undefined && { env: input.env }),
        ...(input.enabled !== undefined && {
          enabled: input.enabled,
          // Reset the badge: a re-enabled server is unverified until probed.
          status: input.enabled ? 'UNKNOWN' : 'DISABLED',
          lastError: null,
        }),
      });
    } catch (err) {
      throw this.mapWriteError(err, input.name ?? server.name);
    }

    // Promoting to default is a separate atomic step (demotes the old default).
    if (input.isDefault === true) await this.repo.setDefault(userId, id);
    // Disabling the current default hands the flag to another enabled server.
    if (input.enabled === false && server.isDefault) {
      await this.repo.update(id, { isDefault: false });
      await this.repo.promoteNextDefault(userId);
    }

    await this.invalidate(userId);
    const updated = await this.repo.findById(id);
    if (!updated) throw new McpServerNotFoundError(id);
    return updated;
  }

  async remove(userId: string, id: string): Promise<void> {
    const server = await this.assertOwned(userId, id);
    await this.repo.delete(id);
    if (server.isDefault) await this.repo.promoteNextDefault(userId);
    await this.invalidate(userId);
  }

  async setDefault(userId: string, id: string): Promise<McpServerRecord> {
    await this.assertOwned(userId, id);
    const updated = await this.repo.setDefault(userId, id);
    await this.invalidate(userId);
    return updated;
  }

  /** Run a live connection check and persist the outcome on the row. */
  async test(userId: string, id: string): Promise<ProbeOutcome> {
    const server = await this.assertOwned(userId, id);
    const outcome = await this.probe.probe(server);

    await this.repo.update(id, {
      status: outcome.status,
      toolCount: outcome.toolCount,
      lastError: outcome.lastError,
      lastCheckedAt: new Date(),
    });
    await this.invalidate(userId);

    return outcome;
  }

  /**
   * Probe every enabled server in parallel. Used on demand from the UI's
   * "refresh all" action; failures are captured per-row, never thrown.
   */
  async testAll(userId: string): Promise<McpServerRecord[]> {
    const servers = await this.repo.list(userId);
    await Promise.all(
      servers
        .filter((s) => s.enabled)
        .map(async (s) => {
          const outcome = await this.probe.probe(s);
          await this.repo.update(s.id, {
            status: outcome.status,
            toolCount: outcome.toolCount,
            lastError: outcome.lastError,
            lastCheckedAt: new Date(),
          });
        }),
    );
    await this.invalidate(userId);
    return this.repo.list(userId);
  }

  private async assertOwned(
    userId: string,
    id: string,
  ): Promise<McpServerRecord> {
    const server = await this.repo.findById(id);
    // Single-user mode still scopes by userId so this stays correct once auth
    // is re-enabled. A row owned by someone else is reported as not-found
    // rather than forbidden, so ids can't be probed for existence.
    if (!server || server.userId !== userId) {
      throw new McpServerNotFoundError(id);
    }
    return server;
  }

  private mapWriteError(err: unknown, name: string): unknown {
    const code = (err as { code?: string })?.code;
    if (code === UNIQUE_VIOLATION) return new McpServerNameTakenError(name);
    return err;
  }

  // ── cache ──────────────────────────────────────────────────────────────────

  private async readCache(userId: string): Promise<McpServerRecord[] | null> {
    try {
      const raw = await this.redis.client.get(cacheKey(userId));
      if (!raw) return null;
      return (JSON.parse(raw) as SerializedRecord[]).map(deserialize);
    } catch (err) {
      // A cache miss must never break the request — fall through to Postgres.
      this.logger.warn(`MCP cache read failed: ${String(err)}`);
      return null;
    }
  }

  private async writeCache(
    userId: string,
    rows: McpServerRecord[],
  ): Promise<void> {
    try {
      await this.redis.client.set(
        cacheKey(userId),
        JSON.stringify(rows),
        'EX',
        CACHE_TTL_SECONDS,
      );
    } catch (err) {
      this.logger.warn(`MCP cache write failed: ${String(err)}`);
    }
  }

  private async invalidate(userId: string): Promise<void> {
    try {
      await this.redis.client.del(cacheKey(userId));
    } catch (err) {
      this.logger.warn(`MCP cache invalidation failed: ${String(err)}`);
    }
  }
}

/** JSON round-trips Dates to strings — restore them on read. */
type SerializedRecord = Omit<
  McpServerRecord,
  'lastCheckedAt' | 'createdAt' | 'updatedAt'
> & {
  lastCheckedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

function deserialize(row: SerializedRecord): McpServerRecord {
  return {
    ...row,
    lastCheckedAt: row.lastCheckedAt ? new Date(row.lastCheckedAt) : null,
    createdAt: new Date(row.createdAt),
    updatedAt: new Date(row.updatedAt),
  };
}
