/**
 * The MindOS desktop app's main process: lifecycle, the `mindos://` protocol, the global
 * shortcut, microphone permission, and wiring.
 */
import { resolve } from 'node:path';
import { app, globalShortcut, powerMonitor, session } from 'electron';
import { ApiProxy } from './api/api-proxy';
import { AuthSession } from './auth/auth-session';
import { IS_DEV, PROTOCOL, RENDERER_DEV_URL } from './config';
import { registerHandlers } from './ipc/register-handlers';
import { WakeWord } from './platform/wake-word';
import { PUSH } from '../shared/ipc-contract';
import { registerAppScheme, serveRenderer } from './windows/app-protocol';
import { Dialogs } from './windows/dialogs';
import { RobotOverlay } from './windows/robot-overlay';

/** Global shortcut that shows or hides the robot. */
const TOGGLE_SHORTCUT = 'CommandOrControl+Shift+M';

// One instance only: a second launch (or a deep link) goes to the running app.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  registerAppScheme();
  void start();
}

async function start(): Promise<void> {
  const auth = new AuthSession();
  const robot = new RobotOverlay();
  const dialogs = new Dialogs();
  const wakeWord = new WakeWord(() => {
    robot.browserWindow?.webContents.send(PUSH.robotWake);
  });
  const quit = (): void => {
    app.quit();
  };

  // `mindos://` deep links: registered for this executable. In development the script path must
  // be passed too, or Windows would launch a bare Electron.
  if (IS_DEV && process.defaultApp) {
    app.setAsDefaultProtocolClient(PROTOCOL, process.execPath, [resolve(process.argv[1] ?? '.')]);
  } else {
    app.setAsDefaultProtocolClient(PROTOCOL);
  }
  const deepLinkIn = (argv: readonly string[]): string | undefined =>
    argv.find((arg) => arg.startsWith(`${PROTOCOL}://`));
  app.on('second-instance', (_event, argv) => {
    const link = deepLinkIn(argv);
    if (link) void auth.handleDeepLink(link);
  });

  await app.whenReady();
  if (!RENDERER_DEV_URL) serveRenderer();

  // The microphone is the only permission any surface gets, and only for our own pages.
  session.defaultSession.setPermissionRequestHandler((contents, permission, callback) => {
    const url = contents.getURL();
    const ours = url.startsWith('app://mindos/') || (RENDERER_DEV_URL ? url.startsWith(RENDERER_DEV_URL) : false);
    callback(ours && permission === 'media');
  });

  registerHandlers({ robot, dialogs, auth, api: new ApiProxy(auth), wakeWord, quit });
  await auth.restore();
  const overlay = await robot.create();

  // Listening for its name stops whenever nobody could expect the robot to answer.
  overlay.on('hide', () => {
    wakeWord.pause('hidden', true);
  });
  overlay.on('show', () => {
    wakeWord.pause('hidden', false);
  });
  powerMonitor.on('lock-screen', () => {
    wakeWord.pause('locked', true);
  });
  powerMonitor.on('unlock-screen', () => {
    wakeWord.pause('locked', false);
  });
  app.on('will-quit', () => {
    wakeWord.stop();
  });
  await wakeWord.start();

  globalShortcut.register(TOGGLE_SHORTCUT, () => {
    robot.toggle();
  });

  const launchLink = deepLinkIn(process.argv);
  if (launchLink) void auth.handleDeepLink(launchLink);
}

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
});

// Closing a dialog never quits: the robot stays. Quit is in the robot's menu.
app.on('window-all-closed', () => {
  // Intentionally empty.
});
