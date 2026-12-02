/**
 * The access gate: every robot action goes through here, from voice, the right-click menu or
 * the keyboard (architecture §6.8, ADR-D12).
 *
 * Signed in → run the action. Not signed in and the action needs it → don't run it, remember it,
 * and answer `sign_in_required` with the reason. After sign-in, {@link AccessGate.resume} runs it.
 */
import {
  type ActionCommand,
  ACTIONS,
  type CommandResult,
} from '../../../shared/desktop-protocol';
import type { PendingIntent } from './pending-intent';

/** What the gate needs from the page. */
export interface GateDeps {
  /** Whether the user is signed in right now. */
  readonly isSignedIn: () => boolean;
  /** Actually perform an action (open a dialog, move the robot...). */
  readonly perform: (command: ActionCommand) => Promise<CommandResult>;
  /** Where blocked actions wait for sign-in. */
  readonly intents: PendingIntent;
}

/** Runs actions, or asks for sign-in first. */
export class AccessGate {
  constructor(private readonly deps: GateDeps) {}

  /**
   * Request an action.
   *
   * @param command - The action and its arguments.
   * @returns The action's result, or `sign_in_required` with the reason.
   */
  async request(command: ActionCommand): Promise<CommandResult> {
    const policy = ACTIONS[command.name];
    if (policy.access === 'signedIn' && !this.deps.isSignedIn()) {
      this.deps.intents.set(command);
      return {
        ok: false,
        message: 'Sign-in is needed first.',
        status: 'sign_in_required',
        reason: policy.reason,
      };
    }
    if (command.name === 'open_sign_in' && command.args?.resume) {
      // The user agreed to sign in for a specific action: make sure that's what resumes.
      this.deps.intents.set({ kind: 'action', name: command.args.resume });
    }
    return this.deps.perform(command);
  }

  /**
   * After sign-in, carry on with the blocked action, if one is waiting.
   *
   * @returns The result, or `undefined` when nothing was waiting.
   */
  async resume(): Promise<CommandResult | undefined> {
    const command = this.deps.intents.take();
    return command ? this.request(command) : undefined;
  }

  /** The user declined, or sign-in was cancelled: forget the blocked action. */
  forget(): void {
    this.deps.intents.clear();
  }
}
