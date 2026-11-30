import { env } from '@/lib/env';
import { type ApiError, toApiError } from '@/lib/api-error';

/**
 * The access token, held in a module variable and nowhere else.
 *
 * Deliberately not in `localStorage` or a readable cookie. Script-reachable
 * storage is exactly what an injected script reads, and the refresh token is
 * already safe in an http-only cookie — putting the access token somewhere
 * persistent would give away the shorter-lived half for no benefit. The cost is
 * that a page reload starts with no token, which the first refresh call fixes.
 */
let accessToken: string | null = null;

/**
 * The refresh currently in flight, if any.
 *
 * Several queries can fail with 401 in the same tick — the HUD issues a handful
 * on mount. Without this, each would start its own refresh, and because every
 * refresh rotates the token, all but one would present an already-rotated
 * token and trip the server's replay detection, revoking the session the user
 * was in the middle of using.
 */
let refreshInFlight: Promise<RefreshPayload | null> | null = null;

/** Called when the session ends and the app must return to sign-in. */
type SessionEndedListener = (reason: ApiError) => void;

let onSessionEnded: SessionEndedListener | null = null;

/** Replaces the in-memory access token. */
export function setAccessToken(token: string | null): void {
  accessToken = token;
}

/** Whether a token is currently held. */
export function hasAccessToken(): boolean {
  return accessToken !== null;
}

/**
 * The current access token.
 *
 * For the SignalR connection, which cannot send an Authorization header on a
 * WebSocket handshake and so passes the token as a query parameter instead.
 * Read per connection attempt rather than captured, so a reconnect after a
 * refresh uses the new one.
 */
export function readAccessToken(): string | null {
  return accessToken;
}

/**
 * Registers the callback invoked when the session is definitively over.
 *
 * The auth provider uses it to clear state and route to sign-in, so that a
 * failed refresh anywhere in the app ends the session in one place rather than
 * at every call site.
 */
export function setSessionEndedListener(listener: SessionEndedListener | null): void {
  onSessionEnded = listener;
}

/**
 * The minimum the refresh endpoint returns.
 *
 * Only the token is named here, because that is the only field this module
 * acts on. Callers that want the rest — the user, the session's idle window —
 * supply their own type parameter, which keeps the auth contracts out of the
 * transport layer.
 */
export interface RefreshPayload {
  readonly accessToken: string;
}

/**
 * Exchanges the refresh cookie for a new access token and returns the whole
 * payload, or `null` when there is no usable session.
 *
 * Exported because the app calls it once on start to find out whether the
 * browser already holds one.
 */
export async function refreshAccessToken<T extends RefreshPayload = RefreshPayload>(): Promise<
  T | null
> {
  // Join the refresh already running rather than starting a second one.
  refreshInFlight ??= performRefresh().finally(() => {
    refreshInFlight = null;
  });

  return (await refreshInFlight) as T | null;
}

async function performRefresh(): Promise<RefreshPayload | null> {
  const response = await fetch(url('/api/auth/refresh'), {
    method: 'POST',
    // Sends the http-only refresh cookie.
    credentials: 'include',
    headers: { Accept: 'application/json' },
  });

  if (!response.ok) {
    accessToken = null;

    const error = await toApiError(response);

    // 401 here means the session is genuinely over — expired, idle, revoked or
    // never there. Anything else is a transport or server fault, and reporting
    // it as a sign-out would hide an outage behind a login screen.
    if (error.isUnauthorized) {
      onSessionEnded?.(error);
    }

    return null;
  }

  const payload = (await response.json()) as RefreshPayload;
  accessToken = payload.accessToken;

  return payload;
}

function url(path: string): string {
  return `${env.apiBaseUrl}${path}`;
}

interface RequestOptions extends Omit<RequestInit, 'body' | 'headers'> {
  /**
   * Extra headers, as a plain object.
   *
   * Narrower than `HeadersInit`, which also admits a `Headers` instance and an
   * array of pairs — neither of which can be spread into an object literal the
   * way this merges them with the defaults.
   */
  readonly headers?: Record<string, string>;

  /** Serialised as JSON. */
  readonly body?: unknown;
  /**
   * Skip the bearer token and the refresh-and-retry behaviour.
   *
   * For the anonymous endpoints — the provider list and refresh itself — where
   * a 401 is an answer rather than something to recover from.
   */
  readonly anonymous?: boolean;
}

/**
 * Performs a request, refreshing the access token once if it has expired.
 *
 * The retry happens here rather than in a query's `retry` option so that it is
 * invisible to callers: a component never sees the 401 that was recovered from,
 * and a genuinely ended session surfaces as one error instead of a retry storm.
 */
export async function apiRequest<TResponse>(
  path: string,
  options: RequestOptions = {},
): Promise<TResponse> {
  const { body, anonymous = false, headers, ...rest } = options;

  const send = async (): Promise<Response> =>
    fetch(url(path), {
      ...rest,
      credentials: 'include',
      headers: {
        Accept: 'application/json',
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(anonymous || accessToken === null
          ? {}
          : { Authorization: `Bearer ${accessToken}` }),
        ...headers,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });

  let response = await send();

  if (response.status === 401 && !anonymous) {
    const refreshed = await refreshAccessToken();

    if (refreshed === null) {
      throw await toApiError(response);
    }

    response = await send();
  }

  if (!response.ok) {
    throw await toApiError(response);
  }

  // 204 is the documented success for the commands that return nothing, and
  // calling .json() on an empty body throws.
  if (response.status === 204) {
    return undefined as TResponse;
  }

  return (await response.json()) as TResponse;
}
