import { useEffect, useState } from 'react';
import { Navigate, useSearchParams } from 'react-router-dom';
import { SignInPage } from '@/components/pages/sign-in-page';
import { ApiError } from '@/lib/api-error';
import { env } from '@/lib/env';
import { useAuth } from '@/features/auth/auth-context';
import { GoogleSignInButton } from '@/features/auth/components/google-sign-in-button';
import { useSignInOptions } from '@/features/auth/hooks/use-sign-in-options';
import {
  prepareMicrosoftSignIn,
  signInWithMicrosoft,
} from '@/features/auth/lib/microsoft-identity';
import { signInMessageFor } from '@/features/auth/sign-in-messages';
import type { AuthProvider, SignInOption } from '@/features/auth/types';

const { googleClientId, microsoftClientId, microsoftTenant } = env.auth;

/** Providers the browser signs in with itself, from the client .env. */
const clientSideProviders: ReadonlySet<AuthProvider> = new Set<AuthProvider>([
  ...(googleClientId === '' ? [] : (['GOOGLE'] as const)),
  ...(microsoftClientId === '' ? [] : (['MICROSOFT'] as const)),
]);

/**
 * Supplies the sign-in screen with its data.
 *
 * Three sources decide what the user sees: the provider list from the API, the
 * `error` the OAuth callback may have redirected back with, and the reason the
 * previous session ended. Resolving them here keeps the page presentational.
 *
 * A provider with a client id in the client .env signs in client-side — Google
 * Identity Services or MSAL obtain an ID token and the API verifies it — and
 * takes precedence over the server's redirect flow for that provider. Any other
 * provider the server reports keeps the redirect flow unchanged.
 */
export function SignInContainer() {
  const { status, endedReason, signInWithIdToken } = useAuth();
  const [searchParams] = useSearchParams();
  const { data, isPending, error } = useSignInOptions();

  /** Which provider the browser is currently navigating to, if any. */
  const [navigatingTo, setNavigatingTo] = useState<string | undefined>(undefined);

  /** Why the last client-side sign-in failed, if it did. */
  const [clientNotice, setClientNotice] = useState<{ label: string; message: string } | null>(
    null,
  );

  // Ahead of the click: the popup must open within the click's user
  // activation, so MSAL is downloaded and initialised while the page is idle.
  useEffect(() => {
    if (microsoftClientId !== '') {
      // A failure here resurfaces, and is reported, when the button is used.
      prepareMicrosoftSignIn(microsoftClientId, microsoftTenant).catch(() => undefined);
    }
  }, []);

  // Someone who is already signed in has no business on this screen — they
  // arrive here by using the back button after signing in.
  if (status === 'authenticated') {
    return <Navigate to="/" replace />;
  }

  /**
   * Obtains an ID token from the provider and exchanges it for a session.
   *
   * On success the auth state flips to authenticated and the redirect above
   * takes over, so only failure needs handling here.
   */
  const completeSignIn = async (
    provider: AuthProvider,
    obtainIdToken: () => Promise<string | null>,
  ) => {
    setNavigatingTo(provider);
    setClientNotice(null);

    try {
      const idToken = await obtainIdToken();

      if (idToken === null) {
        // The user closed the popup: a choice, not an error.
        setNavigatingTo(undefined);
        return;
      }

      await signInWithIdToken(provider, idToken);
    } catch (failure) {
      // The API's code when it refused the token; otherwise the provider's SDK
      // failed before there was a token to send.
      setClientNotice(
        signInMessageFor(
          failure instanceof ApiError ? failure.code : 'identity.external_sign_in_failed',
        ),
      );
      setNavigatingTo(undefined);
    }
  };

  // The callback's error wins over the ended-session reason: it describes what
  // just happened, while the other describes what happened before it. A
  // client-side failure is more recent still.
  const notice =
    clientNotice ??
    signInMessageFor(searchParams.get('error')) ??
    signInMessageFor(endedReason?.code ?? null) ??
    undefined;

  // A 4xx from the provider list is a real answer and is rendered as one; only
  // a transport failure or a 5xx means the service is not there.
  const unreachable = error !== null && !(error instanceof ApiError && error.status < 500);

  // The server's redirect providers, minus those handled client-side, then the
  // client-side Microsoft button. Google's client-side button is rendered by
  // GIS itself and passed separately.
  const providers: SignInOption[] = [
    ...(data?.providers ?? []).filter(
      (provider) => !clientSideProviders.has(provider.provider),
    ),
    ...(microsoftClientId === ''
      ? []
      : [{ provider: 'MICROSOFT' as const, displayName: 'Sign in with Microsoft' }]),
  ];

  const handleProviderSelected = (provider: SignInOption) => {
    if (provider.challengePath !== undefined) {
      setNavigatingTo(provider.provider);
      return;
    }

    void completeSignIn(provider.provider, () =>
      signInWithMicrosoft(microsoftClientId, microsoftTenant),
    );
  };

  const googleButton =
    googleClientId === '' ? undefined : (
      <GoogleSignInButton
        clientId={googleClientId}
        busy={navigatingTo === 'GOOGLE'}
        onCredential={(idToken) => {
          void completeSignIn('GOOGLE', () => Promise.resolve(idToken));
        }}
      />
    );

  return (
    <SignInPage
      providers={providers}
      isLoading={isPending}
      notice={notice}
      navigatingTo={navigatingTo}
      onProviderSelected={handleProviderSelected}
      unreachable={unreachable}
    >
      {googleButton}
    </SignInPage>
  );
}
