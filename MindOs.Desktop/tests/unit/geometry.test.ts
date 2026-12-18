import { describe, expect, it } from 'vitest';
import {
  clampToWorkArea,
  cornerRect,
  destination,
  EDGE_MARGIN,
  planWalk,
  ROBOT_SIZE,
  surfaceFor,
  walkedTo,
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

describe('walking', () => {
  const home = cornerRect('bottom_right', work);
  const nowhere = { x: 0, y: 0 };

  it('finds corners, the centre and any point in between', () => {
    expect(destination({ place: 'top_left' }, home, work, nowhere)).toEqual(cornerRect('top_left', work));
    expect(destination({ place: 'center' }, home, work, nowhere)).toMatchObject({ x: 890, y: 436 });
    expect(destination({ x: 0, y: 100 }, home, work, nowhere)).toEqual(cornerRect('bottom_left', work));
  });

  it('keeps the axis that was not mentioned', () => {
    expect(destination({ x: 0 }, home, work, nowhere)).toMatchObject({ x: EDGE_MARGIN, y: home.y });
  });

  it('takes a short walk in a direction, and stops at the edge', () => {
    expect(destination({ direction: 'left' }, home, work, nowhere)).toMatchObject({ x: home.x - 384, y: home.y });
    expect(destination({ direction: 'right' }, home, work, nowhere).x).toBe(1920 - ROBOT_SIZE.width);
  });

  it('comes beside the pointer, never under it, even in a corner', () => {
    for (const cursor of [{ x: 5, y: 5 }, { x: 1915, y: 1000 }, { x: 900, y: 500 }]) {
      const to = destination({ place: 'cursor' }, home, work, cursor);
      expect(clampToWorkArea(to, work)).toEqual(to);
      expect(cursor.x < to.x || cursor.x > to.x + to.width).toBe(true);
    }
  });

  it('walks a straight line at a steady pace and lands exactly', () => {
    const to = cornerRect('bottom_left', work);
    const plan = planWalk(home, to);
    if (!plan) throw new Error('There is a way to go.');
    expect(plan.facing).toBe('left');
    expect(plan.seconds).toBeLessThanOrEqual(7);
    expect(walkedTo(plan, 0)).toEqual(home);
    expect(walkedTo(plan, plan.seconds / 2).x).toBe(Math.round((home.x + to.x) / 2));
    expect(walkedTo(plan, plan.seconds + 1)).toEqual(to);
  });

  it('does not set off when it is already there', () => {
    expect(planWalk(home, home)).toBeNull();
  });
});
