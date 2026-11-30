/**
 * What the login page says about why the user is here.
 *
 * Keyed by the server's stable error code, because that is the part of the
 * contract that does not change. The server's own `title` is a reasonable
 * fallback, but these are written for the person arriving at a login screen
 * rather than for an API consumer.
 *
 * Only the codes worth explaining are listed. Everything else gets the generic
 * message: telling a caller precisely why their credentials were refused tells
 * an attacker the same thing.
 */
const SIGN_IN_MESSAGES: Record<string, { label: string; message: string }> = {
  'identity.session_idle_timeout': {
    label: 'Signed out',
    message: 'You were signed out after a period of inactivity. Sign in to continue.',
  },
  'identity.provider_not_available': {
    label: 'Unavailable',
    message:
      'That sign-in provider is not configured on this instance. Try another, or ask an administrator to enable it.',
  },
  'identity.external_sign_in_failed': {
    label: 'Sign-in failed',
    message: 'That provider did not complete the sign-in. Please try again.',
  },
  'identity.external_token_invalid': {
    label: 'Sign-in failed',
    message: 'That sign-in could not be verified. Please try again.',
  },
  'identity.external_email_unverified': {
    label: 'Email not verified',
    message:
      'That provider has not verified your email address, so it cannot be used to sign in. Try a different provider, or ask your administrator to verify your domain.',
  },
  'identity.account_email_unverified': {
    label: 'Cannot link account',
    message:
      'An account already uses this email address but never verified it, so it cannot be linked. Sign in with the provider you used before.',
  },
  'identity.external_email_missing': {
    label: 'Sign-in failed',
    message:
      'That provider did not supply an email address, which MindOS needs to identify you. Try a different provider.',
  },
};

const GENERIC = {
  label: 'Sign-in failed',
  message: 'Something went wrong signing you in. Please try again.',
};

/** The message for an error code, or the generic one. */
export function signInMessageFor(code: string | null): { label: string; message: string } | null {
  if (code === null || code === '') {
    return null;
  }

  return SIGN_IN_MESSAGES[code] ?? GENERIC;
}
