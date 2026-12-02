import { describe, expect, it } from 'vitest';
import { inConversation, type RobotEvent, type RobotState, transition } from '../../src/renderer/features/robot/robot-machine';

function run(start: RobotState, ...events: RobotEvent[]): RobotState {
  return events.reduce(transition, start);
}

describe('robot state machine', () => {
  it('follows a whole conversation', () => {
    expect(
      run(
        'idle',
        { type: 'start' },
        { type: 'joined' },
        { type: 'user-speaking', speaking: true },
        { type: 'agent-state', state: 'thinking' },
        { type: 'agent-state', state: 'speaking' },
        { type: 'agent-state', state: 'listening' },
        { type: 'ended' },
      ),
    ).toBe('idle');
  });

  it('treats speech while the robot talks as a barge-in', () => {
    expect(run('speaking', { type: 'user-speaking', speaking: true })).toBe('hearing');
  });

  it('goes offline only from idle, and recovers', () => {
    expect(run('idle', { type: 'api-down' })).toBe('offline');
    expect(run('listening', { type: 'api-down' })).toBe('listening');
    expect(run('offline', { type: 'api-up' })).toBe('idle');
  });

  it('fails into error and retries back to idle', () => {
    expect(run('connecting', { type: 'failed' })).toBe('error');
    expect(run('error', { type: 'retry' })).toBe('idle');
    expect(run('error', { type: 'start' })).toBe('connecting');
  });

  it('ignores events that do not apply', () => {
    expect(run('idle', { type: 'joined' })).toBe('idle');
    expect(run('idle', { type: 'agent-state', state: 'speaking' })).toBe('idle');
    expect(run('connecting', { type: 'agent-state', state: 'speaking' })).toBe('connecting');
  });

  it('knows when a conversation is in progress', () => {
    expect(inConversation('thinking')).toBe(true);
    expect(inConversation('idle')).toBe(false);
    expect(inConversation('error')).toBe(false);
  });
});
