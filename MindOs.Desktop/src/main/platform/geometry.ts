/**
 * Pure geometry for the robot overlay: where it sits, how it stays on screen, and how its
 * invisible surface grows to fit the speech bubble. No Electron imports, so it's unit-tested.
 */
import type { Corner } from '../../shared/desktop-protocol';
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
