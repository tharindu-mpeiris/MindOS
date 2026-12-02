import { describe, expect, it } from 'vitest';
import {
  clampToWorkArea,
  cornerRect,
  EDGE_MARGIN,
  ROBOT_SIZE,
  surfaceFor,
} from '../../src/main/platform/geometry';

const work = { x: 0, y: 0, width: 1920, height: 1032 };
const second = { x: 1920, y: 0, width: 1280, height: 984 };

describe('robot geometry', () => {
  it('starts bottom-right, clear of the taskbar', () => {
    expect(cornerRect('bottom_right', work)).toEqual({
      x: 1920 - ROBOT_SIZE.width - EDGE_MARGIN,
      y: 1032 - ROBOT_SIZE.height - EDGE_MARGIN,
      ...ROBOT_SIZE,
    });
  });

  it('keeps the robot fully on screen, on any monitor', () => {
    expect(clampToWorkArea({ x: -500, y: 5000, ...ROBOT_SIZE }, work)).toEqual({
      x: 0,
      y: 1032 - ROBOT_SIZE.height,
      ...ROBOT_SIZE,
    });
    expect(clampToWorkArea({ x: 3300, y: 10, ...ROBOT_SIZE }, second).x).toBe(1920 + 1280 - ROBOT_SIZE.width);
  });

  it('is exactly the robot when no bubble shows', () => {
    const robot = cornerRect('bottom_right', work);
    expect(surfaceFor(robot, null, work).bounds).toEqual(robot);
  });

  it('grows up and left from the bottom-right corner, without moving the robot', () => {
    const robot = cornerRect('bottom_right', work);
    const { bounds, layout } = surfaceFor(robot, { width: 280, height: 90 }, work);
    expect(layout.anchor).toBe('bottom-right');
    expect(bounds.x + bounds.width).toBe(robot.x + robot.width);
    expect(bounds.y + bounds.height).toBe(robot.y + robot.height);
  });

  it('grows down and right from the top-left corner', () => {
    const robot = cornerRect('top_left', work);
    const { bounds, layout } = surfaceFor(robot, { width: 280, height: 90 }, work);
    expect(layout.anchor).toBe('top-left');
    expect(bounds.x).toBe(robot.x);
    expect(bounds.y).toBe(robot.y);
  });
});
