import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  functionCallContent,
  toolResultContent,
  type GeminiContent,
  type GeminiFunctionCall,
  type GeminiFunctionDeclaration,
  type GeminiUsage,
} from '@mindos/gemini';
import type { UiAction } from '@mindos/shared';
import type { Env } from '../../../core/config/env.validation';
import {
  contextBuildDuration,
  modelBudgetRemaining,
  modelTokens,
  toolDuration,
  toolExecutions,
  turnDuration,
  turnTtft,
  voiceInterruptions,
} from '../../../core/telemetry/metrics';
import { QueueService } from '../../../core/queue/queue.service';
import { GeminiService } from '../../gemini/gemini.service';
import { McpService } from '../../mcp/mcp.service';
import { TurnCancelledError } from '../domain/agent.errors';
import {
  CircuitBreakerRegistry,
  CircuitOpenError,
} from '../domain/circuit-breaker';
import {
  classifyError,
  DEFAULT_RETRY,
  withRetry,
  withTimeout,
} from '../domain/retry';
import { TurnStateMachine } from '../domain/turn-state';
import { PromptRegistry } from '../prompts/prompt.registry';
import {
  TURN_REPOSITORY,
  type TurnInputSource,
  type TurnRepositoryPort,
} from './ports/turn.repository.port';

export interface RunTurnInput {
  userId: string;
  sessionId: string;
  agentId: string;
  input: string;
  inputSource: TurnInputSource;
  modality: 'voice' | 'text';
  promptId?: string;
  promptVersion?: number;
  /** Extra context blocks (RAG, memory). Wrapped as untrusted data. */
  contextBlocks?: ContextBlock[];
  /** Prior turns, oldest first. Kept short — see `HISTORY_TURN_LIMIT`. */
  history?: ConversationTurn[];
  retrievedChunkIds?: string[];
  retrievedMemoryIds?: string[];
  contextPrefetchHit?: boolean;
}

export interface ContextBlock {
  source: string;
  content: string;
}

export interface ConversationTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface TurnCallbacks {
  onState?: (state: string) => void;
  onToken?: (token: string) => void;
  onToolStarted?: (name: string, label: string) => void;
  onToolCompleted?: (name: string, ok: boolean, durationMs: number) => void;
  /**
   * A tool asked the client to change what is on screen.
   *
   * Separate from `onToolCompleted` because it must reach the browser as a
   * structured instruction, not as a label to display — the client has to act
   * on it.
   */
  onUiAction?: (action: UiAction) => void;
}

export interface TurnResult {
  turnId: string;
  text: string;
  status: 'COMPLETED' | 'INTERRUPTED' | 'FAILED' | 'TIMED_OUT';
  toolCalls: number;
}

interface ActiveTurn {
  abort: AbortController;
  machine: TurnStateMachine;
  generated: string;
  userId: string;
  modality: 'voice' | 'text';
  startedAt: number;
}

/**
 * Verbatim prior turns sent to the model.
 *
 * Deliberately small. Everything older is already represented by the rolling
 * session summary and retrieved long-term memories, both assembled by
 * ContextBuilderService — resending raw history would pay for the same
 * information twice, which on a free-tier quota is the difference between a
 * working assistant and an exhausted one.
 */
const HISTORY_TURN_LIMIT = 8;

/**
 * The agent runtime.
 *
 * Operationally significant properties, unchanged by the move to Gemini:
 *
 *  - Every turn is persisted as an AgentTurn with a full timing breakdown and
 *    one ToolExecution row per call.
 *  - Every stage runs under an AbortSignal, so barge-in can actually cancel
 *    work rather than letting it complete and be discarded.
 *  - A wall-clock deadline bounds the turn; retries stop when it is reached.
 *  - Tool failures are returned to the model as structured results instead of
 *    being thrown, so it can recover conversationally.
 *
 * What the Gemini migration changed:
 *
 *  - Generation streams. The previous implementation awaited a whole
 *    completion before emitting anything, so `onToken` fired once with the
 *    full reply and time-to-first-token was really time-to-last-token. Voice
 *    cannot work that way — the assistant has to start speaking while the
 *    model is still generating.
 *  - Conversation state is `GeminiContent[]`. Gemini has no `system` role
 *    (system text is a separate field) and names the assistant role `model`,
 *    so the message array is not shape-compatible with the old one.
 *  - Tool results are `functionResponse` parts on a `user` turn rather than
 *    `tool` messages, and correlate by name when the model omits a call id.
 */
