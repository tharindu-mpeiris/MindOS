/**
 * The robot's right-click menu. It replaces a tray icon, so nothing but the robot is ever on
 * screen. Every choice is forwarded to the robot's access gate, which applies the same sign-in
 * rule as voice.
 */
import { type BrowserWindow, Menu } from 'electron';
import { type AuthState, type MenuAction, PUSH } from '../../shared/ipc-contract';
import type { WakeWord } from '../platform/wake-word';

/**
 * Show the menu over the robot.
 *
 * @param robot - The robot's surface.
 * @param auth - Who's signed in, to label Sign in / Sign out.
 * @param wakeWord - Listening for the robot's name, which the user can turn off here.
 * @param onQuit - Quits the app.
 */
export function showRobotMenu(
  robot: BrowserWindow,
  auth: AuthState,
  wakeWord: WakeWord,
  onQuit: () => void,
): void {
  const forward = (action: MenuAction) => () => {
    robot.webContents.send(PUSH.robotMenuAction, action);
  };
  Menu.buildFromTemplate([
    { label: 'Talk', click: forward('talk') },
    {
      label: 'Answer to “Hi MindOS”',
      type: 'checkbox',
      checked: wakeWord.enabled,
      click: (item) => {
        wakeWord.setEnabled(item.checked);
      },
    },
    { label: 'AI & voice settings…', click: forward('open_ai_settings') },
    { type: 'separator' },
    auth.signedIn
      ? { label: `Sign out${auth.userName ? ` (${auth.userName})` : ''}`, click: forward('sign_out') }
      : { label: 'Sign in…', click: forward('open_sign_in') },
    { type: 'separator' },
    { label: 'Hide  (Ctrl+Shift+M to show)', click: forward('hide_robot') },
    { label: 'Quit MindOS', click: onQuit },
  ]).popup({ window: robot });
}
