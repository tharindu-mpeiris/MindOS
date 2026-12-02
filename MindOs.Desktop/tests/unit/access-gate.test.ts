import { describe, expect, it, vi } from 'vitest';
import type { ActionCommand, CommandResult } from '../../src/shared/desktop-protocol';
import { AccessGate } from '../../src/renderer/features/access/access-gate';
import { INTENT_TTL_MS, PendingIntent } from '../../src/renderer/features/access/pending-intent';

const done: CommandResult = { ok: true, message: 'done', status: 'done' };
const openSettings: ActionCommand = { kind: 'action', name: 'open_ai_settings' };

function setup(signedIn = false) {
  let now = 0;
  const state = { signedIn };
  const perform = vi.fn((command: ActionCommand) => Promise.resolve({ ...done, message: command.name }));
  const intents = new PendingIntent(() => now);
  const gate = new AccessGate({ isSignedIn: () => state.signedIn, perform, intents });
  return { gate, perform, intents, state, advance: (ms: number) => (now += ms) };
}

describe('access gate', () => {
  it('runs open actions without sign-in', async () => {
    const { gate, perform } = setup();
    await gate.request({ kind: 'action', name: 'move_robot', args: { corner: 'top_left' } });
    expect(perform).toHaveBeenCalledOnce();
  });

  it('refuses a gated action for a guest, with the reason, and remembers it', async () => {
    const { gate, perform, intents } = setup();
    const result = await gate.request(openSettings);
    expect(result).toMatchObject({ status: 'sign_in_required', reason: 'change AI settings' });
    expect(perform).not.toHaveBeenCalled();
    expect(intents.waiting).toBe(true);
  });

  it('resumes the blocked action exactly once after sign-in', async () => {
    const { gate, perform, state } = setup();
    await gate.request(openSettings);
    await gate.request({ kind: 'action', name: 'open_sign_in', args: { resume: 'open_ai_settings' } });
    state.signedIn = true;

    await gate.resume();
    expect(perform).toHaveBeenLastCalledWith(openSettings);
    perform.mockClear();
    await expect(gate.resume()).resolves.toBeUndefined();
    expect(perform).not.toHaveBeenCalled();
  });

  it('forgets the intent when the user declines', async () => {
    const { gate, intents, state } = setup();
    await gate.request(openSettings);
    gate.forget();
    state.signedIn = true;
    expect(intents.waiting).toBe(false);
    await expect(gate.resume()).resolves.toBeUndefined();
  });

  it('lets a pending intent expire', async () => {
    const { gate, state, advance, perform } = setup();
    await gate.request(openSettings);
    advance(INTENT_TTL_MS + 1);
    state.signedIn = true;
    await expect(gate.resume()).resolves.toBeUndefined();
    expect(perform).not.toHaveBeenCalled();
  });

  it('runs gated actions straight away when signed in', async () => {
    const { gate, perform } = setup(true);
    await expect(gate.request(openSettings)).resolves.toMatchObject({ ok: true, status: 'done' });
    expect(perform).toHaveBeenCalledWith(openSettings);
  });
});
