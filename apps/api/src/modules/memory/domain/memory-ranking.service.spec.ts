import {
  MEMORY_HALF_LIFE_DAYS,
  MemoryRankingService,
  type ScoredMemory,
} from './memory-ranking.service';

const NOW = new Date('2026-07-21T12:00:00Z');

function daysAgo(days: number): Date {
  return new Date(NOW.getTime() - days * 86_400_000);
}

function memory(over: Partial<ScoredMemory> = {}): ScoredMemory {
  return {
    id: 'm1',
    content: 'the user works at Acme',
    kind: 'SEMANTIC',
    similarity: 0.8,
    importance: 0.5,
    lastUsedAt: daysAgo(1),
    createdAt: daysAgo(1),
    ...over,
  };
}

describe('MemoryRankingService', () => {
  const service = new MemoryRankingService();

  it('ranks by the blended score, not similarity alone', () => {
    // Similarity alone would put the stale memory first. Blending recency and
    // importance is what stops retrieval surfacing forgotten trivia.
    const stale = memory({
      id: 'stale',
      similarity: 0.9,
      importance: 0.1,
      lastUsedAt: daysAgo(365),
      createdAt: daysAgo(365),
    });
    const fresh = memory({
      id: 'fresh',
      similarity: 0.75,
      importance: 0.9,
      lastUsedAt: daysAgo(0),
      createdAt: daysAgo(0),
    });

    const [first] = service.rank([stale, fresh], NOW);
    expect(first?.id).toBe('fresh');
  });

  it('decays recency on the configured half-life', () => {
    const [ranked] = service.rank(
      [memory({ lastUsedAt: daysAgo(MEMORY_HALF_LIFE_DAYS), createdAt: daysAgo(MEMORY_HALF_LIFE_DAYS) })],
      NOW,
    );
    expect(ranked?.recency).toBeCloseTo(Math.exp(-1), 5);
  });

  it('falls back to createdAt when a memory has never been used', () => {
    const [ranked] = service.rank(
      [memory({ lastUsedAt: null, createdAt: daysAgo(0) })],
      NOW,
    );
    expect(ranked?.recency).toBeCloseTo(1, 3);
  });

  it('prefers the more important of two otherwise identical memories', () => {
    const low = memory({ id: 'low', importance: 0.1 });
    const high = memory({ id: 'high', importance: 0.9 });
    const [first] = service.rank([low, high], NOW);
    expect(first?.id).toBe('high');
  });

  it('keeps scores within 0..1 and tolerates out-of-range inputs', () => {
    const ranked = service.rank(
      [
        memory({ similarity: 1.4, importance: 2 }),
        memory({ id: 'neg', similarity: -0.5, importance: -1 }),
      ],
      NOW,
    );
    for (const r of ranked) {
      expect(r.score).toBeGreaterThanOrEqual(0);
      expect(r.score).toBeLessThanOrEqual(1);
    }
  });

  it('returns an empty list unchanged', () => {
    expect(service.rank([], NOW)).toEqual([]);
  });

  describe('decayScore', () => {
    it('keeps a freshly used memory near full strength', () => {
      const score = service.decayScore(
        { lastUsedAt: daysAgo(0), createdAt: daysAgo(100), importance: 1 },
        NOW,
      );
      expect(score).toBeGreaterThan(0.9);
    });

    it('decays an unused memory toward zero', () => {
      const score = service.decayScore(
        { lastUsedAt: daysAgo(365), createdAt: daysAgo(365), importance: 0.5 },
        NOW,
      );
      expect(score).toBeLessThan(0.01);
    });

    it('decays important memories more slowly', () => {
      const args = { lastUsedAt: daysAgo(30), createdAt: daysAgo(30) };
      const trivial = service.decayScore({ ...args, importance: 0 }, NOW);
      const important = service.decayScore({ ...args, importance: 1 }, NOW);
      expect(important).toBeGreaterThan(trivial);
    });
  });
});
