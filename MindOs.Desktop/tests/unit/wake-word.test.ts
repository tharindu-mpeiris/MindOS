import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const spawned = vi.hoisted(() => [] as { stdout: EventEmitter; kill: ReturnType<typeof vi.fn>; emit: (e: string) => boolean }[]);

vi.mock('electron', () => ({ app: { getPath: () => 'nowhere' } }));
vi.mock('node:fs/promises', () => ({
  readFile: () => Promise.reject(new Error('missing')),
  writeFile: () => Promise.resolve(),
}));
vi.mock('node:child_process', () => ({
  spawn: () => {
    const helper = Object.assign(new EventEmitter(), {
      stdout: Object.assign(new EventEmitter(), { setEncoding: vi.fn() }),
      kill: vi.fn(),
    });
    spawned.push(helper);
    return helper;
  },
}));

const { WakeWord } = await import('../../src/main/platform/wake-word');

describe('wake word', () => {
  const onWake = vi.fn();
  const platform = process.platform;

  beforeEach(() => {
    spawned.length = 0;
    onWake.mockReset();
    vi.useFakeTimers();
    Object.defineProperty(process, 'platform', { value: 'win32' });
  });
  afterEach(() => {
    vi.useRealTimers();
    Object.defineProperty(process, 'platform', { value: platform });
  });

  it('wakes the robot when it is called, even if the line arrives in pieces', async () => {
    await new WakeWord(onWake).start();
    spawned[0]?.stdout.emit('data', 'READY\r\nWA');
    expect(onWake).not.toHaveBeenCalled();
    spawned[0]?.stdout.emit('data', 'KE\r\n');
    expect(onWake).toHaveBeenCalledOnce();
  });

  it('releases the microphone in a conversation and listens again only when nothing pauses it', async () => {
    const wake = new WakeWord(onWake);
    await wake.start();
    wake.pause('conversation', true);
    expect(spawned[0]?.kill).toHaveBeenCalled();
    spawned[0]?.stdout.emit('data', 'WAKE\r\n');
    expect(onWake).not.toHaveBeenCalled();

    wake.pause('locked', true);
    wake.pause('conversation', false);
    expect(spawned).toHaveLength(1);
    wake.pause('locked', false);
    expect(spawned).toHaveLength(2);
  });

  it('never listens once the user turned it off', async () => {
    const wake = new WakeWord(onWake);
    await wake.start();
    wake.setEnabled(false);
    expect(spawned[0]?.kill).toHaveBeenCalled();
    wake.pause('hidden', true);
    wake.pause('hidden', false);
    expect(spawned).toHaveLength(1);
  });

  it('tries again later when the helper stops by itself', async () => {
    await new WakeWord(onWake).start();
    spawned[0]?.emit('exit');
    expect(spawned).toHaveLength(1);
    vi.advanceTimersByTime(30_000);
    expect(spawned).toHaveLength(2);
  });
});
