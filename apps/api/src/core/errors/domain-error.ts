/**
 * Base class for typed domain errors.
 *
 * Use cases throw these instead of bare `Error` or framework exceptions, and
 * `AllExceptionsFilter` maps them to HTTP. That keeps `domain/` and
 * `application/` free of any Nest import while still producing correct status
 * codes — a domain layer that imports `HttpException` has stopped being a
 * domain layer.
 */
export abstract class DomainError extends Error {
  /** Stable, machine-readable code returned to the client. */
  abstract readonly code: string;
  /** HTTP status the exception filter should use. */
  abstract readonly status: number;

  constructor(
    message: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

/**
 * Structural check.
 *
 * Uses shape rather than `instanceof` because a monorepo can end up with two
 * copies of the base class (different bundles, or a package boundary), and an
 * `instanceof` miss would silently downgrade a typed 409 to a generic 500 —
 * exactly the bug this file exists to fix.
 */
export function isDomainError(err: unknown): err is DomainError {
  if (!(err instanceof Error)) return false;
  const candidate = err as Partial<DomainError>;
  return (
    typeof candidate.code === 'string' &&
    typeof candidate.status === 'number' &&
    candidate.status >= 100 &&
    candidate.status < 600
  );
}
