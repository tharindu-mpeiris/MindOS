/**
 * Keeps the refresh token on disk, encrypted with Electron's `safeStorage` (DPAPI on Windows,
 * bound to the signed-in Windows user). The access token is never written anywhere.
 */
import { readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { app, safeStorage } from 'electron';

const file = (): string => join(app.getPath('userData'), 'session.bin');

/** Read the stored refresh token, or `null` when there isn't one (or it can't be decrypted). */
export async function loadRefreshToken(): Promise<string | null> {
  if (!(await safeStorage.isAsyncEncryptionAvailable())) return null;
  try {
    const { result, shouldReEncrypt } = await safeStorage.decryptStringAsync(await readFile(file()));
    // The OS rotated its key: store the token again under the new one.
    if (shouldReEncrypt) await saveRefreshToken(result);
    return result;
  } catch {
    return null;
  }
}

/**
 * Store the refresh token.
 *
 * Without OS encryption the token isn't written at all: the user signs in again next launch,
 * which is better than a plaintext token on disk.
 */
export async function saveRefreshToken(token: string): Promise<void> {
  if (!(await safeStorage.isAsyncEncryptionAvailable())) return;
  await writeFile(file(), await safeStorage.encryptStringAsync(token));
}

/** Forget the stored refresh token. */
export async function clearRefreshToken(): Promise<void> {
  await rm(file(), { force: true });
}
