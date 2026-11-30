import { Injectable } from '@nestjs/common';
import type { McpConnectionStatus, McpTransport } from '@mindos/shared';
import { PrismaService } from '../../../core/prisma/prisma.service';
import {
  CreateMcpServerParams,
  McpServerRecord,
  McpServerRepository,
  UpdateMcpServerParams,
} from '../application/mcp-server.repository.port';

/** Shape of the Prisma row, before JSON columns are narrowed to string maps. */
type Row = {
  id: string;
  userId: string;
  name: string;
  description: string | null;
  transport: string;
  command: string | null;
  args: string[];
  url: string | null;
  headers: unknown;
  env: unknown;
  enabled: boolean;
  isDefault: boolean;
  status: string;
  lastError: string | null;
  lastCheckedAt: Date | null;
  toolCount: number;
  createdAt: Date;
  updatedAt: Date;
};

/** Prisma-backed implementation of the McpServerRepository port. */
@Injectable()
export class PrismaMcpServerRepository extends McpServerRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async list(userId: string): Promise<McpServerRecord[]> {
    const rows = await this.prisma.mcpServer.findMany({
      where: { userId },
      // Default first, then most recently touched — matches the UI ordering so
      // the client never has to re-sort.
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
    });
    return rows.map(toRecord);
  }

  async findById(id: string): Promise<McpServerRecord | null> {
    const row = await this.prisma.mcpServer.findUnique({ where: { id } });
    return row ? toRecord(row) : null;
  }

  async create(params: CreateMcpServerParams): Promise<McpServerRecord> {
    const row = await this.prisma.mcpServer.create({
      data: {
        userId: params.userId,
        name: params.name,
        description: params.description,
        transport: params.transport,
        command: params.command,
        args: params.args,
        url: params.url,
        headers: params.headers,
        env: params.env,
        enabled: params.enabled,
        isDefault: params.isDefault,
        status: params.enabled ? 'UNKNOWN' : 'DISABLED',
      },
    });
    return toRecord(row);
  }

  async update(
    id: string,
    params: UpdateMcpServerParams,
  ): Promise<McpServerRecord> {
    const row = await this.prisma.mcpServer.update({
      where: { id },
      data: {
        ...(params.name !== undefined && { name: params.name }),
        ...(params.description !== undefined && {
          description: params.description,
        }),
        ...(params.transport !== undefined && { transport: params.transport }),
        ...(params.command !== undefined && { command: params.command }),
        ...(params.args !== undefined && { args: params.args }),
        ...(params.url !== undefined && { url: params.url }),
        ...(params.headers !== undefined && { headers: params.headers }),
        ...(params.env !== undefined && { env: params.env }),
        ...(params.enabled !== undefined && { enabled: params.enabled }),
        ...(params.isDefault !== undefined && { isDefault: params.isDefault }),
        ...(params.status !== undefined && { status: params.status }),
        ...(params.lastError !== undefined && { lastError: params.lastError }),
        ...(params.lastCheckedAt !== undefined && {
          lastCheckedAt: params.lastCheckedAt,
        }),
        ...(params.toolCount !== undefined && { toolCount: params.toolCount }),
      },
    });
    return toRecord(row);
  }

  async delete(id: string): Promise<void> {
    await this.prisma.mcpServer.delete({ where: { id } });
  }

  async setDefault(userId: string, id: string): Promise<McpServerRecord> {
    const [, row] = await this.prisma.$transaction([
      this.prisma.mcpServer.updateMany({
        where: { userId, isDefault: true, NOT: { id } },
        data: { isDefault: false },
      }),
      this.prisma.mcpServer.update({
        where: { id },
        data: { isDefault: true },
      }),
    ]);
    return toRecord(row);
  }

  async promoteNextDefault(userId: string): Promise<void> {
    const existing = await this.prisma.mcpServer.findFirst({
      where: { userId, isDefault: true },
      select: { id: true },
    });
    if (existing) return;

    const candidate = await this.prisma.mcpServer.findFirst({
      where: { userId, enabled: true },
      orderBy: { createdAt: 'asc' },
      select: { id: true },
    });
    if (!candidate) return;

    await this.prisma.mcpServer.update({
      where: { id: candidate.id },
      data: { isDefault: true },
    });
  }
}

function toStringMap(value: unknown): Record<string, string> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).map(([k, v]) => [
      k,
      String(v),
    ]),
  );
}

function toRecord(row: Row): McpServerRecord {
  return {
    id: row.id,
    userId: row.userId,
    name: row.name,
    description: row.description,
    transport: row.transport as McpTransport,
    command: row.command,
    args: row.args,
    url: row.url,
    headers: toStringMap(row.headers),
    env: toStringMap(row.env),
    enabled: row.enabled,
    isDefault: row.isDefault,
    status: row.status as McpConnectionStatus,
    lastError: row.lastError,
    lastCheckedAt: row.lastCheckedAt,
    toolCount: row.toolCount,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}
