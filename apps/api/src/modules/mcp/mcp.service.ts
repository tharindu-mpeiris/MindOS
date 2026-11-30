import { Injectable, Logger } from '@nestjs/common';
import {
  toFunctionDeclarations,
  type GeminiFunctionDeclaration,
} from '@mindos/gemini';
import type { AgentToolDescriptor } from '@mindos/shared';
import type { AgentTool, ToolContext } from './agent-tool';

export interface McpServerConfig {
  id: string;
  /** stdio command or SSE/HTTP url of the MCP server. */
  transport: 'stdio' | 'sse' | 'http';
  command?: string;
  url?: string;
}

/**
 * Central tool registry — the "MCP hub". Built-in tools (RAG, graph) register
 * here at startup. It is MCP-ready: external MCP servers can be registered and
 * their tools surface through the same interface the agent already uses.
 *
 * Connecting a live external MCP server requires that server's config/creds, so
 * `registerServer` records the wiring and is the single extension point for a
 * concrete MCP client (stdio/SSE JSON-RPC) — built-in tools work today.
 */
@Injectable()
export class McpService {
  private readonly logger = new Logger(McpService.name);
  private readonly tools = new Map<string, AgentTool>();
  private readonly servers = new Map<string, McpServerConfig>();

  register(tool: AgentTool): void {
    this.tools.set(tool.descriptor.name, tool);
    this.logger.log(`Registered tool: ${tool.descriptor.name}`);
  }

  /** Register an external MCP server (extension point for a live MCP client). */
  registerServer(config: McpServerConfig): void {
    this.servers.set(config.id, config);
    this.logger.log(
      `MCP server '${config.id}' registered (${config.transport}). ` +
        `Its tools will be exposed once a client connection is established.`,
    );
  }

  list(): AgentToolDescriptor[] {
    return [...this.tools.values()].map((t) => t.descriptor);
  }

  /**
   * Model-facing schema in Gemini's function-declaration format.
   *
   * Sanitising rather than passing schemas through matters here specifically
   * because MCP tools come from servers we do not control: Gemini accepts only
   * an OpenAPI subset, and one unsupported keyword rejects the entire request,
   * not just the offending tool. A tool that cannot be represented is dropped
   * — degraded capability beats a failed turn.
   */
  toGeminiTools(): GeminiFunctionDeclaration[] {
    const descriptors = [...this.tools.values()].map((t) => t.descriptor);
    const declarations = toFunctionDeclarations(descriptors);

    if (declarations.length !== descriptors.length) {
      const kept = new Set(declarations.map((d) => d.name));
      const dropped = descriptors
        .map((d) => d.name)
        .filter((name) => !kept.has(name));
      this.logger.warn(
        `Dropped ${dropped.length} tool(s) Gemini cannot represent: ${dropped.join(', ')}`,
      );
    }

    return declarations;
  }

  async execute(
    name: string,
    args: Record<string, unknown>,
    ctx: ToolContext,
  ): Promise<string> {
    const tool = this.tools.get(name);
    if (!tool) return `Error: unknown tool "${name}"`;
    try {
      return await tool.execute(args, ctx);
    } catch (err) {
      this.logger.error(`Tool ${name} failed: ${String(err)}`);
      return `Error running ${name}: ${(err as Error).message}`;
    }
  }
}
