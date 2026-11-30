import type {
  McpConnectionStatus,
  McpTransport,
} from '@mindos/shared';

export interface McpServerRecord {
  id: string;
  userId: string;
  name: string;
  description: string | null;
  transport: McpTransport;
  command: string | null;
  args: string[];
  url: string | null;
  headers: Record<string, string>;
  env: Record<string, string>;
  enabled: boolean;
  isDefault: boolean;
  status: McpConnectionStatus;
  lastError: string | null;
  lastCheckedAt: Date | null;
  toolCount: number;
  createdAt: Date;
  updatedAt: Date;
}

export type CreateMcpServerParams = Omit<
  McpServerRecord,
  'id' | 'status' | 'lastError' | 'lastCheckedAt' | 'toolCount' | 'createdAt' | 'updatedAt'
>;

export type UpdateMcpServerParams = Partial<
  Omit<McpServerRecord, 'id' | 'userId' | 'createdAt' | 'updatedAt'>
>;

/**
 * Persistence port for MCP server configurations. The application service
 * depends on this interface; the Prisma implementation lives in infrastructure/.
 */
export abstract class McpServerRepository {
  abstract list(userId: string): Promise<McpServerRecord[]>;

  abstract findById(id: string): Promise<McpServerRecord | null>;

  abstract create(params: CreateMcpServerParams): Promise<McpServerRecord>;

  abstract update(
    id: string,
    params: UpdateMcpServerParams,
  ): Promise<McpServerRecord>;

  abstract delete(id: string): Promise<void>;

  /**
   * Atomically make `id` the only default for `userId`. Returns the updated row.
   * Runs in a transaction so two concurrent requests can't leave two defaults.
   */
  abstract setDefault(userId: string, id: string): Promise<McpServerRecord>;

  /** Clear the default flag for a user (used when the default is deleted). */
  abstract promoteNextDefault(userId: string): Promise<void>;
}
