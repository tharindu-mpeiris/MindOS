/**
 * The only place a `BrowserWindow` is created.
 *
 * Every surface (the robot overlay and both dialogs) gets the same hardened defaults: sandboxed,
 * context-isolated, no Node, no navigation, no new windows, loaded from `app://` in production.
 * Centralising it means a new surface can't forget one of them.
 */
import { join } from 'node:path';
import { BrowserWindow, shell, type BrowserWindowConstructorOptions } from 'electron';
import { API_BASE_URL, RENDERER_DEV_URL } from '../config';

/** The renderer entry points. */
export type Surface = 'robot' | 'sign-in' | 'model-config';

/** Ids of every window this app created, for IPC sender checks. */
const ownWindows = new Set<number>();

/**
 * Create a window for a surface with hardened defaults.
 *
 * @param surface - Which renderer entry to load.
 * @param options - Size, frame and other per-surface options. Security options can't be overridden.
 * @param query - Optional query parameters for the page (for example, the sign-in reason).
 * @returns The window, already loading its page.
 */
export function createSurfaceWindow(
  surface: Surface,
  options: BrowserWindowConstructorOptions,
  query: Record<string, string> = {},
): BrowserWindow {
  const window = new BrowserWindow({
    show: false,
    autoHideMenuBar: true,
    ...options,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: false,
      spellcheck: false,
      devTools: !process.env.MINDOS_DISABLE_DEVTOOLS,
    },
  });

  ownWindows.add(window.webContents.id);
  const contentsId = window.webContents.id;
  window.on('closed', () => ownWindows.delete(contentsId));

  // No surface ever navigates away or opens windows. Links to the backend's sign-in pages go to
  // the system browser (ADR-D3); everything else is dropped.
  window.webContents.on('will-navigate', (event) => {
    event.preventDefault();
  });
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith(`${API_BASE_URL}/`)) void shell.openExternal(url);
    return { action: 'deny' };
  });

  const search = new URLSearchParams(query).toString();
  const page = `${surface}.html${search ? `?${search}` : ''}`;
  if (RENDERER_DEV_URL) void window.loadURL(`${RENDERER_DEV_URL}/${page}`);
  else void window.loadURL(`app://mindos/${page}`);
  return window;
}

/** Whether an IPC message came from one of this app's own windows. */
export function isOwnWindow(webContentsId: number): boolean {
  return ownWindows.has(webContentsId);
}
