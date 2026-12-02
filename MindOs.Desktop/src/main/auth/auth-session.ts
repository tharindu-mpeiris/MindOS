/**
 * The signed-in session, owned by the main process.
 *
 * Sign-in follows RFC 8252: the system browser runs the provider's page, the backend brokers the
 * provider flow, and the browser hands back a single-use code on `mindos://auth/callback`, bound
 * to this app's PKCE challenge. Renderers only ever learn `{signedIn, userName}`.
 */
import { EventEmitter } from 'node:events';
import { shell } from 'electron';
import type { AuthState, SignInEnded } from '../../shared/ipc-contract';
import { API_BASE_URL, PROTOCOL } from '../config';
import { createPkcePair, randomToken } from './pkce';
import { clearRefreshToken, loadRefreshToken, saveRefreshToken } from './token-store';

/** What the backend returns on sign-in and refresh. */
interface AuthTokens {
  readonly accessToken: string;
  readonly refreshToken: string;
  readonly expiresAt: string;
  readonly user: { readonly displayName: string | null };
}

interface PendingSignIn {
  readonly state: string;
  readonly verifier: string;
  readonly timer: NodeJS.Timeout;
}

/** A sign-in in the browser may take this long before it's abandoned. */
const SIGN_IN_TIMEOUT_MS = 10 * 60_000;
/** Refresh the access token this long before it expires. */
const REFRESH_EARLY_MS = 60_000;

/** Events: `changed` (AuthState) and `sign-in-ended` (SignInEnded). */
export class AuthSession extends EventEmitter<{
  changed: [AuthState];
  'sign-in-ended': [SignInEnded];
}> {
  private accessToken: string | undefined;
  private accessExpiresAt = 0;
  private refreshToken: string | undefined;
  private userName: string | undefined;
  private pending: PendingSignIn | undefined;
  private refreshing: Promise<boolean> | undefined;

  /** What renderers may know. */
  get state(): AuthState {
    return this.refreshToken
      ? { signedIn: true, ...(this.userName ? { userName: this.userName } : {}) }
      : { signedIn: false };
  }

  /** Restore a stored session on launch (silently refreshing it). */
  async restore(): Promise<void> {
    const stored = await loadRefreshToken();
    if (!stored) return;
    this.refreshToken = stored;
    if (!(await this.refresh())) await this.forget();
  }

  /**
   * Start a sign-in in the system browser.
   *
   * @param provider - The provider the user picked in the sign-in dialog.
   */
  async startSignIn(provider: 'google' | 'microsoft'): Promise<void> {
    this.cancelPending();
    const { verifier, challenge } = createPkcePair();
    const state = randomToken();
    const timer = setTimeout(() => {
      this.endSignIn({ outcome: 'failed', message: 'Sign-in took too long. Try again.' });
    }, SIGN_IN_TIMEOUT_MS);
    this.pending = { state, verifier, timer };
    const url = new URL(`${API_BASE_URL}/api/auth/desktop/${provider}/start`);
    url.searchParams.set('state', state);
    url.searchParams.set('codeChallenge', challenge);
    await shell.openExternal(url.toString());
  }

  /**
   * The user closed the sign-in dialog. Always reported, even before a provider was chosen, so
   * the robot forgets the action that was waiting for sign-in.
   */
  cancel(): void {
    this.endSignIn({ outcome: 'cancelled' });
  }

  /**
   * Handle `mindos://auth/callback?...` from the browser.
   *
   * @param link - The full deep link.
   */
  async handleDeepLink(link: string): Promise<void> {
    let url: URL;
    try {
      url = new URL(link);
    } catch {
      return;
    }
    if (url.protocol !== `${PROTOCOL}:` || url.hostname !== 'auth' || url.pathname !== '/callback') return;

    const pending = this.pending;
    // The state must be the one this app just sent; anything else is ignored (forged link).
    if (!pending || url.searchParams.get('state') !== pending.state) return;

    const error = url.searchParams.get('error');
    const code = url.searchParams.get('code');
    if (error || !code) {
      this.endSignIn({
        outcome: error === 'cancelled' ? 'cancelled' : 'failed',
        message: error === 'cancelled' ? undefined : 'The sign-in provider did not confirm who you are.',
      });
      return;
    }

    const response = await this.post('/api/auth/desktop/exchange', {
      code,
      codeVerifier: pending.verifier,
    });
    if (!response.ok) {
      this.endSignIn({ outcome: 'failed', message: 'Sign-in could not be completed. Try again.' });
      return;
    }
    await this.adopt((await response.json()) as AuthTokens);
    this.endSignIn({ outcome: 'signed-in' });
  }

  /**
   * A valid access token, refreshed first if it's about to expire.
   *
   * @returns The token, or `undefined` when signed out (or the session ended).
   */
  async validAccessToken(): Promise<string | undefined> {
    if (!this.refreshToken) return undefined;
    if (!this.accessToken || Date.now() > this.accessExpiresAt - REFRESH_EARLY_MS) {
      if (!(await this.refresh())) return undefined;
    }
    return this.accessToken;
  }

  /** Refresh after the backend rejected the access token (one retry, done by the API proxy). */
  async refreshAfterRejection(): Promise<boolean> {
    return this.refresh();
  }

  /** Sign out: revoke on the server (best effort) and forget everything locally. */
  async signOut(): Promise<void> {
    const token = this.accessToken;
    if (token) {
      await fetch(`${API_BASE_URL}/api/auth/signout`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => undefined);
    }
    await this.forget();
  }

  private refresh(): Promise<boolean> {
    // One refresh at a time: concurrent callers share it, so a rotated token is never replayed.
    this.refreshing ??= (async () => {
      const token = this.refreshToken;
      if (!token) return false;
      try {
        const response = await this.post('/api/auth/refresh', { refreshToken: token });
        if (response.status === 401) {
          await this.forget();
          return false;
        }
        if (!response.ok) return false;
        await this.adopt((await response.json()) as AuthTokens);
        return true;
      } catch {
        // Offline: keep the session; the next call tries again.
        return false;
      }
    })().finally(() => {
      this.refreshing = undefined;
    });
    return this.refreshing;
  }

  private async adopt(tokens: AuthTokens): Promise<void> {
    const wasSignedIn = Boolean(this.refreshToken && this.accessToken);
    this.accessToken = tokens.accessToken;
    this.accessExpiresAt = Date.parse(tokens.expiresAt);
    this.refreshToken = tokens.refreshToken;
    this.userName = tokens.user.displayName?.split(' ')[0] ?? undefined;
    await saveRefreshToken(tokens.refreshToken);
    if (!wasSignedIn) this.emit('changed', this.state);
  }

  private async forget(): Promise<void> {
    const wasSignedIn = Boolean(this.refreshToken);
    this.accessToken = undefined;
    this.refreshToken = undefined;
    this.userName = undefined;
    await clearRefreshToken();
    if (wasSignedIn) this.emit('changed', this.state);
  }

  private endSignIn(ended: SignInEnded): void {
    this.cancelPending();
    this.emit('sign-in-ended', ended);
  }

  private cancelPending(): void {
    if (this.pending) clearTimeout(this.pending.timer);
    this.pending = undefined;
  }

  private post(path: string, body: unknown): Promise<Response> {
    return fetch(`${API_BASE_URL}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  }
}
