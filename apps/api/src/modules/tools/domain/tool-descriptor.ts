import type { RetryPolicy } from '../../agent/domain/retry';

export type ToolSource = 'BUILTIN' | 'MCP' | 'HTTP';

/**
 * Side-effect classification.
 *
 * This is the safety mechanism the original implementation lacked entirely —
 * `add_concept` (a graph write) executed as freely as `search_knowledge`.
 *
 *  READ     no state change. Execute immediately; this is what keeps the
 *           interaction fast.
 *  WRITE    mutates MindOS state. Readback + confirm.
 *  EXTERNAL reaches a third-party system. Explicit readback + confirm, always.
 *
 * The classification is what lets the agent be fast and safe at the same time,
 * and it is the real defence against prompt injection: injected text can make
 * the model *attempt* an action, but it cannot make the user approve it.
 * See docs/architecture/08-security.md.
 */
export type SideEffect = 'READ' | 'WRITE' | 'EXTERNAL';

export interface ToolContext {
  userId: string;
  turnId: string;
  sessionId: string;
  /** Cancellation on barge-in. Every tool must honour this. */
  signal: AbortSignal;
  onProgress?: (label: string, detail?: string) => void;
}

export type ToolResult =
  | { ok: true; data: string }
  | { ok: false; error: string; detail?: string; retryable: boolean };

export interface ToolDescriptor {
  name: string;
  /** The model reads this. Treat it as prompt text, because it is. */
  description: string;
  /** JSON Schema for the model; validated before execution. */
  parameters: Record<string, unknown>;
  source: ToolSource;
  mcpServerId?: string;

  sideEffect: SideEffect;
  requiresConfirmation: boolean;
  idempotent: boolean;

  timeoutMs?: number;
  retry?: RetryPolicy;
  costHint?: 'low' | 'medium' | 'high';

  execute(
    args: Record<string, unknown>,
    ctx: ToolContext,
  ): Promise<string>;

  /**
   * Human-readable summary of what this call will do, spoken or shown before
   * a confirmation. Falls back to a generic phrasing when not provided.
   */
  readback?(args: Record<string, unknown>): string;
}

/**
 * Confirmation policy.
 *
 * WRITE and EXTERNAL always require confirmation in voice, regardless of what
 * a descriptor declares — a spoken "yeah" is a weak signal, and a tool author
 * should not be able to opt out of the gate.
 */
export function requiresConfirmation(
  tool: Pick<ToolDescriptor, 'sideEffect' | 'requiresConfirmation'>,
): boolean {
  if (tool.sideEffect === 'EXTERNAL') return true;
  if (tool.sideEffect === 'WRITE') return true;
  return tool.requiresConfirmation;
}

export function defaultReadback(
  tool: ToolDescriptor,
  args: Record<string, unknown>,
): string {
  if (tool.readback) return tool.readback(args);
  const summary = Object.entries(args)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `${k}: ${String(v)}`)
    .join(', ');
  return summary
    ? `Run ${tool.name} with ${summary}?`
    : `Run ${tool.name}?`;
}

/**
 * Stable idempotency key for a tool call.
 *
 * Scoped to the turn so a retry within one turn is deduped, but the same
 * request in a later turn is genuinely a new action — the user asking twice
 * means they want it twice.
 */
export function idempotencyKey(
  toolName: string,
  args: Record<string, unknown>,
  turnId: string,
): string {
  const canonical = JSON.stringify(args, Object.keys(args).sort());
  return `${turnId}:${toolName}:${hash(canonical)}`;
}

function hash(value: string): string {
  let h = 5381;
  for (let i = 0; i < value.length; i++) {
    h = ((h << 5) + h + value.charCodeAt(i)) | 0;
  }
  return (h >>> 0).toString(36);
}
