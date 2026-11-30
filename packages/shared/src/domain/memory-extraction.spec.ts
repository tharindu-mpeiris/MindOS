import { MIN_CONFIDENCE, parseExtraction } from './memory-extraction';

/**
 * This parses model output, so every field is untrusted. The tests below are
 * mostly about what it *refuses* to store — indiscriminate storage poisons
 * retrieval, and a background job must not throw on bad JSON.
 */
describe('parseExtraction', () => {
  it('parses a well-formed response', () => {
    const result = parseExtraction(
      JSON.stringify({
        memories: [
          {
            content: 'The user works at Acme as a staff engineer',
            kind: 'SEMANTIC',
            importance: 0.8,
            confidence: 0.9,
          },
        ],
      }),
    );
    expect(result).toEqual([
      {
        content: 'The user works at Acme as a staff engineer',
        kind: 'SEMANTIC',
        importance: 0.8,
        confidence: 0.9,
      },
    ]);
  });

  it('treats an empty result as valid — it is the common answer', () => {
    expect(parseExtraction('{"memories":[]}')).toEqual([]);
  });

  it('strips a markdown code fence', () => {
    const raw = '```json\n{"memories":[{"content":"The user prefers dark mode","confidence":0.9}]}\n```';
    expect(parseExtraction(raw)).toHaveLength(1);
  });

  it('returns empty on malformed JSON rather than throwing', () => {
    expect(parseExtraction('not json at all')).toEqual([]);
    expect(parseExtraction('')).toEqual([]);
    expect(parseExtraction('{"memories":')).toEqual([]);
  });

  it('returns empty when memories is not an array', () => {
    expect(parseExtraction('{"memories":"nope"}')).toEqual([]);
    expect(parseExtraction('{"other":[]}')).toEqual([]);
    expect(parseExtraction('null')).toEqual([]);
  });

  it('drops low-confidence candidates', () => {
    const result = parseExtraction(
      JSON.stringify({
        memories: [
          { content: 'The user might like jazz', confidence: 0.3 },
          { content: 'The user lives in Berlin', confidence: 0.95 },
        ],
      }),
    );
    expect(result).toHaveLength(1);
    expect(result[0]?.content).toBe('The user lives in Berlin');
  });

  it('applies the confidence floor exactly', () => {
    const at = parseExtraction(
      JSON.stringify({
        memories: [{ content: 'A durable fact here', confidence: MIN_CONFIDENCE }],
      }),
    );
    expect(at).toHaveLength(1);
  });

  it('drops content that is too short or too long', () => {
    const result = parseExtraction(
      JSON.stringify({
        memories: [
          { content: 'hi', confidence: 0.9 },
          { content: 'x'.repeat(2_000), confidence: 0.9 },
          { content: 'The user lives in Berlin', confidence: 0.9 },
        ],
      }),
    );
    expect(result).toHaveLength(1);
  });

  it('defaults an unknown kind to SEMANTIC', () => {
    const [memory] = parseExtraction(
      JSON.stringify({
        memories: [
          { content: 'The user lives in Berlin', kind: 'NONSENSE', confidence: 0.9 },
        ],
      }),
    );
    expect(memory?.kind).toBe('SEMANTIC');
  });

  it('clamps out-of-range scores', () => {
    const [memory] = parseExtraction(
      JSON.stringify({
        memories: [
          {
            content: 'The user lives in Berlin',
            importance: 5,
            confidence: 12,
          },
        ],
      }),
    );
    expect(memory?.importance).toBe(1);
    expect(memory?.confidence).toBe(1);
  });

  it('coerces numeric strings', () => {
    const [memory] = parseExtraction(
      JSON.stringify({
        memories: [
          { content: 'The user lives in Berlin', importance: '0.7', confidence: '0.9' },
        ],
      }),
    );
    expect(memory?.importance).toBeCloseTo(0.7);
  });

  it('caps the number stored per turn', () => {
    // A model returning 30 "memories" from one turn has misunderstood.
    const memories = Array.from({ length: 30 }, (_, i) => ({
      content: `The user has preference number ${i}`,
      confidence: 0.9,
    }));
    expect(parseExtraction(JSON.stringify({ memories }))).toHaveLength(5);
  });

  it('skips non-object entries without failing the batch', () => {
    const result = parseExtraction(
      JSON.stringify({
        memories: [null, 'string', 42, { content: 'The user lives in Berlin', confidence: 0.9 }],
      }),
    );
    expect(result).toHaveLength(1);
  });
});
