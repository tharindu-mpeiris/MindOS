import type { AgentToolDescriptor, UiAction } from '@mindos/shared';

export interface ToolContext {
  userId: string;
  /** Emit a human-readable progress step (shown/spoken in the UI). */
  onStep?: (label: string, detail?: string) => void;
  /**
   * Ask the connected client to change what is on screen.
   *
   * The one outcome a tool can produce that has no server-side meaning — the
   * agent cannot open a dialog, only a browser can. Optional because not every
   * caller of the hub has a screen attached (the worker, a scheduled run), and
   * a tool must still degrade to its text result there.
   */
  onUiAction?: (action: UiAction) => void;
}

/**
 * A tool the agent can call. Shape is MCP-compatible (name + JSON-Schema
 * parameters), so a built-in tool and an external MCP tool are interchangeable
 * from the agent's perspective.
 */
export interface AgentTool {
  descriptor: AgentToolDescriptor;
  /** Execute and return a string result the model can read. */
  execute(args: Record<string, unknown>, ctx: ToolContext): Promise<string>;
}
