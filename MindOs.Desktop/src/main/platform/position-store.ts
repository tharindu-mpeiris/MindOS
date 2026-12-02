/**
 * Remembers where the user left the robot, in `userData/robot.json`.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { app } from 'electron';

/** What's stored: the robot's top-left corner and whether the first-launch hint was shown. */
export interface StoredPosition {
  readonly x: number;
  readonly y: number;
}

const SAVE_DELAY_MS = 300;

/** Loads and (debounced) saves the robot's position. */
export class PositionStore {
  private readonly file = join(app.getPath('userData'), 'robot.json');
  private timer: NodeJS.Timeout | undefined;

  /** Read the saved position, or `null` on first launch or an unreadable file. */
  async load(): Promise<StoredPosition | null> {
    try {
      const parsed: unknown = JSON.parse(await readFile(this.file, 'utf8'));
      if (
        typeof parsed === 'object' &&
        parsed !== null &&
        'x' in parsed &&
        'y' in parsed &&
        Number.isFinite(parsed.x) &&
        Number.isFinite(parsed.y)
      ) {
        return { x: Number(parsed.x), y: Number(parsed.y) };
      }
    } catch {
      // First launch, or a corrupt file: fall back to the default corner.
    }
    return null;
  }

  /** Save a position after the drag settles (debounced, so a drag isn't a disk write per frame). */
  save(position: StoredPosition): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      void writeFile(this.file, JSON.stringify(position)).catch(() => undefined);
    }, SAVE_DELAY_MS);
  }
}
