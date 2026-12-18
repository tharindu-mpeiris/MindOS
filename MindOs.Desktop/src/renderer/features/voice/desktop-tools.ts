/**
 * What each robot action actually does on the desktop. Called only through the access gate,
 * never directly, so the sign-in rule can't be skipped.
 */
import {
  type ActionCommand,
  ACTIONS,
  type Activity,
  type CommandResult,
  type MoveTarget,
} from '../../../shared/desktop-protocol';

/** What the actions need from the page. */
export interface DesktopToolDeps {
  /** End the current conversation. */
  readonly endConversation: () => Promise<void>;
  /** Act something out, or stop (`null`). */
  readonly act: (activity: Activity | null) => void;
  /** Show a hint in the bubble (for example, how to bring the robot back). */
  readonly hint: (text: string) => void;
  readonly hiddenHint: string;
}

/**
 * Build the action performer.
 *
 * @param deps - Page callbacks.
 * @returns A function that performs one (already gated) action.
 */
export function createDesktopTools(deps: DesktopToolDeps): (command: ActionCommand) => Promise<CommandResult> {
  const done = (message: string): CommandResult => ({ ok: true, message, status: 'done' });

  return async (command) => {
    const bridge = window.mindos;
    switch (command.name) {
      case 'open_ai_settings': {
        const { opened } = await bridge.dialogs.open({ dialog: 'model-config' });
        return opened
          ? done('Opened AI settings.')
          : {
              ok: false,
              message: 'Sign-in is needed first.',
              status: 'sign_in_required',
              reason: ACTIONS.open_ai_settings.reason,
            };
      }
      case 'open_sign_in': {
        const resume = command.args?.resume;
        const reason = resume ? (ACTIONS[resume] as { reason?: string }).reason : undefined;
        await bridge.dialogs.open({ dialog: 'sign-in', ...(reason ? { reason } : {}) });
        return done('Opened the sign-in window. The user is signing in.');
      }
      case 'sign_out':
        await bridge.auth.signOut();
        return done('Signed out.');
      case 'hide_robot':
        deps.hint(deps.hiddenHint);
        // Leave the hint on screen for a moment before hiding.
        setTimeout(() => {
          bridge.robot.hide();
        }, 2500);
        return done('Hidden. Ctrl+Shift+M brings it back.');
      case 'move_robot':
        bridge.robot.move(moveTarget(command.args));
        // Answered as it sets off: a walk across the screen outlasts the agent's patience.
        return done('Walking there now.');
      case 'do_activity': {
        const activity = command.args?.activity;
        if (!activity) return { ok: false, message: 'No activity was given.' };
        deps.act(activity === 'stop' ? null : activity);
        return done(activity === 'stop' ? 'Stopped.' : 'Doing it now.');
      }
      case 'end':
        await deps.endConversation();
        return done('Ended the conversation.');
    }
  };
}

/** Where a `move_robot` command points. With no destination at all, home: bottom right. */
function moveTarget(args: ActionCommand['args']): MoveTarget {
  const { corner, place = corner, x, y, direction } = args ?? {};
  if (place) return { place };
  if (direction) return { direction };
  if (x !== undefined || y !== undefined) return { ...(x !== undefined ? { x } : {}), ...(y !== undefined ? { y } : {}) };
  return { place: 'bottom_right' };
}
