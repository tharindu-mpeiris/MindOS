/// <reference types="vite/client" />

/**
 * The environment variables this client reads.
 *
 * Declared rather than left to Vite's index signature, which types every
 * lookup as `any`. That `any` then spreads through everything it touches —
 * `env.apiBaseUrl` in a template string, the arguments to the parsers — and
 * type-aware linting flags each one. Naming them here types them as strings
 * and lets the reads use dot notation.
 */
interface ImportMetaEnv {
  readonly VITE_API_BASE_URL?: string;
  readonly VITE_ACTIVITY_HEARTBEAT_MS?: string;
  readonly VITE_ENABLE_QUERY_DEVTOOLS?: string;
  readonly VITE_GOOGLE_CLIENT_ID?: string;
  readonly VITE_MICROSOFT_CLIENT_ID?: string;
  readonly VITE_MICROSOFT_TENANT?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv & {
    readonly DEV: boolean;
    readonly PROD: boolean;
    readonly MODE: string;
  };
}
