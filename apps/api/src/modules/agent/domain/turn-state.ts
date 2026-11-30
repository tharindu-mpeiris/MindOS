/**
 * Turn state machine.
 *
 * The current implementation tracks turn progress with nothing at all — a `for`
 * loop and an iteration counter. That makes barge-in impossible to implement
 * correctly, because there is no notion of "what is this turn doing right now"
 * to interrupt.
 *
 * Design notes (docs/architecture/04-agent-runtime.md#state-machine):
 *  - Every *active* state can be interrupted, including TOOL_EXEC — a user must
 *    be able to cut off a slow search.
 *  - INTERRUPTED reconciles before returning to LISTENING; it is not a reset.
 *  - FAILED returns to IDLE, not to a terminal state. A failed turn must not
 *    end the session; the user should just be able to try again.
 */
export type TurnState =
  | 'IDLE'
  | 'LISTENING'
  | 'TRANSCRIBING'
  | 'CONTEXT_BUILD'
  | 'REASONING'
  | 'TOOL_EXEC'
  | 'AWAITING_CONFIRM'
  | 'RESPONDING'
  | 'SPEAKING'
  | 'INTERRUPTED'
  | 'RECOVERING'
  | 'HANDOFF'
  | 'FAILED';

export const TRANSITIONS: Readonly<Record<TurnState, readonly TurnState[]>> = {
  IDLE: ['LISTENING', 'CONTEXT_BUILD'],
  LISTENING: ['TRANSCRIBING', 'INTERRUPTED', 'IDLE'],
  TRANSCRIBING: ['LISTENING', 'CONTEXT_BUILD', 'INTERRUPTED'],
  CONTEXT_BUILD: ['REASONING', 'FAILED', 'INTERRUPTED'],
  REASONING: ['TOOL_EXEC', 'RESPONDING', 'RECOVERING', 'INTERRUPTED'],
  TOOL_EXEC: ['REASONING', 'AWAITING_CONFIRM', 'RECOVERING', 'INTERRUPTED'],
  AWAITING_CONFIRM: ['TOOL_EXEC', 'REASONING', 'INTERRUPTED'],
  RESPONDING: ['SPEAKING', 'IDLE', 'INTERRUPTED'],
  SPEAKING: ['IDLE', 'INTERRUPTED'],
  INTERRUPTED: ['LISTENING', 'IDLE'],
  RECOVERING: ['REASONING', 'HANDOFF', 'FAILED'],
  HANDOFF: ['IDLE'],
  FAILED: ['IDLE'],
} as const;

/** States from which a turn is doing active work and can be interrupted. */
const INTERRUPTIBLE: ReadonlySet<TurnState> = new Set<TurnState>([
  'LISTENING',
  'TRANSCRIBING',
  'CONTEXT_BUILD',
  'REASONING',
  'TOOL_EXEC',
  'AWAITING_CONFIRM',
  'RESPONDING',
  'SPEAKING',
]);

export class IllegalTurnTransitionError extends Error {
  constructor(
    readonly from: TurnState,
    readonly to: TurnState,
  ) {
    super(`Illegal turn transition ${from} → ${to}`);
    this.name = 'IllegalTurnTransitionError';
  }
}

export function canTransition(from: TurnState, to: TurnState): boolean {
  return TRANSITIONS[from].includes(to);
}

export function isInterruptible(state: TurnState): boolean {
  return INTERRUPTIBLE.has(state);
}

/**
 * Tracks one turn's state, with the transition history kept for diagnostics —
 * "how did this turn end up in RECOVERING" is otherwise unanswerable from logs.
 */
export class TurnStateMachine {
  private current: TurnState;
  private readonly history: Array<{ state: TurnState; at: number }> = [];

  constructor(initial: TurnState = 'IDLE') {
    this.current = initial;
    this.history.push({ state: initial, at: Date.now() });
  }

  get state(): TurnState {
    return this.current;
  }

  get trail(): readonly TurnState[] {
    return this.history.map((h) => h.state);
  }

  /**
   * Move to `next`. Throws on an illegal transition rather than tolerating it —
   * silently permitting bad transitions is how a state machine degrades into a
   * bag of booleans.
   */
  transition(next: TurnState): void {
    if (!canTransition(this.current, next)) {
      throw new IllegalTurnTransitionError(this.current, next);
    }
    this.current = next;
    this.history.push({ state: next, at: Date.now() });
  }

  /** Transition if legal; report whether it happened. For racy paths like
   *  barge-in, where the turn may have finished a microtask earlier. */
  tryTransition(next: TurnState): boolean {
    if (!canTransition(this.current, next)) return false;
    this.transition(next);
    return true;
  }

  canBeInterrupted(): boolean {
    return isInterruptible(this.current);
  }

  /** Milliseconds spent in each state. Feeds the per-turn latency breakdown. */
  timings(): Partial<Record<TurnState, number>> {
    const out: Partial<Record<TurnState, number>> = {};
    for (let i = 0; i < this.history.length - 1; i++) {
      const entry = this.history[i];
      const nextEntry = this.history[i + 1];
      if (!entry || !nextEntry) continue;
      out[entry.state] = (out[entry.state] ?? 0) + (nextEntry.at - entry.at);
    }
    return out;
  }
}
