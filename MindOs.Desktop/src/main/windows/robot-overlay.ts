/**
 * The robot on the desktop. Not a window the user ever sees: a fully transparent, frameless,
 * non-focusable surface sized to the robot, hidden from the taskbar and Alt+Tab, that lets
 * clicks through everywhere except the robot's own pixels (architecture §6.6, ADR-D11).
 */
import { type BrowserWindow, screen, systemPreferences } from 'electron';
import type { MoveTarget } from '../../shared/desktop-protocol';
import { PUSH, type RobotLayout } from '../../shared/ipc-contract';
import {
  clampToWorkArea,
  cornerRect,
  destination,
  planWalk,
  ROBOT_SIZE,
  type Rect,
  type Size,
  surfaceFor,
  walkedTo,
} from '../platform/geometry';
import { PositionStore } from '../platform/position-store';
import { createSurfaceWindow } from './window-factory';

/** Time between steps of a walk: about one per frame at 60 Hz. */
const WALK_TICK_MS = 16;

/** Owns the robot's surface and everything about where it is. */
export class RobotOverlay {
  private window: BrowserWindow | undefined;
  private robot: Rect = { x: 0, y: 0, ...ROBOT_SIZE };
  private bubble: Size | null = null;
  private dragOrigin: Rect | undefined;
  private walkTimer: NodeJS.Timeout | undefined;
  private anchor: RobotLayout['anchor'] | undefined;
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

    window.on('closed', () => {
      this.stopWalking();
      this.window = undefined;
    });

    screen.on('display-removed', () => {
      this.stopWalking();
      this.applyBounds(this.clamp(this.robot));
    });
    screen.on('display-metrics-changed', () => {
      this.stopWalking();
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
    this.stopWalking();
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
    this.anchor = undefined;
    this.applyBounds(this.robot);
  }

  /** Walk somewhere on the screen (the agent's `move_robot`). A new command replaces the walk. */
  moveTo(target: MoveTarget): void {
    this.stopWalking();
    // The user is holding it: their hand wins.
    if (this.dragOrigin) return;
    const cursor = screen.getCursorScreenPoint();
    const work =
      target.place === 'cursor' ? screen.getDisplayNearestPoint(cursor).workArea : this.workAreaFor(this.robot);
    const to = destination(target, this.robot, work, cursor);
    // Saved up front, so quitting mid-walk still brings it back where it was sent.
    this.positions.save({ x: to.x, y: to.y });

    const plan = planWalk(this.robot, to);
    const visible = this.window?.isVisible() ?? false;
    if (!plan || !visible || systemPreferences.getAnimationSettings().prefersReducedMotion) {
      this.applyBounds(to);
      return;
    }
    this.window?.webContents.send(PUSH.robotWalk, { facing: plan.facing, speed: plan.speed });
    // It's leaving the pointer behind; the next mouse move hit-tests afresh.
    this.setHitTest(false);
    const started = performance.now();
    this.walkTimer = setInterval(() => {
      const elapsed = (performance.now() - started) / 1000;
      this.applyBounds(walkedTo(plan, elapsed));
      if (elapsed >= plan.seconds) this.stopWalking();
    }, WALK_TICK_MS);
  }

  /** Hide the robot until the shortcut brings it back. */
  hide(): void {
    this.stopWalking();
    this.window?.hide();
  }

  /** Show or hide (the global shortcut). */
  toggle(): void {
    if (!this.window) return;
    if (this.window.isVisible()) this.hide();
    else this.window.showInactive();
  }

  /** The surface's window, if created. */
  get browserWindow(): BrowserWindow | undefined {
    return this.window;
  }

  /** Stand still where it is. Does nothing unless it's walking. */
  private stopWalking(): void {
    if (!this.walkTimer) return;
    clearInterval(this.walkTimer);
    this.walkTimer = undefined;
    this.positions.save({ x: this.robot.x, y: this.robot.y });
    if (this.window && !this.window.isDestroyed()) this.window.webContents.send(PUSH.robotWalk, null);
  }

  private applyBounds(robot: Rect): void {
    this.robot = robot;
    if (!this.window) return;
    const { bounds, layout } = surfaceFor(robot, this.bubble, this.workAreaFor(robot));
    this.window.setBounds(bounds);
    // Walking and dragging set the bounds many times a second; the page only needs news.
    if (layout.anchor === this.anchor) return;
    this.anchor = layout.anchor;
    this.window.webContents.send(PUSH.robotLayout, layout);
  }

  private clamp(robot: Rect): Rect {
    return clampToWorkArea(robot, this.workAreaFor(robot));
  }

  private workAreaFor(robot: Rect): Rect {
    return screen.getDisplayMatching(robot).workArea;
  }
}
