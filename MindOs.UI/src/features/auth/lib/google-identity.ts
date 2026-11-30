/**
 * Google Identity Services, loaded on demand and typed to the subset we use.
 *
 * GIS is served only as a script from Google — there is no npm package — so it
 * is injected the first time the sign-in page needs it rather than from
 * `index.html`, which would put a third-party request on every page load.
 */

/** What GIS hands back after the user picks an account. */
interface GoogleCredentialResponse {
  /** The ID token, a signed JWT the API verifies. */
  readonly credential: string;
}

interface GoogleIdConfiguration {
  readonly client_id: string;
  readonly callback: (response: GoogleCredentialResponse) => void;
  readonly ux_mode?: 'popup' | 'redirect';
  readonly auto_select?: boolean;
}

interface GoogleButtonConfiguration {
  readonly type?: 'standard' | 'icon';
  readonly theme?: 'outline' | 'filled_blue' | 'filled_black';
  readonly size?: 'large' | 'medium' | 'small';
  readonly text?: 'signin_with' | 'signup_with' | 'continue_with' | 'signin';
  readonly shape?: 'rectangular' | 'pill' | 'circle' | 'square';
  readonly logo_alignment?: 'left' | 'center';
  /** In pixels; GIS caps it at 400. */
  readonly width?: number;
}

interface GoogleAccountsId {
  initialize: (configuration: GoogleIdConfiguration) => void;
  renderButton: (parent: HTMLElement, options: GoogleButtonConfiguration) => void;
}

declare global {
  interface Window {
    google?: { accounts?: { id?: GoogleAccountsId } };
  }
}

const GIS_SCRIPT_URL = 'https://accounts.google.com/gsi/client';

let loading: Promise<GoogleAccountsId> | null = null;

/** The client id GIS was initialised with; it accepts one per page. */
let initialisedFor: string | null = null;

/**
 * Who receives the next credential.
 *
 * GIS takes its callback once, at `initialize`. Routing it through a mutable
 * handler lets a remounted button — React's development double-mount, or a
 * return visit to the sign-in page — receive the token without initialising
 * GIS a second time, which it warns against.
 */
let credentialHandler: ((idToken: string) => void) | null = null;

function loadGoogleIdentity(): Promise<GoogleAccountsId> {
  loading ??= new Promise<GoogleAccountsId>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = GIS_SCRIPT_URL;
    script.async = true;

    script.onload = () => {
      const id = window.google?.accounts?.id;

      if (id === undefined) {
        reject(new Error('Google Identity Services loaded without its accounts.id API.'));
      } else {
        resolve(id);
      }
    };

    script.onerror = () => {
      script.remove();
      reject(new Error('Google Identity Services could not be loaded.'));
    };

    document.head.appendChild(script);
  }).catch((error: unknown) => {
    // Forget the failure so the next attempt retries rather than replaying it.
    loading = null;
    throw error;
  });

  return loading;
}

/**
 * Renders Google's own sign-in button into `parent`.
 *
 * Google's button, not ours: GIS issues an ID token only through its rendered
 * button or One Tap, and One Tap can be suppressed by the browser after a
 * dismissal, which would leave the user with nothing to click.
 *
 * @returns A disposer that stops this caller receiving credentials.
 */
export async function renderGoogleButton(
  parent: HTMLElement,
  clientId: string,
  onCredential: (idToken: string) => void,
): Promise<() => void> {
  const id = await loadGoogleIdentity();

  if (initialisedFor !== clientId) {
    id.initialize({
      client_id: clientId,
      callback: (response) => {
        credentialHandler?.(response.credential);
      },
      // A popup keeps the SPA, and its in-memory state, alive throughout.
      ux_mode: 'popup',
      auto_select: false,
    });

    initialisedFor = clientId;
  }

  credentialHandler = onCredential;

  id.renderButton(parent, {
    type: 'standard',
    theme: 'filled_black',
    size: 'large',
    text: 'signin_with',
    shape: 'pill',
    logo_alignment: 'left',
    width: Math.min(400, Math.max(200, Math.round(parent.clientWidth))),
  });

  return () => {
    if (credentialHandler === onCredential) {
      credentialHandler = null;
    }
  };
}
