import type { McpConnectionStatus } from '@mindos/shared';
import type { McpServerRecord } from './mcp-server.repository.port';

export const MCP_CONNECTION_PROBE = Symbol('McpConnectionProbe');

export interface ProbeOutcome {
  status: McpConnectionStatus;
  toolCount: number;
  lastError: string | null;
  latencyMs: number | null;
}

/**
 * Reachability check for a configured MCP server.
 *
 * The application layer depends on this interface, not on the concrete probe —
 * the implementation does real network I/O and PATH resolution, which is
 * precisely the kind of thing a use case should be testable without.
 */
export interface McpConnectionProbePort {
  probe(server: McpServerRecord): Promise<ProbeOutcome>;
}
