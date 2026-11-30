import { Inject, Injectable, Logger } from '@nestjs/common';
import { ContextBuilderService } from '../../memory/application/context-builder.service';
import { WorkingMemoryService } from '../../memory/application/working-memory.service';
import { QueueService } from '../../../core/queue/queue.service';
import {
  BOOTSTRAP_REPOSITORY,
  type BootstrapRepositoryPort,
  type SessionBootstrap,
} from './ports/bootstrap.repository.port';
import {
  TURN_REPOSITORY,
  type TurnRepositoryPort,
} from './ports/turn.repository.port';
import {
  TurnRuntimeService,
  type ContextBlock,
  type TurnCallbacks,
  type TurnResult,
} from './turn-runtime.service';

export interface ConversationSession {
  sessionId: string;
  agentId: string;
}

export interface OpenSessionResult extends ConversationSession {
  greeting: string;
  bootstrap: SessionBootstrap;
  /** True when we recognise the user from a prior session. */
  returning: boolean;
}

export interface AskOptions {
  useRag?: boolean;
  modality?: 'voice' | 'text';
}

/**
 * The Conversation Manager.
 *
 * Owns the shape of a conversation — opening a session, greeting, assembling
 * context for each turn, and keeping short-term memory current — and delegates
 * the mechanics of a single turn to TurnRuntimeService. Gateways stay thin:
 * they translate transport events and nothing else.
 *
 * The split matters because there are three transports onto the same
 * conversation (the browser agent socket, the LiveKit voice worker, and the
 * internal turn API). Putting this logic in a gateway would mean three copies
 * that drift.
 */
@Injectable()
export class ConversationService {
  private readonly logger = new Logger(ConversationService.name);

  constructor(
    private readonly runtime: TurnRuntimeService,
    private readonly context: ContextBuilderService,
    private readonly working: WorkingMemoryService,
    private readonly queues: QueueService,
    @Inject(TURN_REPOSITORY) private readonly turns: TurnRepositoryPort,
    @Inject(BOOTSTRAP_REPOSITORY)
    private readonly bootstrap: BootstrapRepositoryPort,
  ) {}

  /**
   * Open a conversation: load who the user is, what they have been working on,
   * and where the last conversation left off, then produce the opening line.
   *
   * All of it happens before the user speaks, which is what lets the first
   * exchange reference prior context instead of starting cold.
   */
  async open(
    userId: string,
    opts: { modality?: 'voice' | 'text' } = {},
  ): Promise<OpenSessionResult> {
    const modality = opts.modality ?? 'voice';
    const sessionModality = modality === 'voice' ? 'VOICE' : 'TEXT';

    // Session creation and context loading are independent — a user waiting to
    // be greeted should not pay for them serially.
    const [agentId, bootstrap] = await Promise.all([
      this.turns.ensureDefaultAgent(userId, sessionModality),
      this.loadBootstrap(userId),
    ]);

    const sessionId = await this.turns.ensureSession({
      userId,
      agentId,
      modality: sessionModality,
    });

    // Carry the previous session's summary into this one's working memory, so
    // turn one already has continuity rather than waiting for a summariser to
    // catch up.
    if (bootstrap.lastSummary) {
      await this.working
        .setSummary(sessionId, bootstrap.lastSummary)
        .catch((err: unknown) =>
          this.logger.warn(`could not seed session summary: ${String(err)}`),
        );
    }

    const returning =
      bootstrap.lastSummary !== null || bootstrap.highlights.length > 0;

    return {
      sessionId,
      agentId,
      bootstrap,
      returning,
      greeting: buildGreeting(bootstrap),
    };
  }

  /**
   * Run one conversational turn.
   *
   * Context assembly happens here rather than in the runtime because it is a
   * conversation-level concern: what the model should see depends on the
   * session's history, not on the mechanics of a single generation.
   */
  async ask(
    userId: string,
    session: ConversationSession,
    transcript: string,
    opts: AskOptions,
    cb: TurnCallbacks = {},
  ): Promise<TurnResult> {
    const modality = opts.modality ?? 'voice';

    const context = await this.context.build({
      userId,
      sessionId: session.sessionId,
      query: transcript,
      modality,
      useRag: opts.useRag,
    });

    const result = await this.runtime.run(
      {
        userId,
        sessionId: session.sessionId,
        agentId: session.agentId,
        input: transcript,
        inputSource: modality === 'voice' ? 'VOICE' : 'TEXT',
        modality,
        contextBlocks: context.blocks as ContextBlock[],
        history: context.history.map((turn) => ({
          role: turn.role,
          content: turn.content,
        })),
        retrievedChunkIds: context.retrievedChunkIds,
        retrievedMemoryIds: context.retrievedMemoryIds,
      },
      cb,
    );

    // Record the exchange in working memory even when the turn was interrupted:
    // the user heard part of a reply, and a model that does not know it said
    // something will repeat itself on the next turn.
    await this.remember(userId, session.sessionId, transcript, result.text);

    return result;
  }

