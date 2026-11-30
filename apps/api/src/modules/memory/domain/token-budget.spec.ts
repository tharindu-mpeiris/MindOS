import {
  BUDGETS,
  estimateTokens,
  fitToBudget,
  tierAllowance,
} from './token-budget';

describe('token budgeting', () => {
  it('gives voice a tighter budget than text', () => {
    // Longer context raises TTFT, and in conversation that is felt directly as
    // a pause before the agent speaks.
    expect(BUDGETS.voice).toBeLessThan(BUDGETS.text);
  });

  it('estimates tokens from length', () => {
    expect(estimateTokens('')).toBe(0);
    expect(estimateTokens('abcd')).toBe(1);
    expect(estimateTokens('a'.repeat(400))).toBe(100);
  });

  it('keeps the highest-scoring items when truncating', () => {
    const items = [
      { id: 'low', content: 'x'.repeat(400), score: 0.1 },
      { id: 'high', content: 'y'.repeat(400), score: 0.9 },
      { id: 'mid', content: 'z'.repeat(400), score: 0.5 },
    ];
    // Room for two items of 100 tokens each.
    const result = fitToBudget(items, 200);
    expect(result.kept.map((i) => i.id)).toEqual(['high', 'mid']);
    expect(result.dropped).toBe(1);
  });

  it('keeps everything when the budget allows', () => {
    const items = [
      { id: 'a', content: 'short', score: 1 },
      { id: 'b', content: 'also short', score: 0.5 },
    ];
    const result = fitToBudget(items, 10_000);
    expect(result.kept).toHaveLength(2);
    expect(result.dropped).toBe(0);
  });

  it('drops everything that cannot fit rather than truncating mid-item', () => {
    const result = fitToBudget(
      [{ content: 'x'.repeat(4_000), score: 1 }],
      10,
    );
    expect(result.kept).toHaveLength(0);
    expect(result.dropped).toBe(1);
  });

  it('reports the token total of what it kept', () => {
    const result = fitToBudget(
      [
        { content: 'a'.repeat(400), score: 1 },
        { content: 'b'.repeat(400), score: 0.9 },
      ],
      1_000,
    );
    expect(result.tokens).toBe(200);
  });

  it('handles an empty input', () => {
    expect(fitToBudget([], 100)).toEqual({ kept: [], dropped: 0, tokens: 0 });
  });

  it('allocates tier allowances within the modality budget', () => {
    const tiers = ['recentTurns', 'documents', 'memories', 'summary'] as const;
    const total = tiers.reduce((sum, t) => sum + tierAllowance('voice', t), 0);
    expect(total).toBeLessThanOrEqual(BUDGETS.voice);
    // Documents get the largest single share.
    expect(tierAllowance('voice', 'documents')).toBeGreaterThan(
      tierAllowance('voice', 'memories'),
    );
  });
});
