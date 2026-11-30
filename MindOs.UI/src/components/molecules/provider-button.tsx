import { ProviderMark } from '@/components/atoms/provider-mark';
import { Spinner } from '@/components/atoms/spinner';
import { cn } from '@/lib/utils';
import type { SignInOption } from '@/features/auth/types';

/**
 * One external sign-in button.
 *
 * A real anchor, not a button with an onClick. Starting the OAuth round trip is
 * a full-page navigation to the API, which issues the redirect to the provider;
 * doing it with `fetch` would follow the redirect in the background and never
 * show the user the provider's consent screen.
 *
 * `href` comes from the server, so the set of providers and the paths they use
 * are decided in one place rather than mirrored in the client. A client-side
 * provider has no path and renders as a button instead: its click opens the
 * provider's popup, which is an action rather than a navigation.
 */
export function ProviderButton({
  provider,
  /** Disables every button while one navigation is already underway. */
  busy = false,
  onNavigate,
}: {
  provider: SignInOption;
  busy?: boolean;
  onNavigate: () => void;
}) {
  const className = cn(
    'group relative flex h-12 w-full items-center justify-center gap-3 rounded-xl',
    'border border-hud-line/25 bg-white/[0.04]',
    'text-sm font-medium text-hud-strong',
    'transition-all duration-150',
    'hover:border-accent2/40 hover:bg-white/[0.07]',
    'focus-visible:outline-none',
    'active:scale-[0.98]',
    busy && 'pointer-events-none opacity-50',
  );

  const content = (
    <>
      {busy ? (
        <Spinner size={16} className="text-accent2" />
      ) : (
        <ProviderMark provider={provider.provider} size={18} />
      )}

      <span>{provider.displayName}</span>

      {/* A hairline that lights on hover, so the row reads as a target
          without adding a border that shifts the layout. */}
      <span
        aria-hidden
        className={cn(
          'pointer-events-none absolute inset-x-4 bottom-0 h-px',
          'bg-gradient-to-r from-transparent via-accent2/50 to-transparent',
          'opacity-0 transition-opacity duration-200 group-hover:opacity-100',
        )}
      />
    </>
  );

  if (provider.challengePath === undefined) {
    return (
      <button type="button" onClick={onNavigate} disabled={busy} className={className}>
        {content}
      </button>
    );
  }

  return (
    <a href={provider.challengePath} onClick={onNavigate} aria-disabled={busy} className={className}>
      {content}
    </a>
  );
}
