import { describe, expect, it } from 'vitest';
import { MOUTH_CLOSED, mouthShape } from '../../src/renderer/features/voice/mouth-shape';

const RATE = 48_000;

/** A spectrum with one loud band. */
function band(fromHz: number, toHz: number, level: number): Uint8Array {
  const spectrum = new Uint8Array(256);
  const hzPerBin = RATE / 2 / spectrum.length;
  return spectrum.map((_, bin) => (bin * hzPerBin >= fromHz && bin * hzPerBin < toHz ? level : 0));
}

describe('mouth shape', () => {
  it('is closed in silence', () => {
    expect(mouthShape(new Uint8Array(256), RATE)).toEqual(MOUTH_CLOSED);
  });

  it('opens wider for a louder voice, never past fully open', () => {
    const soft = mouthShape(band(100, 1300, 80), RATE).open;
    const loud = mouthShape(band(100, 1300, 150), RATE).open;
    expect(soft).toBeGreaterThan(0);
    expect(loud).toBeGreaterThan(soft);
    expect(mouthShape(new Uint8Array(256).fill(255), RATE).open).toBe(1);
  });

  it('rounds the lips for dark sounds and stretches them for bright ones', () => {
    const oo = mouthShape(band(100, 1000, 180), RATE).wide;
    const ee = mouthShape(band(1300, 5000, 180), RATE).wide;
    expect(oo).toBeLessThan(0.3);
    expect(ee).toBeGreaterThan(0.7);
  });
});
