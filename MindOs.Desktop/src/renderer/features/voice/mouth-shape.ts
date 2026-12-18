/**
 * Reads the shape of a speaking mouth from the sound of the voice, so the robot's lips follow
 * what is actually being heard, whatever the language.
 *
 * Loudness opens the jaw. The balance of high to low frequencies stretches the lips: "ee" and
 * "s" are bright and wide, "oo" and "m" are dark and round.
 */

/** A mouth shape; both run from 0 to 1. */
export interface MouthShape {
  readonly open: number;
  readonly wide: number;
}

/** Lips together. */
export const MOUTH_CLOSED: MouthShape = { open: 0, wide: 0.5 };

/** Band edges in Hz: where vowels carry their loudness, and where bright sounds live. */
const LOW_HZ = 150;
const SPLIT_HZ = 1200;
const HIGH_HZ = 5000;
/** Levels (0 to 1) treated as silence and as a fully open mouth. */
const QUIET = 0.16;
const LOUD = 0.72;

/**
 * The mouth shape for one moment of sound.
 *
 * @param spectrum - Byte frequency data, as `AnalyserNode.getByteFrequencyData` fills it.
 * @param sampleRate - The audio's sample rate in Hz.
 * @returns The mouth shape.
 */
export function mouthShape(spectrum: Uint8Array, sampleRate: number): MouthShape {
  const hzPerBin = sampleRate / 2 / spectrum.length;
  const low = level(spectrum, LOW_HZ / hzPerBin, SPLIT_HZ / hzPerBin);
  const high = level(spectrum, SPLIT_HZ / hzPerBin, HIGH_HZ / hzPerBin);
  const loudness = Math.max(low, high * 0.8);
  if (loudness <= QUIET) return MOUTH_CLOSED;
  return {
    open: Math.min(1, (loudness - QUIET) / (LOUD - QUIET)),
    wide: Math.min(1, (high / (low + high)) * 1.8),
  };
}

/** The average level of a band, 0 to 1. */
function level(spectrum: Uint8Array, from: number, to: number): number {
  const band = spectrum.subarray(Math.floor(from), Math.max(Math.ceil(to), Math.floor(from) + 1));
  if (band.length === 0) return 0;
  return band.reduce((sum, value) => sum + value, 0) / band.length / 255;
}
