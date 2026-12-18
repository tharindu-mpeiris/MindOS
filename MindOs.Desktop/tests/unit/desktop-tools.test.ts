// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ActionCommand } from '../../src/shared/desktop-protocol';
import { createDesktopTools } from '../../src/renderer/features/voice/desktop-tools';

describe('move_robot', () => {
  const move = vi.fn();
  const perform = createDesktopTools({ endConversation: () => Promise.resolve(), hint: vi.fn(), hiddenHint: '' });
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
