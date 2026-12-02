/**
 * The robot's state machine (architecture §6.6). Pure: no DOM, no timers, fully unit-tested.
 */

/** Where the robot is. */
export type RobotState =
  | 'offline'
  | 'idle'
  | 'connecting'
  | 'listening'
  | 'hearing'
  | 'thinking'
  | 'speaking'
  | 'error';

/** What can happen to it. */
export type RobotEvent =
  | { readonly type: 'api-up' }
  | { readonly type: 'api-down' }
  | { readonly type: 'start' }
  | { readonly type: 'joined' }
  | { readonly type: 'failed' }
  | { readonly type: 'user-speaking'; readonly speaking: boolean }
  | { readonly type: 'agent-state'; readonly state: string }
  | { readonly type: 'ended' }
  | { readonly type: 'retry' };

const IN_CONVERSATION: ReadonlySet<RobotState> = new Set([
  'connecting',
  'listening',
  'hearing',
  'thinking',
  'speaking',
]);

/** Whether a conversation is in progress (the mic may be open). */
export function inConversation(state: RobotState): boolean {
  return IN_CONVERSATION.has(state);
}

/**
 * The next state. Events that don't apply in the current state leave it unchanged.
 *
 * @param state - The current state.
 * @param event - What happened.
 * @returns The new state.
 */
export function transition(state: RobotState, event: RobotEvent): RobotState {
  switch (event.type) {
    case 'api-up':
      return state === 'offline' ? 'idle' : state;
    case 'api-down':
      return state === 'idle' ? 'offline' : state;
    case 'start':
      return state === 'idle' || state === 'error' ? 'connecting' : state;
    case 'joined':
      return state === 'connecting' ? 'listening' : state;
    case 'failed':
      return inConversation(state) ? 'error' : state;
    case 'ended':
      return inConversation(state) ? 'idle' : state;
    case 'retry':
      return state === 'error' ? 'idle' : state;
    case 'user-speaking':
      if (event.speaking && (state === 'listening' || state === 'speaking')) return 'hearing';
      if (!event.speaking && state === 'hearing') return 'listening';
      return state;
    case 'agent-state':
      if (!inConversation(state) || state === 'connecting') return state;
      if (event.state === 'thinking') return 'thinking';
      if (event.state === 'speaking') return 'speaking';
      if (event.state === 'listening' && (state === 'thinking' || state === 'speaking')) {
        return 'listening';
      }
      return state;
  }
}