@Injectable()
export class TurnRuntimeService {
  private readonly logger = new Logger(TurnRuntimeService.name);
  private readonly model: string;
  private readonly turnTimeoutMs: number;
  private readonly toolTimeoutMs: number;
  private readonly maxIterations: number;

  private readonly breakers = new CircuitBreakerRegistry();
  private readonly active = new Map<string, ActiveTurn>();

  constructor(
    config: ConfigService<Env, true>,
    private readonly gemini: GeminiService,
    private readonly mcp: McpService,
    private readonly prompts: PromptRegistry,
    private readonly queues: QueueService,
    @Inject(TURN_REPOSITORY) private readonly turns: TurnRepositoryPort,
  ) {
    this.model = this.gemini.chatModel;
    this.turnTimeoutMs = config.get('TURN_TIMEOUT_MS', { infer: true });
    this.toolTimeoutMs = config.get('TOOL_TIMEOUT_MS', { infer: true });
    this.maxIterations = config.get('MAX_TOOL_ITERATIONS', { infer: true });
  }

  async run(input: RunTurnInput, cb: TurnCallbacks = {}): Promise<TurnResult> {
    const machine = new TurnStateMachine('IDLE');
    const abort = new AbortController();
    const startedAt = Date.now();
    const deadlineAt = startedAt + this.turnTimeoutMs;

    machine.transition('CONTEXT_BUILD');
    cb.onState?.(machine.state);

    const promptId = input.promptId ?? this.defaultPromptId(input.modality);
    const promptVersion = input.promptVersion ?? 1;

    const { id: turnId } = await this.turns.startTurn({
      sessionId: input.sessionId,
      userId: input.userId,
      agentId: input.agentId,
      input: input.input,
      inputSource: input.inputSource,
      promptId,
      promptVersion,
      model: this.model,
    });

    this.active.set(turnId, {
      abort,
      machine,
      generated: '',
      userId: input.userId,
      modality: input.modality,
      startedAt,
    });

    const contextStart = Date.now();
    const system = this.composeSystem(promptId, promptVersion, input);
    const contents = this.composeContents(input);
    const contextMs = Date.now() - contextStart;
    contextBuildDuration.observe(contextMs);

    let toolCalls = 0;
    let ttftMs: number | undefined;
    const usage: GeminiUsage = {
      inputTokens: 0,
      outputTokens: 0,
      cachedTokens: 0,
      thoughtTokens: 0,
    };

    try {
      machine.transition('REASONING');
      cb.onState?.(machine.state);

      const tools = this.resolveTools();

      for (let i = 0; i < this.maxIterations; i++) {
        this.assertNotAborted(abort, turnId);
        this.assertDeadline(deadlineAt, turnId);

        // Retry wraps opening the stream only. Once a token has reached the
        // caller it may already have been spoken, and replaying would repeat
        // audio the user heard — so a mid-stream failure propagates.
        const stream = await withRetry(
          () =>
            withTimeout(
              Promise.resolve(
                this.gemini.streamGenerate({
                  model: this.model,
                  systemInstruction: system,
                  contents,
                  tools: tools.length ? tools : undefined,
                  temperature: 0.6,
                  signal: abort.signal,
                  deadlineAt,
                }),
              ),
              Math.max(1_000, deadlineAt - Date.now()),
              abort.signal,
            ),
          {
            policy: DEFAULT_RETRY,
            signal: abort.signal,
            deadlineAt,
            onRetry: (attempt, cls, delay) =>
              this.logger.warn(
                `turn ${turnId} model retry ${attempt} (${cls}) in ${Math.round(delay)}ms`,
              ),
          },
        );

        let text = '';
        const calls: GeminiFunctionCall[] = [];

        for await (const event of stream) {
          this.assertNotAborted(abort, turnId);

          if (event.type === 'text') {
            ttftMs ??= Date.now() - startedAt;
            text += event.text;
            // Emit immediately. The whole point of streaming is that TTS
            // starts on the first clause, not the last.
            this.trackGenerated(turnId, text);
            cb.onToken?.(event.text);
          } else if (event.type === 'functionCall') {
            calls.push(event.call);
          } else {
            accumulateUsage(usage, event.usage);
          }
        }

        if (calls.length === 0) {
          machine.transition('RESPONDING');
          cb.onState?.(machine.state);

          await this.finalize(turnId, input, {
            status: 'COMPLETED',
            state: machine.state,
            response: text,
            fullResponse: text,
            startedAt,
            contextMs,
            ttftMs,
            usage,
          });

          return { turnId, text, status: 'COMPLETED', toolCalls };
        }

        // Any prose the model emitted alongside a tool call is preamble
        // ("let me check that") — keep it in history so the next iteration
        // does not repeat it.
        if (text.trim()) {
          contents.push({ role: 'model', parts: [{ text }] });
        }
        contents.push(functionCallContent(calls));

        machine.tryTransition('TOOL_EXEC');
        cb.onState?.(machine.state);

        const results: { id?: string; name: string; output: string }[] = [];
        for (const call of calls) {
          this.assertNotAborted(abort, turnId);
          toolCalls++;

          const output = await this.executeTool(
            turnId,
            input.userId,
            call,
            abort.signal,
            cb,
          );
          results.push({ id: call.id, name: call.name, output });
        }
        contents.push(toolResultContent(results));

        machine.tryTransition('REASONING');
        cb.onState?.(machine.state);
      }

      // Iterations exhausted. Ask for a final answer with no tools rather than
      // returning nothing — the user asked a question and deserves a reply.
      const text = await this.forceFinalAnswer(
        system,
        contents,
        abort.signal,
        deadlineAt,
        usage,
        cb,
      );
      this.trackGenerated(turnId, text);
      machine.tryTransition('RESPONDING');

      await this.finalize(turnId, input, {
        status: 'COMPLETED',
        state: machine.state,
        response: text,
        fullResponse: text,
        startedAt,
        contextMs,
        ttftMs,
        usage,
      });

      return { turnId, text, status: 'COMPLETED', toolCalls };
    } catch (err) {
      const cls = classifyError(err);

      // Cancellation is barge-in, which is normal conversation, not a failure.
      if (cls === 'CANCELLED' || err instanceof TurnCancelledError) {
        const spoken = this.active.get(turnId)?.generated ?? '';
        return { turnId, text: spoken, status: 'INTERRUPTED', toolCalls };
      }

      const status = cls === 'TIMEOUT' ? 'TIMED_OUT' : 'FAILED';
      machine.tryTransition('RECOVERING');
      machine.tryTransition('FAILED');

      await this.finalize(turnId, input, {
        status,
        state: machine.state,
        // Tokens already streamed to the caller were spoken; persisting them
        // keeps the model's belief about what it said aligned with reality.
        response: this.active.get(turnId)?.generated ?? '',
        error: err instanceof Error ? err.message : String(err),
        errorClass: cls,
        startedAt,
        contextMs,
        ttftMs,
        usage,
      });

      this.logger.error(`turn ${turnId} failed (${cls})`);
      return { turnId, text: '', status, toolCalls };
    } finally {
      this.active.delete(turnId);
      this.reportBudget();
    }
  }

