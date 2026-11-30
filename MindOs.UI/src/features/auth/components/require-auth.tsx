import type { ReactNode } from 'react';
import { Navigate } from 'react-router-dom';
import { MicroLabel } from '@/components/atoms/micro-label';
import { Spinner } from '@/components/atoms/spinner';
import { AuthShell } from '@/components/templates/auth-shell';
import { useAuth } from '@/features/auth/auth-context';

/**
 * Gates a route behind a session.
 *
 * The `initialising` case is handled separately and deliberately. On a reload
 * the client has no access token until the first refresh returns, and treating
 * that as signed-out would redirect an authenticated user to the login page
 * for a few hundred milliseconds on every refresh — and lose whatever route
 * they were on.
 */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { status } = useAuth();

  if (status === 'initialising') {
    return (
      <AuthShell>
        <div className="flex flex-col items-center gap-4" role="status">
          <Spinner size={22} className="text-accent2" />
          <MicroLabel>Restoring session</MicroLabel>
        </div>
      </AuthShell>
    );
  }

  if (status === 'anonymous') {
    return <Navigate to="/signin" replace />;
  }

  return children;
}