  /** Close a session so its summary is written and its state released. */
  async close(userId: string, sessionId: string): Promise<void> {
    await this.turns
      .endSession(sessionId, userId, 'ENDED')
      .catch((err: unknown) =>
        this.logger.warn(`could not end session ${sessionId}: ${String(err)}`),
      );

    // Compaction into episodic memory happens off the critical path — the user
    // has already left.
    await this.queues
      .summarizeSession({ userId, sessionId })
      .catch((err: unknown) =>
        this.logger.warn(`could not enqueue summary: ${String(err)}`),
      );
  }

  private async loadBootstrap(userId: string): Promise<SessionBootstrap> {
    try {
      return await this.bootstrap.load(userId);
    } catch (err) {
      // A greeting that fails is a product that will not start. Degrade to a
      // cold open instead.
      this.logger.warn(`bootstrap failed, greeting cold: ${String(err)}`);
      return {
        profile: { name: null, preferences: {}, locale: 'en' },
        highlights: [],
        lastSummary: null,
        lastSessionEndedAt: null,
        salientMemories: [],
      };
    }
  }

  private async remember(
    userId: string,
    sessionId: string,
    transcript: string,
    response: string,
  ): Promise<void> {
    try {
      const at = Date.now();
      await this.working.append(sessionId, {
        role: 'user',
        content: transcript,
        at,
      });
      if (response) {
        await this.working.append(sessionId, {
          role: 'assistant',
          content: response,
          at,
        });
      }

      // Compaction is a background job. Doing it inline would put a model call
      // between the user finishing and the assistant being ready again.
      if (await this.working.needsCompaction(sessionId)) {
        await this.queues.compactSession(sessionId, userId);
      }
    } catch (err) {
      // Redis down degrades continuity, not correctness — the turn already
      // completed and is persisted in Postgres.
      this.logger.warn(`working memory write failed: ${String(err)}`);
    }
  }
}

/**
 * The opening line.
 *
 * Deliberately templated rather than generated. A model call here would add a
 * round trip to the moment the user is most sensitive to latency — before they
 * have said anything — and would spend free-tier quota on a sentence whose
 * content we already know. Personalisation comes from the loaded context, not
 * from the model.
 */
export function buildGreeting(bootstrap: SessionBootstrap): string {
  const first = firstName(bootstrap.profile.name);
  const opening = first
    ? `Welcome back, ${first}! I'm MINDOS.`
    : `Welcome back! I'm MINDOS.`;

  const thread = continuationHint(bootstrap);
  return thread
    ? `${opening} ${thread} How can I help you today?`
    : `${opening} How can I help you today?`;
}

/**
 * One clause tying the greeting to the last conversation.
 *
 * Kept to a single short sentence: this is spoken aloud before the user has a
 * chance to interject, and a paragraph of recap is exactly the "talking to a
 * chatbot" feeling the greeting is supposed to avoid.
 */
function continuationHint(bootstrap: SessionBootstrap): string | null {
  if (bootstrap.lastSummary) {
    const topic = firstSentence(bootstrap.lastSummary);
    if (topic) return `Last time we were on ${lowerFirst(topic)}.`;
  }

  const focus = bootstrap.highlights[0];
  if (focus && focus.degree > 0) {
    return `You've been building out ${focus.label}.`;
  }

  return null;
}

function firstName(name: string | null): string | null {
  if (!name) return null;
  const first = name.trim().split(/\s+/)[0];
  return first && first.length > 1 ? first : null;
}

function firstSentence(text: string): string | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const sentence = trimmed.split(/(?<=[.!?])\s/)[0] ?? trimmed;
  const clean = sentence.replace(/[.!?]+$/, '').trim();
  if (!clean) return null;
  // Long enough to be a paragraph is too long to speak as an aside.
  return clean.length > 120 ? `${clean.slice(0, 117).trimEnd()}…` : clean;
}

function lowerFirst(text: string): string {
  // Only downcase an ordinary capitalised word — "OAuth" must survive.
  if (/^[A-Z][a-z]/.test(text)) return text[0]!.toLowerCase() + text.slice(1);
  return text;
}
