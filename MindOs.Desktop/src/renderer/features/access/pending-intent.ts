/**
 * Remembers the one action that was blocked by sign-in, so it can carry on afterwards.
 */
import type { ActionCommand } from '../../../shared/desktop-protocol';

/** How long a blocked action waits for sign-in before it's forgotten. */
export const INTENT_TTL_MS = 5 * 60_000;

/**
 * A single pending action with an expiry. Only the most recent request is kept: if the user
 * asks for something else, that's what happens after sign-in.
 */
export class PendingIntent {
  private intent: { readonly command: ActionCommand; readonly expiresAt: number } | undefined;

  /**
   * @param now - Time source, injectable for tests.
   */
  constructor(private readonly now: () => number = Date.now) {}

  /** Remember an action to resume after sign-in. */
  set(command: ActionCommand): void {
    this.intent = { command, expiresAt: this.now() + INTENT_TTL_MS };
  }

  /** Take the pending action (once), if it hasn't expired. */
  take(): ActionCommand | undefined {
    const intent = this.intent;
    this.intent = undefined;
    return intent && intent.expiresAt > this.now() ? intent.command : undefined;
  }

  /** Forget it (the user declined or cancelled sign-in). */
  clear(): void {
    this.intent = undefined;
  }

  /** Whether an unexpired action is waiting. */
  get waiting(): boolean {
    return this.intent !== undefined && this.intent.expiresAt > this.now();
  }
}
