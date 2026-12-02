/**
 * A stable, random id for this installation, in `userData/device.json`.
 *
 * Guest conversations are tied to it: only the device that started a guest conversation can
 * end it or claim it after signing in. It identifies the install, not the person.
 */
import { randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { app } from 'electron';

let cached: string | undefined;

/** Return this installation's device id, creating it on first use. */
export async function deviceId(): Promise<string> {
  if (cached) return cached;
  const file = join(app.getPath('userData'), 'device.json');
  try {
    const stored: unknown = JSON.parse(await readFile(file, 'utf8'));
    if (typeof stored === 'object' && stored !== null && 'id' in stored && typeof stored.id === 'string' && /^[A-Za-z0-9-]{8,64}$/.test(stored.id)) {
      cached = stored.id;
      return cached;
    }
  } catch {
    // First launch.
  }
  cached = randomUUID();
  await writeFile(file, JSON.stringify({ id: cached }));
  return cached;
}
