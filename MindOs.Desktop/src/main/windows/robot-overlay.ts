/**
 * The robot on the desktop. Not a window the user ever sees: a fully transparent, frameless,
 * non-focusable surface sized to the robot, hidden from the taskbar and Alt+Tab, that lets
 * clicks through everywhere except the robot's own pixels (architecture §6.6, ADR-D11).
 */
import { type BrowserWindow, screen } from 'electron';
import type { Corner } from '../../shared/desktop-protocol';
import { PUSH } from '../../shared/ipc-contract';
import {
  clampToWorkArea,
  cornerRect,
  ROBOT_SIZE,
  type Rect,
  type Size,
  surfaceFor,
} from '../platform/geometry';
import { PositionStore } from '../platform/position-store';
import { createSurfaceWindow } from './window-factory';

/** Owns the robot's surface and everything about where it is. */
export class RobotOverlay {
  private window: BrowserWindow | undefined;
  private robot: Rect = { x: 0, y: 0, ...ROBOT_SIZE };
  private bubble: Size | null = null;
  private dragOrigin: Rect | undefined;
  private readonly positions = new PositionStore();

  /** Create the surface at the remembered position (or bottom-right on first launch) and show it. */
  async create(): Promise<BrowserWindow> {
    const saved = await this.positions.load();
    const work = screen.getPrimaryDisplay().workArea;
    this.robot = saved
      ? this.clamp({ ...saved, ...ROBOT_SIZE })
      : cornerRect('bottom_right', work);

    const window = createSurfaceWindow('robot', {
      ...this.robot,
      transparent: true,
      frame: false,
      thickFrame: false,
      hasShadow: false,
      backgroundColor: '#00000000',
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      // Keeps it out of Alt+Tab and Task View on Windows.
      type: 'toolbar',
      // Never steals focus from what the user is typing in.
      focusable: false,
      alwaysOnTop: true,
    });
    window.setAlwaysOnTop(true, 'screen-saver');
    window.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    // Click-through until the pointer is over the robot itself (the renderer hit-tests it).
    window.setIgnoreMouseEvents(true, { forward: true });
    window.once('ready-to-show', () => {
      window.showInactive();
    });

    screen.on('display-removed', () => {
      this.applyBounds(this.clamp(this.robot));
    });
    screen.on('display-metrics-changed', () => {
      this.applyBounds(this.clamp(this.robot));
    });
    this.window = window;
    return window;
  }

  /** The renderer's hit test: is the pointer over the robot (or its bubble buttons)? */
  setHitTest(inside: boolean): void {
    if (!this.window) return;
    this.window.setIgnoreMouseEvents(!inside, { forward: true });
    // Focusable only while the user is interacting, so keyboard users can operate it.
    this.window.setFocusable(inside);
  }

  /** A drag started: remember where the robot was. */
  dragStart(): void {
    this.dragOrigin = this.robot;
  }

  /** The pointer moved by (dx, dy) screen pixels since the drag started. */
  dragMove(dx: number, dy: number): void {
    if (!this.dragOrigin) return;
    this.applyBounds({ ...this.dragOrigin, x: this.dragOrigin.x + dx, y: this.dragOrigin.y + dy });
  }

  /** The drag ended: keep it on screen and remember it. */
  dragEnd(): void {
    this.dragOrigin = undefined;
    this.applyBounds(this.clamp(this.robot));
    this.positions.save({ x: this.robot.x, y: this.robot.y });
  }

  /** The speech bubble opened (with its size) or closed: fit the surface to it. */
  setBubble(open: boolean, size: Size): void {
    this.bubble = open ? size : null;
    this.applyBounds(this.robot);
  }

  /** Move to a screen corner (the agent's `move_robot`). */
  moveTo(corner: Corner): void {
    this.applyBounds(cornerRect(corner, this.workAreaFor(this.robot)));
    this.positions.save({ x: this.robot.x, y: this.robot.y });
  }

  /** Hide the robot until the shortcut brings it back. */
  hide(): void {
    this.window?.hide();
  }

  /** Show or hide (the global shortcut). */
  toggle(): void {
    if (!this.window) return;
    if (this.window.isVisible()) this.window.hide();
    else this.window.showInactive();
  }

  /** The surface's window, if created. */
  get browserWindow(): BrowserWindow | undefined {
    return this.window;
  }

  private applyBounds(robot: Rect): void {
    this.robot = robot;
    if (!this.window) return;
    const { bounds, layout } = surfaceFor(robot, this.bubble, this.workAreaFor(robot));
    this.window.setBounds(bounds);
    this.window.webContents.send(PUSH.robotLayout, layout);
  }

  private clamp(robot: Rect): Rect {
    return clampToWorkArea(robot, this.workAreaFor(robot));
  }

  private workAreaFor(robot: Rect): Rect {
    return screen.getDisplayMatching(robot).workArea;
  }
}
