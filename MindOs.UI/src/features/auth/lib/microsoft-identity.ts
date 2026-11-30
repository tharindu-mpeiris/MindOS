import type { IPublicClientApplication } from '@azure/msal-browser';

/**
 * Microsoft sign-in through MSAL, loaded on demand.
 *
 * MSAL is imported dynamically so it lands in its own chunk: only the sign-in
 * page needs it, and the HUD bundle should not carry it for every visit.
 */

/** The page MSAL's popup returns to; it runs the redirect bridge. */
export const MICROSOFT_REDIRECT_PATH = '/auth-redirect.html';

let preparing: Promise<IPublicClientApplication> | null = null;

/**
 * Loads and initialises MSAL ahead of the click.
 *
 * The popup must open inside the click's user activation or the browser blocks
 * it, so the chunk download and `initialize()` happen when the sign-in page
 * mounts rather than when the button is pressed.
 */
export function prepareMicrosoftSignIn(
  clientId: string,
  tenant: string,
): Promise<IPublicClientApplication> {
  preparing ??= (async () => {
    const { PublicClientApplication } = await import('@azure/msal-browser');

    const client = new PublicClientApplication({
      auth: {
        clientId,
        authority: `https://login.microsoftonline.com/${tenant}`,
        redirectUri: `${window.location.origin}${MICROSOFT_REDIRECT_PATH}`,
      },
      // Session storage, and cleared after each sign-in below: MindOS keeps
      // its own session, so Microsoft's tokens have no reason to persist.
      cache: { cacheLocation: 'sessionStorage' },
    });

    await client.initialize();

    return client;
  })().catch((error: unknown) => {
    preparing = null;
    throw error;
  });

  return preparing;
}

function isUserCancellation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'errorCode' in error &&
    error.errorCode === 'user_cancelled'
  );
}

/**
 * Runs the Microsoft popup and returns its ID token.
 *
 * @returns The ID token, or `null` when the user closed the popup — a choice,
 * not a failure, so the caller shows nothing.
 */
export async function signInWithMicrosoft(clientId: string, tenant: string): Promise<string | null> {
  const client = await prepareMicrosoftSignIn(clientId, tenant);

  try {
    const result = await client.loginPopup({
      scopes: ['openid', 'profile', 'email'],
      prompt: 'select_account',
    });

    return result.idToken;
  } catch (error) {
    if (isUserCancellation(error)) {
      return null;
    }

    throw error;
  } finally {
    await client.clearCache();
  }
}