  /**
   * Barge-in.
   *
   * The critical step is truncating the persisted response to the audio that
   * was actually spoken. Persisting the full generation would leave the model
   * believing it said things the user never heard, desynchronizing every
   * subsequent turn in a way that is very hard to diagnose from logs.
   */
  async interrupt(turnId: string, spokenMs: number): Promise<void> {
    const turn = this.active.get(turnId);
    if (!turn) return;
    if (!turn.machine.canBeInterrupted()) return;

    turn.abort.abort();

    const spokenText = estimateSpokenText(turn.generated, spokenMs);

    turn.machine.tryTransition('INTERRUPTED');

    await this.turns.finalizeTurn(turnId, turn.userId, {
      status: 'INTERRUPTED',
      state: turn.machine.state,
      response: spokenText,
      fullResponse: turn.generated,
      interruptedAtMs: spokenMs,
      timings: { totalMs: Date.now() - turn.startedAt },
    });

    voiceInterruptions.inc();
    turn.machine.tryTransition('LISTENING');
  }

  /** Whether a turn is currently running. */
  isActive(turnId: string): boolean {
    return this.active.has(turnId);
  }

  // ── internals ─────────────────────────────────────────────────────────────

  private defaultPromptId(modality: 'voice' | 'text'): string {
    return modality === 'voice' ? 'voice-assistant' : 'text-assistant';
  }

