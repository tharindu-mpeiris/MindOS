import type { ReactNode } from 'react';
import { SignInCard } from '@/components/organisms/sign-in-card';
import { AuthShell } from '@/components/templates/auth-shell';
import type { SignInOption } from '@/features/auth/types';

/**
 * The sign-in screen.
 *
 * Presentational, like every page in this layer: the shell and the card, with
 * no knowledge of where the providers came from. The container above it owns
 * the query and the navigation state.
 */
export function SignInPage({
  providers,
  isLoading,
  notice,
  navigatingTo,
  onProviderSelected,
  unreachable,
  children,
}: {
  providers: readonly SignInOption[];
  isLoading: boolean;
  notice?: { label: string; message: string } | undefined;
  navigatingTo?: string | undefined;
  onProviderSelected: (provider: SignInOption) => void;
  unreachable?: boolean | undefined;
  /** Provider-rendered sign-in controls, passed through to the card. */
  children?: ReactNode;
}) {
  return (
    <AuthShell>
      <SignInCard
        providers={providers}
        isLoading={isLoading}
        notice={notice}
        navigatingTo={navigatingTo}
        onProviderSelected={onProviderSelected}
        unreachable={unreachable}
      >
        {children}
      </SignInCard>
    </AuthShell>
  );
}
