import { Injectable, Logger } from '@nestjs/common';

export interface PendingConfirmation {
  turnId: string;
  executionId: string;
  toolName: string;
  readback: string;
  resolve: (approved: boolean) => void;
  timer: NodeJS.Timeout;
}

/** Auto-decline after this long. A hanging agent is worse than a declined tool. */
const CONFIRM_TIMEOUT_MS = 30_000;

/**
 * Holds tool calls awaiting user approval.
 *
 * The confirmation gate is a security boundary, not a UX nicety
 * (docs/architecture/08-security.md#mitigations) — so:
 *
 *  - It defaults to DECLINE. A timeout, a disconnect, or a lost socket all
 *    result in the tool not running.
 *  - Approval is an explicit `tool.confirm_reply` event carrying the execution
 *    id. It is never inferred from a substring match on "yes" in a transcript,
 *    which would make the gate defeatable by a transcription error.
 */
@Injectable()
export class ConfirmationService {
  private readonly logger = new Logger(ConfirmationService.name);
  private readonly pending = new Map<string, PendingConfirmation>();

  /**
   * Register a pending confirmation and wait for the decision.
   * Resolves `false` on timeout — never leaves the turn hanging.
   */
  request(
    turnId: string,
    executionId: string,
    toolName: string,
    readback: string,
    signal?: AbortSignal,
  ): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      const settle = (approved: boolean): void => {
        const entry = this.pending.get(executionId);
        if (!entry) return;
        clearTimeout(entry.timer);
        this.pending.delete(executionId);
        resolve(approved);
      };

      const timer = setTimeout(() => {
        this.logger.warn(
          `confirmation for ${toolName} timed out — declining by default`,
        );
        settle(false);
      }, CONFIRM_TIMEOUT_MS);

      this.pending.set(executionId, {
        turnId,
        executionId,
        toolName,
        readback,
        resolve: settle,
        timer,
      });

      // Barge-in cancels the pending tool rather than leaving it armed.
      signal?.addEventListener('abort', () => settle(false), { once: true });
    });
  }

  /** Apply a user decision. Unknown ids are ignored — a late reply to an
   *  already-timed-out confirmation must not execute anything. */
  resolve(executionId: string, approved: boolean): boolean {
    const entry = this.pending.get(executionId);
    if (!entry) {
      this.logger.warn(
        `confirm_reply for unknown/expired execution ${executionId} ignored`,
      );
      return false;
    }
    entry.resolve(approved);
    return true;
  }

  /** Decline everything pending for a turn (barge-in, session end). */
  cancelTurn(turnId: string): void {
    for (const entry of [...this.pending.values()]) {
      if (entry.turnId === turnId) entry.resolve(false);
    }
  }

  pendingFor(turnId: string): PendingConfirmation[] {
    return [...this.pending.values()].filter((p) => p.turnId === turnId);
  }
}
