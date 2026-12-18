/**
 * Pure geometry for the robot overlay: where it sits, how it stays on screen, and how its
 * invisible surface grows to fit the speech bubble. No Electron imports, so it's unit-tested.
 */
import type { Corner, MoveTarget, Place } from '../../shared/desktop-protocol';
import type { RobotLayout } from '../../shared/ipc-contract';

/** A rectangle in screen coordinates (DIPs). */
export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** A width and height. */
export interface Size {
  readonly width: number;
  readonly height: number;
}

/** The robot's own footprint: the surface is exactly this when no bubble shows. */
export const ROBOT_SIZE: Size = { width: 140, height: 160 };

/** Distance kept from the screen edges and the taskbar. */
export const EDGE_MARGIN = 24;

/**
 * Keep a rectangle fully inside a work area (the screen minus the taskbar).
 *
 * @param rect - The rectangle to clamp.
 * @param work - The display's work area.
 * @returns The rectangle moved (never resized) to be fully visible.
 */
export function clampToWorkArea(rect: Rect, work: Rect): Rect {
  const x = Math.min(Math.max(rect.x, work.x), work.x + work.width - rect.width);
  const y = Math.min(Math.max(rect.y, work.y), work.y + work.height - rect.height);
  return { ...rect, x: Math.round(x), y: Math.round(y) };
}

/**
 * Where the robot sits in a corner of a work area.
 *
 * @param corner - The corner.
 * @param work - The display's work area.
 * @param size - The robot's size.
 * @returns The robot's rectangle, `EDGE_MARGIN` away from both edges.
 */
export function cornerRect(corner: Corner, work: Rect, size: Size = ROBOT_SIZE): Rect {
  const left = corner.endsWith('left');
  const top = corner.startsWith('top');
  return {
    x: left ? work.x + EDGE_MARGIN : work.x + work.width - size.width - EDGE_MARGIN,
    y: top ? work.y + EDGE_MARGIN : work.y + work.height - size.height - EDGE_MARGIN,
    ...size,
  };
}

/** A point in screen coordinates. */
export interface Point {
  readonly x: number;
  readonly y: number;
}

/** A short walk covers this share of the work area. */
const STROLL = 0.2;

/** Places that aren't a corner, as percentages across and down the screen. */
const SPOTS: Record<Exclude<Place, Corner | 'cursor'>, Point> = {
  top: { x: 50, y: 0 },
  bottom: { x: 50, y: 100 },
  left: { x: 0, y: 50 },
  right: { x: 100, y: 50 },
  center: { x: 50, y: 50 },
};

/**
 * Where a move command takes the robot.
 *
 * @param target - Where to go.
 * @param robot - Where it is now; an axis the target doesn't mention stays as it is.
 * @param work - The work area to walk in.
 * @param cursor - The mouse pointer, for "come here".
 * @returns The destination, always fully inside the work area.
 */
export function destination(target: MoveTarget, robot: Rect, work: Rect, cursor: Point): Rect {
  const { place, direction } = target;
  if (place === 'cursor') {
    // Beside the pointer on its roomier side, never under it: that would cover what's pointed at.
    const onLeft = cursor.x > work.x + work.width / 2;
    const x = onLeft ? cursor.x - robot.width - EDGE_MARGIN : cursor.x + EDGE_MARGIN;
    return clampToWorkArea({ ...robot, x, y: cursor.y - robot.height / 2 }, work);
  }
  if (place && place in SPOTS) return spot(SPOTS[place as keyof typeof SPOTS], robot, work);
  if (place) return cornerRect(place as Corner, work);
  if (direction) {
    const dx = { left: -1, right: 1, up: 0, down: 0 }[direction] * work.width * STROLL;
    const dy = { left: 0, right: 0, up: -1, down: 1 }[direction] * work.height * STROLL;
    return clampToWorkArea({ ...robot, x: robot.x + dx, y: robot.y + dy }, work);
  }
  return spot(target, robot, work);
}

/** A point in percent, inside the edge margins. */
function spot({ x, y }: Pick<MoveTarget, 'x' | 'y'>, robot: Rect, work: Rect): Rect {
  const along = (percent: number, start: number, length: number, size: number): number =>
    start + EDGE_MARGIN + ((length - size - 2 * EDGE_MARGIN) * percent) / 100;
  return clampToWorkArea(
    {
      ...robot,
      x: x === undefined ? robot.x : along(x, work.x, work.width, robot.width),
      y: y === undefined ? robot.y : along(y, work.y, work.height, robot.height),
    },
    work,
  );
}

/** A comfortable walking pace, in pixels per second. */
const WALK_SPEED = 170;
/** A long way is walked faster, so no walk takes longer than this. */
const LONGEST_WALK_SECONDS = 7;

/** A walk in a straight line. */
export interface WalkPlan {
  readonly from: Rect;
  readonly to: Rect;
  readonly seconds: number;
  readonly speed: number;
  readonly facing: 'left' | 'right';
}

/**
 * Plan a walk.
 *
 * @param from - Where the robot is.
 * @param to - Where it's going.
 * @returns The plan, or `null` when it's already there.
 */
export function planWalk(from: Rect, to: Rect): WalkPlan | null {
  const distance = Math.hypot(to.x - from.x, to.y - from.y);
  if (distance < 1) return null;
  const speed = Math.max(WALK_SPEED, distance / LONGEST_WALK_SECONDS);
  return { from, to, speed, seconds: distance / speed, facing: to.x < from.x ? 'left' : 'right' };
}

/**
 * Where the robot is along a walk.
 *
 * @param plan - The walk.
 * @param elapsed - Seconds since it set off.
 * @returns Its rectangle, in whole pixels; exactly the destination once the time is up.
 */
export function walkedTo({ from, to, seconds }: WalkPlan, elapsed: number): Rect {
  const share = Math.min(1, Math.max(0, elapsed / seconds));
  return {
    ...to,
    x: Math.round(from.x + (to.x - from.x) * share),
    y: Math.round(from.y + (to.y - from.y) * share),
  };
}

/**
 * The surface's bounds for a given robot position and (optional) speech bubble.
 *
 * With no bubble the surface is exactly the robot. With one, it grows towards the screen's
 * open side: upwards unless the robot is near the top, and towards the centre horizontally.
 * The robot never moves; the returned `anchor` tells the renderer which corner of the surface
 * it occupies.
 *
 * @param robot - The robot's rectangle on screen.
 * @param bubble - The bubble's size, or `null` when hidden.
 * @param work - The work area of the robot's display.
 * @returns The surface bounds and the robot's anchor inside them.
 */
export function surfaceFor(
  robot: Rect,
  bubble: Size | null,
  work: Rect,
): { bounds: Rect; layout: RobotLayout } {
  if (!bubble || bubble.width === 0 || bubble.height === 0) {
    return { bounds: robot, layout: { anchor: 'bottom-right' } };
  }
  const growUp = robot.y - bubble.height >= work.y;
  const growLeft = robot.x + robot.width / 2 > work.x + work.width / 2;
  const width = Math.max(robot.width, bubble.width);
  const height = robot.height + bubble.height;
  const bounds = {
    x: growLeft ? robot.x + robot.width - width : robot.x,
    y: growUp ? robot.y - bubble.height : robot.y,
    width,
    height,
  };
  const vertical = growUp ? 'bottom' : 'top';
  const horizontal = growLeft ? 'right' : 'left';
  return { bounds, layout: { anchor: `${vertical}-${horizontal}` } };
}
