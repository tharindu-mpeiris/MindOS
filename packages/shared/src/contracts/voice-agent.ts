/** Contracts for the JARVIS voice agent realtime channel. */

import { z } from 'zod';

export type AgentState = 'idle' | 'listening' | 'thinking' | 'speaking';

/**
 * Payload for `agent:ask`. Validated on the server before it reaches the agent
 * loop — WebSocket handlers get no framework validation, so this is the only
 * thing standing between a malformed frame and the model call.
 */
export const agentAskSchema = z.object({
  /** The user's transcribed utterance. */
  transcript: z.string().trim().min(1).max(8_000),
  /** Ground the answer in the user's knowledge base (RAG). */
  useRag: z.boolean().default(true),
  /** Optional explicit agent to route through. */
  agentId: z.string().uuid().optional(),
});
export type AgentAskPayload = z.infer<typeof agentAskSchema>;

export interface AgentStepEvent {
  index: number;
  type: 'thought' | 'tool_call' | 'tool_result';
  /** Human-readable label, e.g. "Searching knowledge…". */
  label: string;
  tool?: string;
  detail?: string;
}

export interface AgentReplyEvent {
  text: string;
  /** Sources used, mirrors chat citations. */
  citations?: Array<{
    ownerType: 'NOTE' | 'FILE' | 'MEMORY';
    ownerId: string;
    snippet: string;
  }>;
  /** Nodes/edges the agent added to the graph during this turn. */
  graphMutations?: number;
}

/** A tool exposed to the agent (built-in or MCP-provided), MCP-compatible shape. */
export interface AgentToolDescriptor {
  name: string;
  description: string;
  /** JSON Schema for the tool arguments. */
  parameters: Record<string, unknown>;
  /** Origin: a built-in tool or an external MCP server id. */
  source: 'builtin' | string;
}
