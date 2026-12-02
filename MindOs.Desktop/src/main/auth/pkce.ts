/**
 * PKCE (RFC 7636) and the random values a desktop sign-in needs.
 */
import { createHash, randomBytes } from 'node:crypto';

/** A URL-safe random string with `bytes` bytes of entropy. */
export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

/** A verifier and its S256 challenge. Only the challenge ever leaves this process. */
export interface PkcePair {
  readonly verifier: string;
  readonly challenge: string;
}

/** Create a fresh PKCE pair (a 64-character verifier, within RFC 7636's 43–128). */
export function createPkcePair(): PkcePair {
  const verifier = randomToken(48);
  return { verifier, challenge: challengeFor(verifier) };
}

/** The S256 challenge for a verifier. */
export function challengeFor(verifier: string): string {
  return createHash('sha256').update(verifier, 'ascii').digest('base64url');
}
