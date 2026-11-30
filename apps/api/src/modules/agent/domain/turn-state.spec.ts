import {
  IllegalTurnTransitionError,
  TurnStateMachine,
  canTransition,
  isInterruptible,
} from './turn-state';

describe('TurnStateMachine', () => {
  it('walks the happy path', () => {
    const m = new TurnStateMachine('IDLE');
    m.transition('CONTEXT_BUILD');
    m.transition('REASONING');
    m.transition('TOOL_EXEC');
    m.transition('REASONING');
    m.transition('RESPONDING');
    m.transition('SPEAKING');
    m.transition('IDLE');
    expect(m.state).toBe('IDLE');
  });

  it('throws on an illegal transition rather than tolerating it', () => {
    const m = new TurnStateMachine('IDLE');
    // Silently permitting this is how a state machine degrades into booleans.
    expect(() => m.transition('SPEAKING')).toThrow(IllegalTurnTransitionError);
    expect(m.state).toBe('IDLE');
  });

  it('tryTransition reports failure without throwing', () => {
    const m = new TurnStateMachine('IDLE');
    expect(m.tryTransition('SPEAKING')).toBe(false);
    expect(m.tryTransition('CONTEXT_BUILD')).toBe(true);
    expect(m.state).toBe('CONTEXT_BUILD');
  });

  describe('interruptibility', () => {
    // Every active state must be interruptible — including TOOL_EXEC, so a
    // user can cut off a slow search.
    const active = [
      'LISTENING',
      'TRANSCRIBING',
      'CONTEXT_BUILD',
      'REASONING',
      'TOOL_EXEC',
      'AWAITING_CONFIRM',
      'RESPONDING',
      'SPEAKING',
    ] as const;

    it.each(active)('%s can be interrupted', (state) => {
      expect(isInterruptible(state)).toBe(true);
      expect(canTransition(state, 'INTERRUPTED')).toBe(true);
    });

    it.each(['IDLE', 'FAILED', 'HANDOFF'] as const)(
      '%s is not interruptible',
      (state) => {
        expect(isInterruptible(state)).toBe(false);
      },
    );
  });

  it('returns to LISTENING after reconciling an interrupt', () => {
    const m = new TurnStateMachine('IDLE');
    m.transition('CONTEXT_BUILD');
    m.transition('REASONING');
    m.transition('INTERRUPTED');
    // INTERRUPTED reconciles, it is not a reset — LISTENING, not IDLE-only.
    expect(m.tryTransition('LISTENING')).toBe(true);
  });

  it('lets a failed turn return to IDLE so the session survives', () => {
    const m = new TurnStateMachine('IDLE');
    m.transition('CONTEXT_BUILD');
    m.transition('REASONING');
    m.transition('RECOVERING');
    m.transition('FAILED');
    // A failed turn must not end the session; the user just tries again.
    expect(m.tryTransition('IDLE')).toBe(true);
  });

  it('records the trail for diagnostics', () => {
    const m = new TurnStateMachine('IDLE');
    m.transition('CONTEXT_BUILD');
    m.transition('REASONING');
    expect(m.trail).toEqual(['IDLE', 'CONTEXT_BUILD', 'REASONING']);
  });
});
