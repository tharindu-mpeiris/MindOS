import { Injectable, Logger } from '@nestjs/common';
import { access, constants } from 'node:fs/promises';
import { delimiter, isAbsolute, join } from 'node:path';
import type { McpServerRecord } from '../application/mcp-server.repository.port';
import type {
  McpConnectionProbePort,
  ProbeOutcome,
} from '../application/mcp-connection-probe.port';

/** Probes are user-triggered and block a request — keep them short. */
const PROBE_TIMEOUT_MS = 5_000;

/**
 * Checks whether a configured MCP server is reachable.
 *
 * - `HTTP` performs a real MCP handshake: JSON-RPC `initialize` followed by
 *   `tools/list`, so a green status means the server actually speaks MCP and we
 *   know its tool count.
 * - `SSE` only checks that the endpoint is reachable and returns an event
 *   stream; counting tools would require holding the stream open, which a
 *   synchronous probe should not do.
 * - `STDIO` resolves the executable on PATH but deliberately does **not** spawn
 *   it — a probe must never execute a configured command as a side effect of
 *   opening the UI. Tool counts for stdio arrive when the hub connects.
 */
@Injectable()
export class McpConnectionProbe implements McpConnectionProbePort {
  private readonly logger = new Logger(McpConnectionProbe.name);

  async probe(server: McpServerRecord): Promise<ProbeOutcome> {
    if (!server.enabled) {
      return {
        status: 'DISABLED',
        toolCount: 0,
        lastError: null,
        latencyMs: null,
      };
    }

    const started = Date.now();
    try {
      switch (server.transport) {
        case 'HTTP':
          return await this.probeHttp(server, started);
        case 'SSE':
          return await this.probeSse(server, started);
        case 'STDIO':
        default:
          return await this.probeStdio(server, started);
      }
    } catch (err) {
      const message = toMessage(err);
      this.logger.warn(`MCP probe failed for "${server.name}": ${message}`);
      return {
        status: 'ERROR',
        toolCount: 0,
        lastError: message,
        latencyMs: Date.now() - started,
      };
    }
  }

  /** Streamable-HTTP transport: initialize, then tools/list. */
  private async probeHttp(
    server: McpServerRecord,
    started: number,
  ): Promise<ProbeOutcome> {
    if (!server.url) throw new Error('No URL configured');

    const headers: Record<string, string> = {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      ...server.headers,
    };

    const init = await this.rpc(server.url, headers, {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2024-11-05',
        capabilities: {},
        clientInfo: { name: 'MindOS', version: '0.1.0' },
      },
    });
    if (init.error) throw new Error(init.error.message ?? 'initialize failed');

    // tools/list is optional — a server may not expose tools at all.
    let toolCount = 0;
    try {
      const tools = await this.rpc(server.url, headers, {
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/list',
        params: {},
      });
      const list = (tools.result as { tools?: unknown[] } | undefined)?.tools;
      if (Array.isArray(list)) toolCount = list.length;
    } catch {
      /* reachable but no tool listing — still counts as connected */
    }

    return {
      status: 'CONNECTED',
      toolCount,
      lastError: null,
      latencyMs: Date.now() - started,
    };
  }

  private async probeSse(
    server: McpServerRecord,
    started: number,
  ): Promise<ProbeOutcome> {
    if (!server.url) throw new Error('No URL configured');

    const res = await fetch(server.url, {
      method: 'GET',
      headers: { accept: 'text/event-stream', ...server.headers },
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    });
    // Release the stream immediately — we only needed the response headers.
    await res.body?.cancel();

    if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`);

    return {
      status: 'CONNECTED',
      toolCount: 0,
      lastError: null,
      latencyMs: Date.now() - started,
    };
  }

  private async probeStdio(
    server: McpServerRecord,
    started: number,
  ): Promise<ProbeOutcome> {
    const command = server.command?.trim();
    if (!command) throw new Error('No command configured');

    const found = await resolveExecutable(command);
    if (!found) throw new Error(`Executable not found on PATH: ${command}`);

    return {
      status: 'CONNECTED',
      toolCount: 0,
      lastError: null,
      latencyMs: Date.now() - started,
    };
  }

  private async rpc(
    url: string,
    headers: Record<string, string>,
    body: unknown,
  ): Promise<{ result?: unknown; error?: { message?: string } }> {
    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`);

    const text = await res.text();
    return parseRpcPayload(text);
  }
}

/**
 * A streamable-HTTP server may answer with plain JSON or with a one-shot SSE
 * frame (`data: {...}`). Accept both.
 */
function parseRpcPayload(text: string): {
  result?: unknown;
  error?: { message?: string };
} {
  const trimmed = text.trim();
  if (!trimmed) throw new Error('Empty response');

  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    return JSON.parse(trimmed);
  }

  const dataLine = trimmed
    .split('\n')
    .map((l) => l.trim())
    .find((l) => l.startsWith('data:'));
  if (!dataLine) throw new Error('Response was not JSON-RPC');

  return JSON.parse(dataLine.slice('data:'.length).trim());
}

/** Locate `command` on PATH without executing it. */
async function resolveExecutable(command: string): Promise<boolean> {
  const exts =
    process.platform === 'win32'
      ? (process.env.PATHEXT ?? '.EXE;.CMD;.BAT').split(';').filter(Boolean)
      : [''];

  const candidates: string[] = [];
  if (isAbsolute(command) || command.includes('/') || command.includes('\\')) {
    candidates.push(command, ...exts.map((e) => command + e));
  } else {
    for (const dir of (process.env.PATH ?? '').split(delimiter).filter(Boolean)) {
      candidates.push(join(dir, command));
      for (const ext of exts) candidates.push(join(dir, command + ext));
    }
  }

  for (const candidate of candidates) {
    try {
      await access(candidate, constants.X_OK);
      return true;
    } catch {
      /* try the next candidate */
    }
  }
  return false;
}

function toMessage(err: unknown): string {
  if (err instanceof Error) {
    // AbortSignal.timeout surfaces as TimeoutError — make it readable.
    if (err.name === 'TimeoutError') return 'Connection timed out';
    return err.message;
  }
  return String(err);
}
