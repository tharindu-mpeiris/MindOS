import { fileURLToPath, URL } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

/**
 * Tailwind runs as a Vite plugin, not through PostCSS. In v4 that is the
 * supported path and it skips the PostCSS pipeline entirely, so there is no
 * `postcss.config.mjs` and no `tailwind.config.ts` — the theme is declared in
 * CSS (`src/styles/globals.css`).
 */
export default defineConfig({
  plugins: [react(), tailwindcss()],

  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },

  server: {
    port: 5173,
    strictPort: true,

    /**
     * The API is proxied rather than called cross-origin in development.
     *
     * The refresh token is an http-only cookie scoped to `/api/auth`. Served
     * through the same origin as the app, the browser attaches it without
     * third-party-cookie rules applying — which is what stops the refresh call
     * failing silently in a browser that blocks them.
     */
    proxy: {
      '/api': {
        target: 'http://localhost:5080',
        changeOrigin: true,
      },
      '/hubs': {
        target: 'http://localhost:5080',
        changeOrigin: true,
        ws: true,
      },
    },
  },

  build: {
    // Source maps in production: the bundle is already public, and without
    // them a reported error is a stack of minified identifiers.
    sourcemap: true,

    // Two pages: the app, and the redirect target for MSAL's sign-in popup,
    // which must exist as a real page at a URL registered with Microsoft.
    rolldownOptions: {
      input: {
        main: fileURLToPath(new URL('./index.html', import.meta.url)),
        authRedirect: fileURLToPath(new URL('./auth-redirect.html', import.meta.url)),
      },
    },
  },
});
