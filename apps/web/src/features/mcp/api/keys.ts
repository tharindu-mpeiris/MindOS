import type { McpServerDTO } from '@mindos/shared';

/**
 * Hierarchical query keys.
 *
 * Centralised so invalidation is precise. `mcpKeys.all` invalidates
 * everything MCP; `mcpKeys.detail(id)` invalidates one row. Inline key arrays
 * scattered across components make targeted invalidation impossible and lead
 * to over-invalidating the whole cache.
 */
export const mcpKeys = {
  all: ['mcp'] as const,
  servers: () => [...mcpKeys.all, 'servers'] as const,
  detail: (id: string) => [...mcpKeys.servers(), id] as const,
  tools: () => [...mcpKeys.all, 'tools'] as const,
};

export type McpServer = McpServerDTO;
