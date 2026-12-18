// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ActionCommand } from '../../src/shared/desktop-protocol';
import { createDesktopTools } from '../../src/renderer/features/voice/desktop-tools';

const act = vi.fn();
const perform = createDesktopTools({ endConversation: () => Promise.resolve(), act, hint: vi.fn(), hiddenHint: '' });

describe('move_robot', () => {
  const move = vi.fn();
  const run = (args?: ActionCommand['args']) => perform({ kind: 'action', name: 'move_robot', args });

  beforeEach(() => {
    move.mockReset();
    vi.stubGlobal('mindos', { robot: { move } });
  });

  it.each([
    [{ place: 'center' }, { place: 'center' }],
    [{ corner: 'top_left' }, { place: 'top_left' }],
    [{ direction: 'up' }, { direction: 'up' }],
    [{ x: 0 }, { x: 0 }],
    [undefined, { place: 'bottom_right' }],
  ] as const)('turns %j into a walk to %j', async (args, target) => {
    await expect(run(args)).resolves.toMatchObject({ ok: true });
    expect(move).toHaveBeenCalledWith(target);
  });
});

describe('do_activity', () => {
  const run = (args?: ActionCommand['args']) => perform({ kind: 'action', name: 'do_activity', args });

  beforeEach(() => {
    act.mockReset();
  });

  it('acts it out, and stops when told to', async () => {
    await expect(run({ activity: 'dance' })).resolves.toMatchObject({ ok: true, message: 'Doing it now.' });
    expect(act).toHaveBeenLastCalledWith('dance');
    await expect(run({ activity: 'stop' })).resolves.toMatchObject({ ok: true, message: 'Stopped.' });
    expect(act).toHaveBeenLastCalledWith(null);
  });

  it('never claims to act when no activity was given', async () => {
    await expect(run()).resolves.toMatchObject({ ok: false });
    expect(act).not.toHaveBeenCalled();
  });
});
