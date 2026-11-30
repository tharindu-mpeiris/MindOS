import {
  sanitizeSchema,
  toFunctionDeclaration,
  toFunctionDeclarations,
} from './tools';

describe('sanitizeSchema', () => {
  it('uppercases types onto the OpenAPI subset', () => {
    expect(sanitizeSchema({ type: 'string' })).toEqual({ type: 'STRING' });
    expect(sanitizeSchema({ type: 'integer' })).toEqual({ type: 'INTEGER' });
  });

  it('drops keywords Gemini rejects', () => {
    const cleaned = sanitizeSchema({
      type: 'object',
      additionalProperties: false,
      $schema: 'https://json-schema.org/draft-07/schema',
      properties: { q: { type: 'string', minLength: 2, pattern: '^a' } },
    });

    expect(cleaned).toEqual({
      type: 'OBJECT',
      properties: { q: { type: 'STRING' } },
    });
  });

  it('resolves the ["string","null"] nullable idiom', () => {
    expect(sanitizeSchema({ type: ['string', 'null'] })).toEqual({
      type: 'STRING',
    });
  });

  it('drops required entries whose property did not survive', () => {
    const cleaned = sanitizeSchema({
      type: 'object',
      properties: { kept: { type: 'string' }, gone: { $ref: '#/x' } },
      required: ['kept', 'gone'],
    });

    expect(cleaned?.required).toEqual(['kept']);
  });

  it('terminates on a self-referential schema rather than blowing the stack', () => {
    const cyclic: Record<string, unknown> = { type: 'object' };
    cyclic['properties'] = { self: cyclic };

    expect(() => sanitizeSchema(cyclic)).not.toThrow();
  });

  it('expresses array bounds as strings, per the wire format', () => {
    const cleaned = sanitizeSchema({
      type: 'array',
      items: { type: 'string' },
      minItems: 1,
      maxItems: 4,
    });

    expect(cleaned).toMatchObject({ minItems: '1', maxItems: '4' });
  });
});

describe('toFunctionDeclaration', () => {
  it('rejects names Gemini will not accept', () => {
    expect(
      toFunctionDeclaration({ name: '2bad', description: 'x' }),
    ).toBeNull();
    expect(
      toFunctionDeclaration({ name: 'has space', description: 'x' }),
    ).toBeNull();
  });

  it('omits parameters when the schema sanitises to an empty object', () => {
    const declaration = toFunctionDeclaration({
      name: 'ping',
      description: 'health check',
      parameters: { type: 'object', additionalProperties: false },
    });

    expect(declaration).toEqual({ name: 'ping', description: 'health check' });
  });

  it('falls back to the name when a tool ships no description', () => {
    const declaration = toFunctionDeclaration({
      name: 'search_knowledge',
      description: '   ',
    });

    expect(declaration?.description).toBe('search_knowledge');
  });
});

describe('toFunctionDeclarations', () => {
  it('drops duplicates and invalid tools instead of failing the request', () => {
    const declarations = toFunctionDeclarations([
      { name: 'a', description: 'first' },
      { name: 'a', description: 'duplicate' },
      { name: '!bad', description: 'invalid' },
      { name: 'b', description: 'second' },
    ]);

    expect(declarations.map((d) => d.name)).toEqual(['a', 'b']);
    expect(declarations[0]?.description).toBe('first');
  });
});
