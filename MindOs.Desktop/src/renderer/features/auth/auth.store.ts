/**
 * Who's signed in, as the renderer may know it: `{ signedIn, userName }`. Tokens stay in the main
 * process.
 */
import { signal } from '@preact/signals-core';
import type { AuthState } from '../../../shared/ipc-contract';

/** The current auth state. */
export const authState = signal<AuthState>({ signedIn: false });

/**
 * Load the state and follow changes.
 *
 * @param onChange - Called on every change after the first load (sign-in or sign-out).
 */
export async function trackAuth(onChange?: (state: AuthState) => void): Promise<void> {
  authState.value = await window.mindos.auth.state();
  window.mindos.auth.onChanged((state) => {
    authState.value = state;
    onChange?.(state);
  });
}
