import {
  DEDUP_COSINE_THRESHOLD,
  SUPERSEDE_COSINE_THRESHOLD,
  decideDedup,
} from './memory-dedup';

describe('decideDedup', () => {
  it('inserts when there are no neighbours', () => {
    expect(decideDedup('the user works at Acme', [])).toEqual({
      action: 'INSERT',
    });
  });

  it('reinforces an identical restatement instead of duplicating', () => {
    // Without this, "I work at Acme" is stored on every mention and then
    // dominates every retrieval.
    const decision = decideDedup('The user works at Acme.', [
      {
        id: 'm1',
        content: 'the user works at acme',
        similarity: 0.99,
      },
    ]);
    expect(decision).toEqual({ action: 'REINFORCE', existingId: 'm1' });
  });

  it('supersedes a near-identical rewording', () => {
    const decision = decideDedup('The user works at Acme Corporation', [
      { id: 'm1', content: 'The user works at Acme', similarity: 0.95 },
    ]);
    expect(decision).toEqual({ action: 'SUPERSEDE', existingId: 'm1' });
  });

  it('supersedes on an explicit correction marker', () => {
    const decision = decideDedup('Actually the user moved to Globex', [
      { id: 'm1', content: 'The user works at Acme', similarity: 0.82 },
    ]);
    expect(decision).toEqual({ action: 'SUPERSEDE', existingId: 'm1' });
  });

  it('inserts an unrelated fact even at moderate similarity', () => {
    const decision = decideDedup('The user prefers dark mode', [
      { id: 'm1', content: 'The user works at Acme', similarity: 0.5 },
    ]);
    expect(decision).toEqual({ action: 'INSERT' });
  });

  it('biases toward INSERT in the ambiguous band', () => {
    // A wrong SUPERSEDE silently deletes something the user told us, which is
    // worse than keeping a near-duplicate.
    const decision = decideDedup('The user enjoys hiking on weekends', [
      { id: 'm1', content: 'The user enjoys cycling', similarity: 0.8 },
    ]);
    expect(decision.action).toBe('INSERT');
  });

  it('uses the nearest neighbour when several are supplied', () => {
    const decision = decideDedup('The user works at Acme', [
      { id: 'near', content: 'the user works at acme', similarity: 0.98 },
      { id: 'far', content: 'The user likes tea', similarity: 0.3 },
    ]);
    expect(decision).toMatchObject({ existingId: 'near' });
  });

  it('has a dedup threshold above the supersede threshold', () => {
    expect(DEDUP_COSINE_THRESHOLD).toBeGreaterThan(SUPERSEDE_COSINE_THRESHOLD);
  });

  it('ignores punctuation and casing when comparing', () => {
    const decision = decideDedup('THE USER WORKS AT ACME!!!', [
      { id: 'm1', content: 'the user works at acme', similarity: 0.97 },
    ]);
    expect(decision).toEqual({ action: 'REINFORCE', existingId: 'm1' });
  });
});
