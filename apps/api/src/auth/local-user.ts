import { prisma } from '@mindos/database';
import type { SessionUser } from '@mindos/shared';

/**
 * Single-user mode: authentication is disabled, so every request is attributed
 * to one local user row. The row must exist because every domain table
 * (chats, messages, graph nodes, …) has a FK to `users.id`.
 *
 * `ensureLocalUser()` runs once at boot and caches the resolved user; the
 * synchronous `getLocalUser()` is what the `@CurrentUser()` decorator and the
 * WebSocket handshake read afterwards.
 */
const LOCAL_USER_EMAIL = process.env.LOCAL_USER_EMAIL ?? 'demo@mindos.dev';
const LOCAL_USER_NAME = process.env.LOCAL_USER_NAME ?? 'Demo User';

let cached: SessionUser | null = null;

export async function ensureLocalUser(): Promise<SessionUser> {
  const row = await prisma.user.upsert({
    where: { email: LOCAL_USER_EMAIL },
    update: {},
    create: {
      email: LOCAL_USER_EMAIL,
      name: LOCAL_USER_NAME,
      emailVerified: true,
      settings: { create: {} },
    },
  });

  cached = {
    id: row.id,
    email: row.email,
    name: row.name,
    image: row.image,
    role: row.role as 'USER' | 'ADMIN',
    emailVerified: row.emailVerified,
  };
  return cached;
}

export function getLocalUser(): SessionUser {
  if (!cached) {
    // ensureLocalUser() is awaited in bootstrap before the server listens.
    throw new Error('Local user not initialized — ensureLocalUser() not run');
  }
  return cached;
}

export function getLocalUserId(): string {
  return getLocalUser().id;
}
