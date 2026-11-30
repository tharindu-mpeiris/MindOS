import { DomainError, isDomainError } from './domain-error';
import {
  ConcurrentVoiceSessionError,
  VoiceNotConfiguredError,
} from '../../modules/voice/domain/voice-session';
import { TurnNotFoundError } from '../../modules/agent/domain/agent.errors';

class SampleError extends DomainError {
  readonly code = 'SAMPLE';
  readonly status = 418;
}

describe('isDomainError', () => {
  it('recognises domain errors', () => {
    expect(isDomainError(new SampleError('teapot'))).toBe(true);
  });

  it('recognises voice and agent errors', () => {
    // These previously fell through to a generic 500 because the filter only
    // special-cased HttpException.
    expect(isDomainError(new VoiceNotConfiguredError())).toBe(true);
    expect(isDomainError(new ConcurrentVoiceSessionError('vs_1'))).toBe(true);
    expect(isDomainError(new TurnNotFoundError('t1'))).toBe(true);
  });

  it('rejects plain errors', () => {
    expect(isDomainError(new Error('boom'))).toBe(false);
  });

  it('rejects non-errors', () => {
    expect(isDomainError('nope')).toBe(false);
    expect(isDomainError(null)).toBe(false);
    expect(isDomainError({ code: 'X', status: 400 })).toBe(false);
  });

  it('rejects an error with an out-of-range status', () => {
    const bad = Object.assign(new Error('x'), { code: 'X', status: 99 });
    expect(isDomainError(bad)).toBe(false);
  });

  it('carries the status the filter should use', () => {
    expect(new VoiceNotConfiguredError().status).toBe(503);
    expect(new ConcurrentVoiceSessionError('vs_1').status).toBe(409);
    expect(new TurnNotFoundError('t1').status).toBe(404);
  });

  it('carries structured details for the client', () => {
    const err = new ConcurrentVoiceSessionError('vs_42');
    expect(err.code).toBe('SESSION_ALREADY_ACTIVE');
    expect(err.details).toEqual({ existingSessionId: 'vs_42' });
  });

  it('keeps the concrete class name for logs', () => {
    expect(new VoiceNotConfiguredError().name).toBe('VoiceNotConfiguredError');
  });
});
