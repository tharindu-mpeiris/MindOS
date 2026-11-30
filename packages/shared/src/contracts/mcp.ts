import { z } from 'zod';

export const mcpTransport = z.enum(['STDIO', 'SSE', 'HTTP']);
export type McpTransport = z.infer<typeof mcpTransport>;

export const mcpConnectionStatus = z.enum([
  'UNKNOWN',
  'CONNECTING',
  'CONNECTED',
  'ERROR',
  'DISABLED',
]);
export type McpConnectionStatus = z.infer<typeof mcpConnectionStatus>;

/** Header/env maps are free-form string dictionaries capped to keep rows small. */
const stringMap = z.record(z.string().max(2_000)).default({});

const mcpServerFields = {
  name: z.string().min(1).max(60),
  description: z.string().max(300).nullish(),
  transport: mcpTransport.default('STDIO'),
  command: z.string().max(500).nullish(),
  args: z.array(z.string().max(500)).max(50).default([]),
  url: z.string().url().max(500).nullish(),
  headers: stringMap,
  env: stringMap,
  enabled: z.boolean().default(true),
  isDefault: z.boolean().default(false),
};

/**
 * A stdio server needs a command; an SSE/HTTP server needs a url. Enforced here
 * so the API and the UI reject the same inputs with the same messages.
 */
function refineTransport<T extends z.ZodTypeAny>(schema: T) {
  return schema.superRefine((val, ctx) => {
    const v = val as Partial<z.infer<typeof createMcpServerSchema>>;
    if (v.transport === 'STDIO' && !v.command?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['command'],
        message: 'A command is required for stdio servers',
      });
    }
    if ((v.transport === 'SSE' || v.transport === 'HTTP') && !v.url?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['url'],
        message: 'A URL is required for SSE/HTTP servers',
      });
    }
  });
}

export const createMcpServerSchema = refineTransport(
  z.object(mcpServerFields),
);
export type CreateMcpServerInput = z.infer<typeof createMcpServerSchema>;

/** Every field optional — but transport-dependent rules still apply when sent. */
export const updateMcpServerSchema = refineTransport(
  z.object(mcpServerFields).partial(),
);
export type UpdateMcpServerInput = z.infer<typeof updateMcpServerSchema>;

export interface McpServerDTO {
  id: string;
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
  lastCheckedAt: string | null;
  toolCount: number;
  createdAt: string;
  updatedAt: string;
}

/** Result of an on-demand connection probe (POST /mcp/servers/:id/test). */
export interface McpProbeResultDTO {
  id: string;
  status: McpConnectionStatus;
  toolCount: number;
  lastError: string | null;
  latencyMs: number | null;
  checkedAt: string;
}
