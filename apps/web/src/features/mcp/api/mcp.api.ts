import type {
  CreateMcpServerInput,
  McpProbeResultDTO,
  McpServerDTO,
  UpdateMcpServerInput,
} from '@mindos/shared';
import { api } from '@/lib/api';

/** Transport functions. No React, no cache — pure request/response. */
export const mcpApi = {
  list: (): Promise<McpServerDTO[]> => api<McpServerDTO[]>('/mcp/servers'),

  create: (input: CreateMcpServerInput): Promise<McpServerDTO> =>
    api<McpServerDTO>('/mcp/servers', {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  update: (id: string, input: UpdateMcpServerInput): Promise<McpServerDTO> =>
    api<McpServerDTO>(`/mcp/servers/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    }),

  remove: (id: string): Promise<void> =>
    api<void>(`/mcp/servers/${id}`, { method: 'DELETE' }),

  setDefault: (id: string): Promise<McpServerDTO> =>
    api<McpServerDTO>(`/mcp/servers/${id}/default`, { method: 'POST' }),

  test: (id: string): Promise<McpProbeResultDTO> =>
    api<McpProbeResultDTO>(`/mcp/servers/${id}/test`, { method: 'POST' }),

  testAll: (): Promise<McpServerDTO[]> =>
    api<McpServerDTO[]>('/mcp/servers/test-all', { method: 'POST' }),
};
