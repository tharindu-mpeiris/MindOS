/**
 * User identity contract. Authentication is disabled — the API runs in
 * single-user mode and resolves one local user for every request — so there are
 * no sign-in/sign-up payloads here, only the shape of the current user.
 */
export interface SessionUser {
  id: string;
  email: string;
  name: string | null;
  image: string | null;
  role: 'USER' | 'ADMIN';
  emailVerified: boolean;
}
