import path from 'node:path';

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Shared workspace packages ship TS source; let Next transpile them.
  transpilePackages: ['@mindos/shared'],
  // Emit a self-contained server bundle for the container image. Affects
  // `next build` only — `next dev` is unchanged.
  output: 'standalone',
  // File tracing has to start at the monorepo root, otherwise the standalone
  // output misses the linked workspace packages under ../../packages.
  outputFileTracingRoot: path.join(import.meta.dirname, '../../'),
  experimental: {
    optimizePackageImports: ['lucide-react'],
  },
};

export default nextConfig;
