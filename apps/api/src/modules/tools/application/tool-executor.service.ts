import { Inject, Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../../core/config/env.validation';
import { toolDuration, toolExecutions } from '../../../core/telemetry/metrics';
import {
  CircuitBreakerRegistry,
  CircuitOpenError,
} from '../../agent/domain/circuit-breaker';
import {
  classifyError,
  DEFAULT_RETRY,
  NO_RETRY,
  withRetry,
  withTimeout,
} from '../../agent/domain/retry';
import {
  TURN_REPOSITORY,
  type TurnRepositoryPort,
} from '../../agent/application/ports/turn.repository.port';
import {
  defaultReadback,
  idempotencyKey,
  requiresConfirmation,
  type ToolContext,
  type ToolDescriptor,
  type ToolResult,
} from '../domain/tool-descriptor';
import { ConfirmationService } from './confirmation.service';
import { ToolRegistryService } from './tool-registry.service';

export interface ExecuteCallbacks {
  onStarted?: (info: {
    executionId: string;
    name: string;
    label: string;
    sideEffect: string;
  }) => void;
  onConfirmRequired?: (info: {
    executionId: string;
    name: string;
    readback: string;
    arguments: Record<string, unknown>;
  }) => void;
  onCompleted?: (info: {
    executionId: string;
    name: string;
    ok: boolean;
    durationMs: number;
    error?: string;
  }) => void;
}

/**
 * Executes a tool call with the full safety envelope:
 * validate → classify → confirm → breaker → timeout → retry → persist.
 *
 * Failures are *returned* to the model as structured results rather than
 * thrown. A model that receives `{ ok: false, error: 'NOT_FOUND' }` usually
 * recovers gracefully — "I couldn't find that, which project did you mean?" —
 * which is a far better outcome than a dropped turn.
 */
@Injectable()
export class ToolExecutorService {
  private readonly logger = new Logger(ToolExecutorService.name);
  private readonly defaultTimeoutMs: number;

  constructor(
    config: ConfigService<Env, true>,
    private readonly registry: ToolRegistryService,
    private readonly confirmations: ConfirmationService,
    private readonly breakers: CircuitBreakerRegistry,
    @Inject(TURN_REPOSITORY) private readonly turns: TurnRepositoryPort,
  ) {
    this.defaultTimeoutMs = config.get('TOOL_TIMEOUT_MS', { infer: true });
  }

  async execute(
    name: string,
    rawArgs: string,
    ctx: ToolContext,
    cb: ExecuteCallbacks = {},
  ): Promise<ToolResult> {
    const executionId = randomUUID();
    const started = Date.now();

    const tool = this.registry.get(name);
    if (!tool) {
      return this.fail(
        ctx,
        executionId,
        name,
        {},
        'NOT_FOUND',
        `unknown tool "${name}"`,
        started,
        cb,
      );
    }

    const parsed = this.parseArgs(rawArgs);
    if (!parsed.ok) {
      // Return to the model — it usually corrects itself in one turn.
      return this.fail(
        ctx,
        executionId,
        name,
        { raw: rawArgs },
        'INVALID_ARGS',
        parsed.error,
        started,
        cb,
        tool,
        true,
      );
    }
    const args = parsed.value;

    cb.onStarted?.({
      executionId,
      name,
      label: this.label(tool, args),
      sideEffect: tool.sideEffect,
    });

    // ── Confirmation gate ────────────────────────────────────────────────
    const needsConfirm = requiresConfirmation(tool);
    let confirmed = false;

    if (needsConfirm) {
      const readback = defaultReadback(tool, args);
      cb.onConfirmRequired?.({ executionId, name, readback, arguments: args });

      confirmed = await this.confirmations.request(
        ctx.turnId,
        executionId,
        name,
        readback,
        ctx.signal,
      );

      if (!confirmed) {
        // Declined is a normal outcome, not an error. Record it so the audit
        // trail shows the gate worked.
        await this.record(ctx, executionId, tool, args, {
          ok: false,
          errorClass: 'DECLINED',
          errorMsg: 'user declined or confirmation timed out',
          durationMs: Date.now() - started,
          confirmationRequired: true,
          confirmedByUser: false,
        });
        cb.onCompleted?.({
          executionId,
          name,
          ok: false,
          durationMs: Date.now() - started,
          error: 'DECLINED',
        });
        return {
          ok: false,
          error: 'DECLINED',
          detail: 'The user did not approve this action.',
          retryable: false,
        };
      }
    }

    // ── Execution ────────────────────────────────────────────────────────
    // Never retry a non-idempotent side-effecting tool. Two support tickets
    // from one utterance is a real incident.
    const policy =
      tool.retry ??
      (tool.idempotent || tool.sideEffect === 'READ' ? DEFAULT_RETRY : NO_RETRY);
    const key = tool.idempotent
      ? idempotencyKey(tool.name, args, ctx.turnId)
      : undefined;

    let attempts = 0;

    try {
      const output = await this.breakers.run(tool.name, () =>
        withRetry(
          () => {
            attempts++;
            return withTimeout(
              tool.execute(args, ctx),
              tool.timeoutMs ?? this.defaultTimeoutMs,
              ctx.signal,
            );
          },
          { policy, signal: ctx.signal },
        ),
      );

      const durationMs = Date.now() - started;
      await this.record(ctx, executionId, tool, args, {
        ok: true,
        result: { output: truncate(output, 4_000) },
        durationMs,
        attempts,
        idempotencyKey: key,
        confirmationRequired: needsConfirm,
        confirmedByUser: confirmed,
      });

      toolExecutions.inc({ tool: name, ok: 'true' });
      toolDuration.observe({ tool: name }, durationMs);
      cb.onCompleted?.({ executionId, name, ok: true, durationMs });

      return { ok: true, data: output };
    } catch (err) {
      const durationMs = Date.now() - started;
      const cls =
        err instanceof CircuitOpenError ? 'UPSTREAM_5XX' : classifyError(err);

      await this.record(ctx, executionId, tool, args, {
        ok: false,
        errorClass: cls,
        errorMsg: err instanceof Error ? err.message : String(err),
        durationMs,
        attempts,
        timedOut: cls === 'TIMEOUT',
        idempotencyKey: key,
        confirmationRequired: needsConfirm,
        confirmedByUser: confirmed,
      });

      toolExecutions.inc({ tool: name, ok: 'false' });
      toolDuration.observe({ tool: name }, durationMs);
      cb.onCompleted?.({
        executionId,
        name,
        ok: false,
        durationMs,
        error: cls,
      });

      // Cancellation propagates — the whole turn is being torn down.
      if (cls === 'CANCELLED') throw err;

      return {
        ok: false,
        error: cls,
        detail: cls === 'UPSTREAM_5XX' ? 'The tool is unavailable.' : undefined,
        retryable: false,
      };
    }
  }

  // ── internals ─────────────────────────────────────────────────────────────

  private parseArgs(
    raw: string,
  ): { ok: true; value: Record<string, unknown> } | { ok: false; error: string } {
    try {
      const value = JSON.parse(raw || '{}') as unknown;
      if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        return { ok: false, error: 'arguments must be a JSON object' };
      }
      return { ok: true, value: value as Record<string, unknown> };
    } catch {
      return { ok: false, error: 'arguments were not valid JSON' };
    }
  }

  private label(tool: ToolDescriptor, args: Record<string, unknown>): string {
    const q = args.query ?? args.label ?? args.title;
    if (tool.name === 'search_knowledge') return 'Searching your knowledge…';
    return q ? `${tool.name}: ${String(q)}` : `Running ${tool.name}…`;
  }

  private async fail(
    ctx: ToolContext,
    executionId: string,
    name: string,
    args: Record<string, unknown>,
    errorClass: string,
    detail: string,
    started: number,
    cb: ExecuteCallbacks,
    tool?: ToolDescriptor,
    retryable = false,
  ): Promise<ToolResult> {
    const durationMs = Date.now() - started;
    if (tool) {
      await this.record(ctx, executionId, tool, args, {
        ok: false,
        errorClass,
        errorMsg: detail,
        durationMs,
      });
    }
    toolExecutions.inc({ tool: name, ok: 'false' });
    cb.onCompleted?.({
      executionId,
      name,
      ok: false,
      durationMs,
      error: errorClass,
    });
    return { ok: false, error: errorClass, detail, retryable };
  }

  private async record(
    ctx: ToolContext,
    executionId: string,
    tool: ToolDescriptor,
    args: Record<string, unknown>,
    outcome: {
      ok: boolean;
      result?: unknown;
      errorClass?: string;
      errorMsg?: string;
      durationMs: number;
      attempts?: number;
      timedOut?: boolean;
      idempotencyKey?: string;
      confirmationRequired?: boolean;
      confirmedByUser?: boolean;
    },
  ): Promise<void> {
    try {
      await this.turns.recordExecution({
        turnId: ctx.turnId,
        userId: ctx.userId,
        toolName: tool.name,
        toolSource: tool.source,
        sideEffect: tool.sideEffect,
        arguments: args,
        result: outcome.result,
        ok: outcome.ok,
        errorClass: outcome.errorClass,
        errorMsg: outcome.errorMsg,
        attempts: outcome.attempts ?? 1,
        durationMs: outcome.durationMs,
        timedOut: outcome.timedOut,
        idempotencyKey: outcome.idempotencyKey,
        confirmationRequired: outcome.confirmationRequired,
        confirmedByUser: outcome.confirmedByUser,
        mcpServerId: tool.mcpServerId,
      });
    } catch (err) {
      // Persistence failure must not fail the turn — the user's conversation
      // matters more than the trace. Log loudly instead.
      this.logger.error(
        `failed to persist execution ${executionId} for ${tool.name}: ${String(err)}`,
      );
    }
  }
}

function truncate(value: string, max: number): string {
  return value.length <= max ? value : `${value.slice(0, max)}…`;
}
