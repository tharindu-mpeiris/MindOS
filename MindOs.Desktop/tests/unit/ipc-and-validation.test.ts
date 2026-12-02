import { describe, expect, it } from 'vitest';
import { keyLooksValid } from '../../src/renderer/features/model-config/model-config.validation';
import { apiRequestSchema, isAllowedApiRequest } from '../../src/shared/ipc-contract';

describe('API allowlist (the main process forwards only these)', () => {
  it.each([
    ['GET', '/api/ai/settings'],
    ['PUT', '/api/ai/settings'],
    ['POST', '/api/ai/models'],
    ['POST', '/api/voice/guest-sessions'],
    ['GET', '/api/voice/preferences'],
    ['PUT', '/api/voice/preferences'],
    ['POST', '/api/voice/sessions/0b8f1c2e-1234-4abc-9def-0123456789ab/claim'],
  ] as const)('allows %s %s', (method, path) => {
    expect(isAllowedApiRequest({ method, path })).toBe(true);
  });

  it.each([
    ['DELETE', '/api/ai/settings'],
    ['GET', '/api/auth/refresh'],
    ['POST', '/api/auth/desktop/exchange'],
    ['GET', '/api/ai/settings/../../admin'],
    ['POST', '/api/voice/sessions/not-a-uuid/claim'],
  ] as const)('refuses %s %s', (method, path) => {
    const parsed = apiRequestSchema.safeParse({ method, path });
    expect(parsed.success && isAllowedApiRequest(parsed.data)).toBe(false);
  });
});

describe('API key format (same rule as the backend)', () => {
  it('accepts each provider’s own key and an empty field', () => {
    expect(keyLooksValid('gemini', `AIza${'x'.repeat(35)}`)).toBe(true);
    expect(keyLooksValid('anthropic', `sk-ant-${'x'.repeat(40)}`)).toBe(true);
    expect(keyLooksValid('anthropic', '')).toBe(true);
  });

  it('rejects a key pasted into the wrong provider', () => {
    expect(keyLooksValid('gemini', `sk-ant-${'x'.repeat(40)}`)).toBe(false);
    expect(keyLooksValid('anthropic', `AIza${'x'.repeat(35)}`)).toBe(false);
  });
});
