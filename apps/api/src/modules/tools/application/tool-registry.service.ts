import { Injectable, Logger } from '@nestjs/common';
import {
  toFunctionDeclarations,
  type GeminiFunctionDeclaration,
} from '@mindos/gemini';
import { CircuitBreakerRegistry } from '../../agent/domain/circuit-breaker';
import type { ToolDescriptor, ToolSource } from '../domain/tool-descriptor';

export interface ResolveOptions {
  /** Agent tool allowlist. Empty means every registered tool. */
  allow?: readonly string[];
}

/**
 * Unified tool registry across builtin, MCP and business-API sources.
 *
 * Two behaviours worth calling out, both from
 * docs/architecture/04-agent-runtime.md#registry-assembly:
 *
 *  - A tool whose circuit breaker is open is removed from the schema handed to
 *    the model entirely, so the model produces a graceful "I can't reach the
 *    calendar right now" instead of five failed attempts.
 *  - A failing MCP source degrades capability rather than failing the turn.
 */
@Injectable()
export class ToolRegistryService {
  private readonly logger = new Logger(ToolRegistryService.name);
  private readonly tools = new Map<string, ToolDescriptor>();

  constructor(private readonly breakers: CircuitBreakerRegistry) {}

  register(tool: ToolDescriptor): void {
    if (this.tools.has(tool.name)) {
      this.logger.warn(`tool "${tool.name}" re-registered, replacing`);
    }
    this.tools.set(tool.name, tool);
    this.logger.log(
      `registered ${tool.name} [${tool.source}/${tool.sideEffect}]`,
    );
  }

  unregisterBySource(source: ToolSource, mcpServerId?: string): void {
    for (const [name, tool] of this.tools) {
      if (tool.source !== source) continue;
      if (mcpServerId && tool.mcpServerId !== mcpServerId) continue;
      this.tools.delete(name);
    }
  }

  get(name: string): ToolDescriptor | undefined {
    return this.tools.get(name);
  }

  all(): ToolDescriptor[] {
    return [...this.tools.values()];
  }

  /** Tools available for this turn: allowlisted and not circuit-broken. */
  resolve(opts: ResolveOptions = {}): ToolDescriptor[] {
    const allow = opts.allow && opts.allow.length > 0 ? new Set(opts.allow) : null;

    return this.all().filter((tool) => {
      if (allow && !allow.has(tool.name)) return false;
      if (!this.breakers.isClosed(tool.name)) {
        this.logger.debug(`hiding ${tool.name} — circuit open`);
        return false;
      }
      return true;
    });
  }

  /**
   * Model-facing schema, in Gemini's function-declaration format.
   *
   * Fewer tools measurably improves selection quality and time-to-first-token,
   * so the allowlist matters for latency too. Schemas are sanitised down to
   * the OpenAPI subset Gemini accepts — MCP sources are third-party, and one
   * unsupported keyword rejects the whole request rather than one tool.
   */
  toGeminiTools(opts: ResolveOptions = {}): GeminiFunctionDeclaration[] {
    const resolved = this.resolve(opts);
    const declarations = toFunctionDeclarations(resolved);

    if (declarations.length !== resolved.length) {
      const kept = new Set(declarations.map((d) => d.name));
      const dropped = resolved.map((t) => t.name).filter((n) => !kept.has(n));
      this.logger.warn(
        `hiding ${dropped.length} tool(s) with schemas Gemini rejects: ${dropped.join(', ')}`,
      );
    }

    return declarations;
  }

  /** Availability view for the UI, including *why* something is missing. */
  inventory(): Array<{
    name: string;
    source: ToolSource;
    sideEffect: string;
    requiresConfirmation: boolean;
    available: boolean;
    unavailableReason?: string;
  }> {
    return this.all().map((tool) => {
      const open = !this.breakers.isClosed(tool.name);
      return {
        name: tool.name,
        source: tool.source,
        sideEffect: tool.sideEffect,
        requiresConfirmation: tool.requiresConfirmation,
        available: !open,
        ...(open ? { unavailableReason: 'CIRCUIT_OPEN' } : {}),
      };
    });
  }
}
