import { useEffect, useRef } from 'react';
import { Button } from '@/components/atoms/button';
import { CornerFrame } from '@/components/atoms/corner-frame';
import { MicroLabel } from '@/components/atoms/micro-label';
import { useAuth } from '@/features/auth/auth-context';
import { useIdleTimeout } from '@/features/auth/hooks/use-idle-timeout';
import { cn } from '@/lib/utils';

/**
 * Warns before the idle timeout signs the user out, and signs them out when it
 * elapses.
 *
 * Mounted once, high in the tree, so the warning reaches the user whatever they
 * are looking at. Renders nothing until the session is close to its deadline.
 *
 * A native `<dialog>` with `showModal()`, which gives focus trapping, the
 * top-layer backdrop and Escape handling without a focus-management library —
 * and the Escape key extends the session rather than dismissing the warning,
 * because quietly closing it would hide an imminent sign-out.
 */
export function IdleWarningDialog() {
  const { signOut } = useAuth();
  const { phase, remainingMs, staySignedIn } = useIdleTimeout();

  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;

    if (dialog === null) {
      return;
    }

    if (phase === 'warning' && !dialog.open) {
      dialog.showModal();
    }

    if (phase !== 'warning' && dialog.open) {
      dialog.close();
    }
  }, [phase]);

  useEffect(() => {
    if (phase === 'expired') {
      void signOut();
    }
  }, [phase, signOut]);

  if (phase !== 'warning') {
    return null;
  }

  const seconds = Math.ceil(remainingMs / 1000);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="idle-warning-title"
      onCancel={(event) => {
        // Escape extends the session instead of dismissing the warning.
        event.preventDefault();
        staySignedIn();
      }}
      className={cn(
        'm-auto w-full max-w-sm hud-panel glass-edge p-0',
        'backdrop:bg-hud-void/80 backdrop:backdrop-blur-sm',
        'animate-scale-in',
      )}
    >
      <div className="relative px-6 py-6">
        <CornerFrame corners={['tl', 'br']} tone="warn" size={16} strong />

        <MicroLabel as="h2" className="text-state-warn">
          Session idle
        </MicroLabel>

        <p id="idle-warning-title" className="mt-3 text-sm leading-relaxed text-hud-text/85">
          You will be signed out in{' '}
          <span
            className="font-mono font-semibold text-state-warn"
            // Announced as it changes, but politely: an assertive live region
            // would interrupt the user every second.
            aria-live="polite"
          >
            {seconds}s
          </span>{' '}
          for inactivity.
        </p>

        <div className="mt-6 flex gap-2">
          <Button
            variant="default"
            className="flex-1"
            onClick={staySignedIn}
            // Focused on open so Enter keeps the session, which is what a user
            // reaching for the keyboard almost always wants.
            autoFocus
          >
            Stay signed in
          </Button>

          <Button
            variant="outline"
            onClick={() => {
              void signOut();
            }}
          >
            Sign out
          </Button>
        </div>
      </div>
    </dialog>
  );
}
