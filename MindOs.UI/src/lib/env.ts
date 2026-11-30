/**
 * The client's configuration, read once and validated at module load.
 *
 * Reading `import.meta.env` here rather than at each call site means a missing
 * or malformed value fails when the bundle loads, with a message naming the
 * variable — instead of surfacing much later as a request to `undefined/api`.
 */

function readNumber(raw: string | undefined, fallback: number, name: string): number {
  if (raw === undefined || raw === '') {
    return fallback;
  }

  const parsed = Number(raw);

  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(`${name} must be a positive number, but was "${raw}".`);
  }

  return parsed;
}

function readBoolean(raw: string | undefined, fallback: boolean): boolean {
  if (raw === undefined || raw === '') {
    return fallback;
  }

  return raw === 'true';
}

export const env = {
  /**
   * Where API requests go.
   *
   * Empty in development on purpose: requests then go to the Vite dev server,
   * which proxies them to the API. That keeps the app and the API on one
   * origin, so the http-only refresh cookie is first-party.
   */
  apiBaseUrl: (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, ''),

  /**
   * How often to tell the API the user is still here, in milliseconds.
   *
   * Only has to beat the server's idle deadline; the server remains the
   * authority on when a session ends.
   */
  activityHeartbeatMs: readNumber(
    import.meta.env.VITE_ACTIVITY_HEARTBEAT_MS,
    60_000,
    'VITE_ACTIVITY_HEARTBEAT_MS',
  ),

  enableQueryDevtools: readBoolean(
    import.meta.env.VITE_ENABLE_QUERY_DEVTOOLS,
    import.meta.env.DEV,
  ),

  /**
   * Client-side sign-in. Empty client ids leave that provider to the server's
   * redirect flow; only public identifiers live here, never a secret.
   */
  auth: {
    googleClientId: (import.meta.env.VITE_GOOGLE_CLIENT_ID ?? '').trim(),
    microsoftClientId: (import.meta.env.VITE_MICROSOFT_CLIENT_ID ?? '').trim(),
    microsoftTenant: (import.meta.env.VITE_MICROSOFT_TENANT ?? '').trim() || 'common',
  },

  isDevelopment: import.meta.env.DEV,
} as const;
