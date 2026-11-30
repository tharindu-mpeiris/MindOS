import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { Notice } from '@/components/molecules/notice';
import { renderGoogleButton } from '@/features/auth/lib/google-identity';
import { cn } from '@/lib/utils';

/**
 * Google's sign-in button, rendered by Google Identity Services.
 *
 * Lives in the feature rather than the component layers because it is bound to
 * the SDK: GIS draws the button itself, inside an iframe, and calls back with
 * the ID token when the user picks an account.
 */
export function GoogleSignInButton({
  clientId,
  /** Disables the button while a sign-in is already being completed. */
  busy = false,
  onCredential,
}: {
  clientId: string;
  busy?: boolean;
  onCredential: (idToken: string) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const [unavailable, setUnavailable] = useState(false);

  // Read at call time, so a new handler from the parent is used without
  // re-rendering Google's button.
  const handleCredential = useEffectEvent((idToken: string) => {
    onCredential(idToken);
  });

  useEffect(() => {
    const element = container.current;

    if (element === null) {
      return;
    }

    let cancelled = false;
    let dispose: (() => void) | undefined;

    renderGoogleButton(element, clientId, (idToken) => {
      handleCredential(idToken);
    }).then(
      (disposer) => {
        if (cancelled) {
          disposer();
        } else {
          dispose = disposer;
        }
      },
      () => {
        // Blocked by an extension, offline, or a CSP — say so rather than
        // leaving an empty gap where the button should be.
        if (!cancelled) {
          setUnavailable(true);
        }
      },
    );

    return () => {
      cancelled = true;
      dispose?.();
    };
  }, [clientId]);

  if (unavailable) {
    return (
      <Notice label="Google unavailable" tone="warn">
        Google sign-in could not be loaded. Check that accounts.google.com is reachable, then
        reload.
      </Notice>
    );
  }

  return (
    <div
      ref={container}
      aria-busy={busy}
      // Height reserved up front so the card does not jump when GIS paints.
      className={cn(
        'flex h-12 w-full items-center justify-center',
        busy && 'pointer-events-none opacity-50',
      )}
    />
  );
}
