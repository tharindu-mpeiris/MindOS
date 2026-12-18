/**
 * Every IPC handler, in one place. Each one checks that the sender is one of this app's windows
 * and validates its payload with the shared schemas before acting.
 */
import { BrowserWindow, ipcMain, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron';
import type { z } from 'zod';
import {
  apiRequestSchema,
  authStartSchema,
  bubbleSchema,
  dialogOpenSchema,
  dragMoveSchema,
  hitTestSchema,
  INVOKE,
  conversationSchema,
  moveSchema,
  PUSH,
  SEND,
} from '../../shared/ipc-contract';
import type { ApiProxy } from '../api/api-proxy';
import type { AuthSession } from '../auth/auth-session';
import { showRobotMenu } from '../menu/robot-menu';
import { deviceId } from '../platform/device-id';
import type { Dialogs } from '../windows/dialogs';
import type { WakeWord } from '../platform/wake-word';
import type { RobotOverlay } from '../windows/robot-overlay';
import { isOwnWindow } from '../windows/window-factory';

/** What the handlers act on. */
export interface HandlerDeps {
  readonly robot: RobotOverlay;
  readonly dialogs: Dialogs;
  readonly auth: AuthSession;
  readonly api: ApiProxy;
  readonly wakeWord: WakeWord;
  readonly quit: () => void;
}

/** Parse a payload or throw; an invalid payload from our own renderer is a bug, not a user error. */
function parse<T>(schema: z.ZodType<T>, payload: unknown): T {
  return schema.parse(payload);
}

function trusted(event: IpcMainEvent | IpcMainInvokeEvent): boolean {
  return isOwnWindow(event.sender.id);
}

/** Send a push message to every window. */
export function broadcast(channel: string, payload?: unknown): void {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) window.webContents.send(channel, payload);
  }
}

/** Register every handler. */
export function registerHandlers({ robot, dialogs, auth, api, wakeWord, quit }: HandlerDeps): void {
  const handle = (channel: string, fn: (event: IpcMainInvokeEvent, payload: unknown) => unknown) => {
    ipcMain.handle(channel, (event, payload: unknown) => {
      if (!trusted(event)) throw new Error('Unknown sender.');
      return fn(event, payload);
    });
  };
  const on = (channel: string, fn: (event: IpcMainEvent, payload: unknown) => void) => {
    ipcMain.on(channel, (event, payload: unknown) => {
      if (trusted(event)) fn(event, payload);
    });
  };

  // ── Backend, auth, device ─────────────────────────────────────────────────
  handle(INVOKE.apiRequest, (_e, payload) => api.request(parse(apiRequestSchema, payload)));
  handle(INVOKE.deviceId, () => deviceId());
  handle(INVOKE.authState, () => auth.state);
  handle(INVOKE.authStart, (_e, payload) => auth.startSignIn(parse(authStartSchema, payload).provider));
  handle(INVOKE.authCancel, () => {
    auth.cancel();
  });
  handle(INVOKE.authSignOut, () => auth.signOut());

  // ── Dialogs ───────────────────────────────────────────────────────────────
  handle(INVOKE.dialogOpen, (_e, payload) => {
    const request = parse(dialogOpenSchema, payload);
    // Second layer of the sign-in rule: whatever a renderer asks, settings need a session.
    if (request.dialog === 'model-config' && !auth.state.signedIn) return { opened: false };
    dialogs.show(request.dialog, request.reason);
    return { opened: true };
  });
  on(SEND.dialogClose, (event) => {
    dialogs.closeByContents(event.sender.id);
  });
  on(SEND.configSaved, () => {
    broadcast(PUSH.configSaved);
  });

  // ── Robot ─────────────────────────────────────────────────────────────────
  on(SEND.robotDragStart, () => {
    robot.dragStart();
  });
  on(SEND.robotDragMove, (_e, payload) => {
    const { dx, dy } = parse(dragMoveSchema, payload);
    robot.dragMove(dx, dy);
  });
  on(SEND.robotDragEnd, () => {
    robot.dragEnd();
  });
  on(SEND.robotHitTest, (_e, payload) => {
    robot.setHitTest(parse(hitTestSchema, payload).inside);
  });
  on(SEND.robotBubble, (_e, payload) => {
    const { open, width, height } = parse(bubbleSchema, payload);
    robot.setBubble(open, { width, height });
  });
  on(SEND.robotMenu, () => {
    const window = robot.browserWindow;
    if (window) showRobotMenu(window, auth.state, wakeWord, quit);
  });
  on(SEND.robotHide, () => {
    robot.hide();
  });
  on(SEND.robotConversation, (_e, payload) => {
    wakeWord.pause('conversation', parse(conversationSchema, payload).active);
  });
  on(SEND.robotMove, (_e, payload) => {
    robot.moveTo(parse(moveSchema, payload));
  });

  // ── Auth events → every window ────────────────────────────────────────────
  auth.on('changed', (state) => {
    broadcast(PUSH.authChanged, state);
  });
  auth.on('sign-in-ended', (ended) => {
    broadcast(PUSH.authSignInEnded, ended);
    if (ended.outcome === 'signed-in') dialogs.close('sign-in');
  });
}
