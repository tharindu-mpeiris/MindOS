/**
 * The two on-demand dialogs: sign-in and model configuration.
 *
 * One of each at most. Opening one that's already open just focuses it. Both close themselves
 * when their task is done, leaving only the robot on the desktop.
 */
import type { BrowserWindow } from 'electron';
import { createSurfaceWindow, type Surface } from './window-factory';

type DialogSurface = Exclude<Surface, 'robot'>;

const SIZES: Record<DialogSurface, { width: number; height: number; title: string }> = {
  'sign-in': { width: 420, height: 520, title: 'Sign in to MindOS' },
  'model-config': { width: 480, height: 600, title: 'MindOS AI settings' },
};

/** Opens, tracks and closes the dialogs. */
export class Dialogs {
  private readonly open = new Map<DialogSurface, BrowserWindow>();

  /**
   * Open (or focus) a dialog.
   *
   * @param surface - Which dialog.
   * @param reason - For sign-in: why it's needed, shown as the heading ("change AI settings").
   */
  show(surface: DialogSurface, reason?: string): void {
    const existing = this.open.get(surface);
    if (existing && !existing.isDestroyed()) {
      existing.show();
      existing.focus();
      return;
    }
    const { width, height, title } = SIZES[surface];
    const window = createSurfaceWindow(
      surface,
      {
        width,
        height,
        title,
        resizable: false,
        maximizable: false,
        minimizable: false,
        fullscreenable: false,
        center: true,
        backgroundColor: '#f3f3f3',
      },
      reason ? { reason } : {},
    );
    window.once('ready-to-show', () => {
      window.show();
      window.focus();
    });
    window.on('closed', () => this.open.delete(surface));
    this.open.set(surface, window);
  }

  /** Close a dialog if it's open. */
  close(surface: DialogSurface): void {
    this.open.get(surface)?.close();
  }

  /** Close whichever dialog owns these web contents. */
  closeByContents(webContentsId: number): void {
    for (const window of this.open.values()) {
      if (window.webContents.id === webContentsId) window.close();
    }
  }

  /** Every open dialog, for broadcasts. */
  all(): BrowserWindow[] {
    return [...this.open.values()].filter((window) => !window.isDestroyed());
  }
}
