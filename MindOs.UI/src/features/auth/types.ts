/**
 * The authentication contracts, mirroring what MindOs.Service returns.
 *
 * Enums arrive as their `UPPER_SNAKE_CASE` wire names — the service converts
 * them from PascalCase on the way out — so they are modelled here as string
 * unions rather than TypeScript enums. A union is erased at build time and
 * compares directly against the JSON, which is what keeps the client and the
 * server from needing a translation step.
 */

export const AUTH_PROVIDERS = ['GOOGLE', 'MICROSOFT'] as const;

export type AuthProvider = (typeof AUTH_PROVIDERS)[number];

export const USER_ROLES = ['USER', 'ADMIN'] as const;

export type UserRole = (typeof USER_ROLES)[number];

/** The signed-in user. */
export interface CurrentUser {
  readonly id: string;
  readonly email: string;
  readonly name: string | null;
  readonly image: string | null;
  readonly role: UserRole;
  readonly emailVerified: boolean;
}

/**
 * What the client needs to run its own idle countdown.
 *
 * The server stays the authority on when a session ends; these values let the
 * client warn before it happens. Polling to ask how long is left would itself
 * be activity and reset the timer being measured.
 *
 * Durations arrive as .NET `TimeSpan` strings (`"00:30:00"`), not milliseconds.
 */
export interface SessionStatus {
  readonly lastSeenAt: string;
  readonly idleTimeout: string;
  readonly idleWarningLeadTime: string;
  readonly absoluteExpiresAt: string;
}

/**
 * What a sign-in or refresh returns.
 *
 * No refresh token: it never reaches JavaScript. The service sets it as an
 * http-only cookie scoped to `/api/auth`, and the client simply calls refresh
 * and lets the browser attach it.
 */
export interface AuthenticationResult {
  readonly accessToken: string;
  readonly accessTokenExpiresAt: string;
  readonly user: CurrentUser;
  readonly session: SessionStatus;
}

/** One sign-in button the login page should offer. */
export interface SignInProvider {
  readonly provider: AuthProvider;
  readonly displayName: string;
  /** Where the button sends the browser to start the OAuth round trip. */
  readonly challengePath: string;
}

/**
 * One sign-in button, whichever flow it starts.
 *
 * Server-redirect providers carry the path the API challenges from. Client-side
 * ones have none: the browser runs the provider's SDK on click and hands the
 * resulting ID token to the API.
 */
export type SignInOption = Omit<SignInProvider, 'challengePath'> & {
  readonly challengePath?: string;
};

/** Which providers this deployment has credentials for. */
export interface SignInOptions {
  readonly providers: readonly SignInProvider[];
}

/**
 * Parses a .NET `TimeSpan` string into milliseconds.
 *
 * The service serialises durations as `[d.]hh:mm:ss[.fffffff]`, which no
 * JavaScript date API reads. Converting here, once, keeps every consumer
 * working in plain milliseconds.
 */
export function parseTimeSpanMs(value: string): number {
  const match = /^(?:(\d+)\.)?(\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?$/.exec(value);

  if (!match) {
    throw new Error(`"${value}" is not a TimeSpan the client can read.`);
  }

  const [, days, hours, minutes, seconds, fraction] = match;

  const fractionalMs = fraction === undefined ? 0 : Number(`0.${fraction}`) * 1000;

  return (
    Number(days ?? 0) * 86_400_000 +
    Number(hours) * 3_600_000 +
    Number(minutes) * 60_000 +
    Number(seconds) * 1000 +
    fractionalMs
  );
}
