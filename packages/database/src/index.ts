import { PrismaClient } from '../generated/client';

export * from '../generated/client';

/**
 * Singleton Prisma client.
 *
 * In dev, Next.js / Nest hot-reload can instantiate many clients and exhaust
 * the Postgres connection pool. We cache one on `globalThis`.
 *
 * The generated client lives at `packages/database/generated/client`, one level
 * above both `src/` (dev) and `dist/` (build) so the relative import resolves
 * identically whether this file runs as source or compiled JS.
 */
const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log:
      process.env.NODE_ENV === 'development'
        ? ['query', 'warn', 'error']
        : ['warn', 'error'],
  });

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = prisma;
}

export default prisma;