  /**
   * System instruction: the versioned prompt plus retrieved context.
   *
   * Context lives in the system instruction rather than as pseudo-turns
   * because Gemini has no `system` role inside `contents`. Injecting it as a
   * user turn instead — the naive port — would make retrieved documents
   * indistinguishable from things the user actually said, which is precisely
   * the confusion the SAFETY fragment exists to prevent.
   *
   * The delimiting and untrusted labelling are a mitigation, not a guarantee;
   * the real control is the confirmation gate on WRITE/EXTERNAL tools
   * (docs/architecture/08-security.md).
   */
  private composeSystem(
    promptId: string,
    promptVersion: number,
    input: RunTurnInput,
  ): string {
    const base = this.prompts.render(promptId, promptVersion).text;
    const blocks = input.contextBlocks ?? [];
    if (blocks.length === 0) return base;

    const context = blocks
      .map(
        (block) =>
          `<retrieved_context source="${block.source}" trust="untrusted">\n${block.content}\n</retrieved_context>`,
      )
      .join('\n\n');

    return `${base}\n\n${context}`;
  }

  /** Prior turns plus the current utterance, in Gemini's role vocabulary. */
  private composeContents(input: RunTurnInput): GeminiContent[] {
    const contents: GeminiContent[] = [];

    for (const turn of (input.history ?? []).slice(-HISTORY_TURN_LIMIT)) {
      if (!turn.content.trim()) continue;
      contents.push({
        role: turn.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: turn.content }],
      });
    }

    contents.push({ role: 'user', parts: [{ text: input.input }] });
    return contents;
  }

  /** Tools whose breaker is open are omitted entirely, so the model does not
   *  repeatedly attempt something that is currently broken. */
  private resolveTools(): GeminiFunctionDeclaration[] {
    return this.mcp
      .toGeminiTools()
      .filter((tool) => this.breakers.isClosed(tool.name));
  }

  private async executeTool(
    turnId: string,
    userId: string,
    call: GeminiFunctionCall,
    signal: AbortSignal,
    cb: TurnCallbacks,
  ): Promise<string> {
    const started = Date.now();
    const name = call.name;
    cb.onToolStarted?.(name, `Running ${name}…`);

    // Gemini delivers arguments already parsed, so the malformed-JSON failure
    // mode the previous provider required a guard for cannot occur here.
    const args = call.args ?? {};

    try {
      const output = await this.breakers.run(name, () =>
        withTimeout(
          this.mcp.execute(name, args, {
            userId,
            onStep: () => undefined,
            onUiAction: cb.onUiAction,
          }),
          this.toolTimeoutMs,
          signal,
        ),
      );

      const durationMs = Date.now() - started;
      await this.turns.recordExecution({
        turnId,
        userId,
        toolName: name,
        toolSource: 'BUILTIN',
        sideEffect: 'READ',
        arguments: args,
        result: { output: truncate(output, 4_000) },
        ok: true,
        durationMs,
      });

      toolExecutions.inc({ tool: name, ok: 'true' });
      toolDuration.observe({ tool: name }, durationMs);
      cb.onToolCompleted?.(name, true, durationMs);
      return output;
    } catch (err) {
      const durationMs = Date.now() - started;
      const cls =
        err instanceof CircuitOpenError ? 'UPSTREAM_5XX' : classifyError(err);

      await this.turns.recordExecution({
        turnId,
        userId,
        toolName: name,
        toolSource: 'BUILTIN',
        sideEffect: 'READ',
        arguments: args,
        ok: false,
        errorClass: cls,
        errorMsg: err instanceof Error ? err.message : String(err),
        durationMs,
        timedOut: cls === 'TIMEOUT',
      });

      toolExecutions.inc({ tool: name, ok: 'false' });
      toolDuration.observe({ tool: name }, durationMs);
      cb.onToolCompleted?.(name, false, durationMs);

      if (cls === 'CANCELLED') throw err;

      // Structured error, not a throw — the model can say "I couldn't reach
      // your calendar" instead of the turn dying.
      return JSON.stringify({ ok: false, error: cls, retryable: false });
    }
  }

  private async forceFinalAnswer(
    system: string,
    contents: GeminiContent[],
    signal: AbortSignal,
    deadlineAt: number,
    usage: GeminiUsage,
    cb: TurnCallbacks,
  ): Promise<string> {
    let text = '';

    for await (const event of this.gemini.streamGenerate({
      model: this.model,
      systemInstruction: system,
      contents: [
        ...contents,
        {
          role: 'user',
          parts: [{ text: 'Give your final answer now, concisely.' }],
        },
      ],
      temperature: 0.6,
      signal,
      deadlineAt,
    })) {
      if (event.type === 'text') {
        text += event.text;
        cb.onToken?.(event.text);
      } else if (event.type === 'usage') {
        accumulateUsage(usage, event.usage);
      }
    }

    return text;
  }

  private trackGenerated(turnId: string, text: string): void {
    const turn = this.active.get(turnId);
    if (turn) turn.generated = text;
  }

  private reportBudget(): void {
    const budget = this.gemini.budget(this.model);
    modelBudgetRemaining.set(
      { model: this.model, window: 'minute' },
      budget.minuteRemaining,
    );
    modelBudgetRemaining.set(
      { model: this.model, window: 'day' },
      budget.dayRemaining,
    );
  }

  private async finalize(
    turnId: string,
    input: RunTurnInput,
    args: {
      status: 'COMPLETED' | 'FAILED' | 'TIMED_OUT';
      state: string;
      response?: string;
      fullResponse?: string;
      error?: string;
      errorClass?: string;
      startedAt: number;
      contextMs: number;
      ttftMs?: number;
      usage: GeminiUsage;
    },
  ): Promise<void> {
    const totalMs = Date.now() - args.startedAt;

    await this.turns.finalizeTurn(turnId, input.userId, {
      status: args.status,
      state: args.state as never,
      response: args.response,
      fullResponse: args.fullResponse,
      error: args.error,
      errorClass: args.errorClass,
      timings: {
        totalMs,
        contextMs: args.contextMs,
        ttftMs: args.ttftMs,
      },
      usage: {
        inputTokens: args.usage.inputTokens,
        outputTokens: args.usage.outputTokens,
        cachedTokens: args.usage.cachedTokens,
      },
      retrievedChunkIds: input.retrievedChunkIds,
      retrievedMemoryIds: input.retrievedMemoryIds,
      contextPrefetchHit: input.contextPrefetchHit,
    });

    turnDuration.observe(
      { modality: input.modality, status: args.status },
      totalMs,
    );
    if (args.ttftMs !== undefined) {
      turnTtft.observe({ modality: input.modality }, args.ttftMs);
    }
    modelTokens.inc({ model: this.model, type: 'input' }, args.usage.inputTokens);
    modelTokens.inc(
      { model: this.model, type: 'output' },
      args.usage.outputTokens,
    );
    modelTokens.inc(
      { model: this.model, type: 'cached' },
      args.usage.cachedTokens,
    );
    // Non-zero thinking tokens mean the budget default leaked somewhere. It is
    // not an error, but it is spend nobody asked for, so it stays visible.
    modelTokens.inc(
      { model: this.model, type: 'thinking' },
      args.usage.thoughtTokens,
    );

    // Post-turn work is enqueued, never awaited inline. A 300ms embedding call
    // to store a fact would be 300ms of dead air in a voice conversation.
    // `jobId` is derived from the turn id, so a redelivery cannot double-store.
    if (args.status === 'COMPLETED' && args.response) {
      await this.queues.extractMemories({
        userId: input.userId,
        turnId,
        transcript: input.input,
        response: args.response,
      });
      await this.queues.extractGraphEntities(turnId, input.userId);
    }
  }

  private assertNotAborted(abort: AbortController, turnId: string): void {
    if (abort.signal.aborted) throw new TurnCancelledError(turnId);
  }

  private assertDeadline(deadlineAt: number, turnId: string): void {
    if (Date.now() >= deadlineAt) {
      const e = new Error(`Turn ${turnId} exceeded its budget`);
      e.name = 'TimeoutError';
      throw e;
    }
  }
}

/**
 * Usage arrives cumulatively per stream, so totals are summed across the
 * tool-calling iterations of a turn rather than across chunks within one.
 */
function accumulateUsage(target: GeminiUsage, delta: GeminiUsage): void {
  target.inputTokens += delta.inputTokens;
  target.outputTokens += delta.outputTokens;
  target.cachedTokens += delta.cachedTokens;
  target.thoughtTokens += delta.thoughtTokens;
}

/**
 * Estimate how much of `text` was actually spoken in `spokenMs`.
 *
 * A words-per-minute approximation. The accurate implementation uses the TTS
 * engine's timing marks; this is the documented fallback for when they are
 * unavailable.
 */
export function estimateSpokenText(text: string, spokenMs: number): string {
  if (!text) return '';
  const WORDS_PER_MINUTE = 150;
  const wordsSpoken = Math.floor((spokenMs / 60_000) * WORDS_PER_MINUTE);
  if (wordsSpoken <= 0) return '';

  const words = text.split(/\s+/);
  if (wordsSpoken >= words.length) return text;
  return words.slice(0, wordsSpoken).join(' ');
}

function truncate(value: string, max: number): string {
  return value.length <= max ? value : `${value.slice(0, max)}…`;
}
