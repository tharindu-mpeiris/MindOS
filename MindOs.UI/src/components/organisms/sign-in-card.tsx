import type { ReactNode } from 'react';
import { CornerFrame } from '@/components/atoms/corner-frame';
import { MicroLabel } from '@/components/atoms/micro-label';
import { Spinner } from '@/components/atoms/spinner';
import { StatusDot } from '@/components/atoms/status-dot';
import { Wordmark } from '@/components/atoms/wordmark';
import { Notice } from '@/components/molecules/notice';
import { ProviderButton } from '@/components/molecules/provider-button';
import { cn } from '@/lib/utils';
import type { SignInOption } from '@/features/auth/types';

/**
 * The sign-in panel.
 *
 * Presentational: it renders what it is given and reports the one interaction
 * it has. Which providers exist, whether a message should be shown and what it
 * says are all decided by the container, so this component can be looked at in
 * isolation without a server.
 */
export function SignInCard({
  providers,
  isLoading,
  /** A message explaining why the user is here, if there is one. */
  notice,
  /** Set while a provider navigation is underway. */
  navigatingTo,
  onProviderSelected,
  /** Shown when the API could not be reached at all. */
  unreachable = false,
  /**
   * Sign-in controls a provider SDK renders itself — Google's button — placed
   * ahead of the provider buttons.
   */
  children,
}: {
  providers: readonly SignInOption[];
  isLoading: boolean;
  notice?: { label: string; message: string } | undefined;
  navigatingTo?: string | undefined;
  onProviderSelected: (provider: SignInOption) => void;
  unreachable?: boolean | undefined;
  children?: ReactNode;
}) {
  return (
    <section
      className={cn(
        'relative w-full max-w-[26rem] hud-panel glass-edge',
        'animate-scale-in px-7 pb-8 pt-9',
      )}
      aria-labelledby="sign-in-heading"
    >
      <CornerFrame corners={['tl', 'tr', 'bl', 'br']} size={18} strong />

      <header className="flex flex-col items-center gap-5 text-center">
        <SignInOrb />

        <div className="space-y-2">
          <Wordmark size="lg" />
          <MicroLabel as="h1" className="block" size="md">
            Mission Control Access
          </MicroLabel>
        </div>

        <p id="sign-in-heading" className="max-w-[22rem] text-sm leading-relaxed text-hud-text/70">
          Sign in to reach your agent, your memory, and the live mission HUD.
        </p>
      </header>

      <div className="mt-7 space-y-3">
        {notice !== undefined && (
          <Notice label={notice.label} tone="warn">
            {notice.message}
          </Notice>
        )}

        {unreachable && (
          <Notice label="Offline" tone="danger">
            The MindOS service is not responding. Check that it is running, then reload.
          </Notice>
        )}

        {isLoading && (
          <div
            className="flex h-12 items-center justify-center gap-3 rounded-xl border border-hud-line/20"
            role="status"
          >
            <Spinner size={14} className="text-accent2" />
            <MicroLabel>Checking available providers</MicroLabel>
          </div>
        )}

        {!isLoading && !unreachable && providers.length === 0 && children === undefined && (
          <Notice label="Not configured" tone="warn">
            No sign-in providers are configured. Add Google or Microsoft credentials to the
            client .env or the service configuration, then reload.
          </Notice>
        )}

        {children}

        {providers.map((provider) => (
          <ProviderButton
            key={provider.provider}
            provider={provider}
            busy={navigatingTo === provider.provider}
            onNavigate={() => {
              onProviderSelected(provider);
            }}
          />
        ))}
      </div>

      <footer className="mt-7 flex items-center justify-center gap-2 border-t border-hud-line/15 pt-5">
        <StatusDot tone={unreachable ? 'danger' : 'ok'} live={!unreachable} />
        <MicroLabel size="sm">
          {unreachable ? 'Service unreachable' : 'Sandbox isolation held'}
        </MicroLabel>
      </footer>
    </section>
  );
}

/**
 * The agent's presence ring above the wordmark.
 *
 * Decorative, and the one piece of motion on this screen — it is what makes the
 * login page read as part of the HUD rather than as a generic form bolted onto
 * the front of it. Transform and opacity only, so it composites on the GPU and
 * the global reduced-motion rule stops it cleanly.
 */
function SignInOrb() {
  return (
    <span aria-hidden className="relative flex h-16 w-16 items-center justify-center">
      <span className="absolute inset-0 rounded-full border border-accent2/30" />
      <span className="absolute inset-0 animate-hud-ring rounded-full border border-accent2/40" />
      <span className="absolute inset-[18%] rounded-full bg-accent2/10 shadow-hud-glow" />
      <span className="relative h-2.5 w-2.5 animate-hud-pulse rounded-full bg-accent2" />
    </span>
  );
}
