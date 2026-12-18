import { describe, expect, it } from 'vitest';
import {
  approach,
  GESTURE_COUNT,
  type Joints,
  lookPose,
  plantedLeg,
  SHIN,
  talkingPose,
  THIGH,
  WAVE_GESTURE,
  walkStep,
} from '../../src/renderer/design-system/foundations/robot-rig';

/** Where a limb ends, relative to its upper joint, as SVG's clockwise rotation puts it. */
function tip({ upper, lower }: Joints): { x: number; y: number } {
  const a = (upper * Math.PI) / 180;
  const b = ((upper + lower) * Math.PI) / 180;
  return { x: -THIGH * Math.sin(a) - SHIN * Math.sin(b), y: THIGH * Math.cos(a) + SHIN * Math.cos(b) };
}

describe('robot rig', () => {
  it('keeps both feet planted while the body sways and sinks', () => {
    for (const [sway, dip] of [[0, 0], [2.4, 0.6], [-2.4, 1.4]] as const) {
      for (const [foot, side] of [[62, -1], [78, 1]] as const) {
        const end = tip(plantedLeg(foot + sway, foot, dip, side));
        expect(foot + sway + end.x).toBeCloseTo(foot, 0);
        expect(dip + end.y).toBeCloseTo(THIGH + SHIN - 0.05, 0);
      }
    }
  });

  it('bends each knee outwards', () => {
    expect(plantedLeg(62, 62, 2, -1).upper).toBeGreaterThan(0);
    expect(plantedLeg(78, 78, 2, 1).upper).toBeLessThan(0);
  });

  it('always walks with a foot on the ground and never through it', () => {
    for (let phase = 0; phase < 2 * Math.PI; phase += 0.1) {
      const step = walkStep(phase);
      const feet = [step.nearLeg, step.farLeg].map((leg) => tip(leg).y + step.rise);
      expect(Math.max(...feet)).toBeCloseTo(THIGH + SHIN, 5);
    }
  });

  it('settles on the target pose', () => {
    let pose = lookPose('idle');
    const target = lookPose('error');
    let settled = false;
    for (let i = 0; i < 100 && !settled; i += 1) ({ pose, settled } = approach(pose, target, 1 / 30));
    expect(settled).toBe(true);
    expect(pose).toEqual(target);
  });

  it('gives every gesture finite joints, and moves hands only with the voice', () => {
    for (let gesture = WAVE_GESTURE; gesture < GESTURE_COUNT; gesture += 1) {
      expect(Object.values(talkingPose(gesture, 1, 1)).every(Number.isFinite)).toBe(true);
    }
    expect(talkingPose(0, 1, 0).leftElbow).toBe(talkingPose(0, 2, 0).leftElbow);
    expect(talkingPose(0, 1, 1).leftElbow).not.toBe(talkingPose(0, 2, 1).leftElbow);
  });
});
