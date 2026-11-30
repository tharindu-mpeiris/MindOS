import {
  defaultReadback,
  idempotencyKey,
  requiresConfirmation,
  type ToolDescriptor,
} from './tool-descriptor';

const base: Pick<ToolDescriptor, 'sideEffect' | 'requiresConfirmation'> = {
  sideEffect: 'READ',
  requiresConfirmation: false,
};

describe('requiresConfirmation', () => {
  it('lets READ tools through — this is what keeps the agent fast', () => {
    expect(requiresConfirmation({ ...base, sideEffect: 'READ' })).toBe(false);
  });

  it('always gates WRITE', () => {
    expect(
      requiresConfirmation({ sideEffect: 'WRITE', requiresConfirmation: false }),
    ).toBe(true);
  });

  it('always gates EXTERNAL', () => {
    expect(
      requiresConfirmation({
        sideEffect: 'EXTERNAL',
        requiresConfirmation: false,
      }),
    ).toBe(true);
  });

  it('cannot be opted out of by a tool author', () => {
    // The gate is a security boundary, not a preference. A descriptor
    // declaring requiresConfirmation:false must not be able to bypass it.
    for (const sideEffect of ['WRITE', 'EXTERNAL'] as const) {
      expect(
        requiresConfirmation({ sideEffect, requiresConfirmation: false }),
      ).toBe(true);
    }
  });

  it('honours an explicit opt-in on a READ tool', () => {
    expect(
      requiresConfirmation({ sideEffect: 'READ', requiresConfirmation: true }),
    ).toBe(true);
  });
});

describe('idempotencyKey', () => {
  it('is stable regardless of argument order', () => {
    const a = idempotencyKey('create_event', { title: 'Q3', day: 'thu' }, 't1');
    const b = idempotencyKey('create_event', { day: 'thu', title: 'Q3' }, 't1');
    expect(a).toBe(b);
  });

  it('differs across turns — asking twice means wanting it twice', () => {
    const a = idempotencyKey('create_event', { title: 'Q3' }, 't1');
    const b = idempotencyKey('create_event', { title: 'Q3' }, 't2');
    expect(a).not.toBe(b);
  });

  it('differs across tools and arguments', () => {
    const a = idempotencyKey('create_event', { title: 'Q3' }, 't1');
    const b = idempotencyKey('send_email', { title: 'Q3' }, 't1');
    const c = idempotencyKey('create_event', { title: 'Q4' }, 't1');
    expect(new Set([a, b, c]).size).toBe(3);
  });
});

describe('defaultReadback', () => {
  const tool = {
    name: 'create_event',
    sideEffect: 'EXTERNAL',
  } as unknown as ToolDescriptor;

  it('uses a tool-supplied readback when present', () => {
    const withCustom = {
      ...tool,
      readback: (a: Record<string, unknown>) => `Create "${String(a.title)}"?`,
    } as ToolDescriptor;
    expect(defaultReadback(withCustom, { title: 'Q3 review' })).toBe(
      'Create "Q3 review"?',
    );
  });

  it('summarises arguments when no readback is supplied', () => {
    const text = defaultReadback(tool, { title: 'Q3 review', day: 'Thursday' });
    expect(text).toContain('Q3 review');
    expect(text).toContain('Thursday');
  });

  it('omits empty values so the spoken readback stays natural', () => {
    const text = defaultReadback(tool, { title: 'Q3', note: '', extra: null });
    expect(text).not.toContain('note');
    expect(text).not.toContain('extra');
  });
});
