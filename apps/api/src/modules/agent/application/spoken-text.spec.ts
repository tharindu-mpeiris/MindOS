import { estimateSpokenText } from './turn-runtime.service';

/**
 * Barge-in truncation.
 *
 * This is the failure mode that corrupts a conversation invisibly: if the full
 * generation is persisted after an interrupt, the model believes it said things
 * the user never heard, and every subsequent turn is reasoning from a false
 * history. It is very hard to diagnose from logs, so it gets explicit tests.
 */
describe('estimateSpokenText', () => {
  const SENTENCE =
    'You settled on usage based tiers for enterprise customers last quarter';

  it('returns nothing when no audio played', () => {
    expect(estimateSpokenText(SENTENCE, 0)).toBe('');
  });

  it('returns nothing for an empty generation', () => {
    expect(estimateSpokenText('', 5_000)).toBe('');
  });

  it('truncates to roughly the words actually spoken', () => {
    // 150 wpm → 2.5 words per second. 1.6s ≈ 4 words.
    const spoken = estimateSpokenText(SENTENCE, 1_600);
    expect(spoken).toBe('You settled on usage');
    expect(SENTENCE.startsWith(spoken)).toBe(true);
  });

  it('never returns text the user did not hear', () => {
    const spoken = estimateSpokenText(SENTENCE, 1_600);
    expect(spoken.split(/\s+/).length).toBeLessThan(
      SENTENCE.split(/\s+/).length,
    );
    expect(spoken).not.toContain('enterprise');
  });

  it('returns the whole text once playback outlasts it', () => {
    expect(estimateSpokenText(SENTENCE, 60_000)).toBe(SENTENCE);
  });

  it('always yields a prefix of the generation', () => {
    for (const ms of [200, 900, 1_500, 3_000, 8_000]) {
      const spoken = estimateSpokenText(SENTENCE, ms);
      expect(SENTENCE.startsWith(spoken)).toBe(true);
    }
  });

  it('grows monotonically with playback time', () => {
    // A later interrupt must never produce less text than an earlier one.
    let previous = 0;
    for (const ms of [500, 1_000, 2_000, 4_000, 8_000]) {
      const length = estimateSpokenText(SENTENCE, ms).length;
      expect(length).toBeGreaterThanOrEqual(previous);
      previous = length;
    }
  });
});
