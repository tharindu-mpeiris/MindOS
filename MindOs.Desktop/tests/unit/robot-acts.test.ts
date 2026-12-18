import { describe, expect, it } from 'vitest';
import { actPose, ACTS } from '../../src/renderer/design-system/foundations/robot-acts';
import { approach, bodyTransform, REST } from '../../src/renderer/design-system/foundations/robot-rig';

/** Where a body transform puts a point of the drawing. */
function place(transform: string, x: number, y: number): { x: number; y: number } {
  const numbers = (transform.match(/-?[\d.]+(?:e-?\d+)?/g) ?? []).map(Number);
  const [tx = 0, ty = 0, sx = 0, sy = 0, bx = 0, by = 0, angle = 0, cx = 0, cy = 0] = numbers;
  const a = (angle * Math.PI) / 180;
  const px = cx + (x - cx) * Math.cos(a) - (y - cy) * Math.sin(a);
  const py = cy + (x - cx) * Math.sin(a) + (y - cy) * Math.cos(a);
  return { x: tx + sx * (px + bx), y: ty + sy * (py + by) };
}

describe('robot acts', () => {
  it.each(Object.entries(ACTS))('%s keeps its joints finite and its head inside the surface', (_name, act) => {
    let pose = REST;
    const outside: string[] = [];
    for (let t = 0; t < act.seconds; t += 1 / 60) {
      ({ pose } = approach(pose, actPose(act, t), 1 / 60, 20));
      if (!Object.values(pose).every(Number.isFinite)) outside.push(`${t}: not finite`);
      const transform = bodyTransform(pose);
      // The top of the hair and both ears: the window clips anything outside it.
      for (const [x, y] of [[70, 3], [34, 47], [106, 47]] as const) {
        const at = place(transform, x + pose.sway, y + pose.dip + pose.nod);
        if (at.x < 0 || at.x > 140 || at.y < 0 || at.y > 160) outside.push(`${t.toFixed(2)}: ${at.x}, ${at.y}`);
      }
    }
    expect(outside).toEqual([]);
  });

  it('leaves a standing body exactly where it was', () => {
    const at = place(bodyTransform(REST), 62, 120);
    expect(at.x).toBeCloseTo(62);
    expect(at.y).toBeCloseTo(120);
  });

  it('lies down on the ground to sleep', () => {
    const transform = bodyTransform(actPose(ACTS.sleep, 5));
    expect(Math.max(place(transform, 34, 75).y, place(transform, 106, 75).y)).toBeCloseTo(151, 0);
  });
});
