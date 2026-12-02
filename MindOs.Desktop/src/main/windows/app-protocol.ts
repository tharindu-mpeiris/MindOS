/**
 * Serves the built renderer from `app://mindos/` instead of `file://`.
 *
 * A custom, secure origin gives the pages a real origin for CSP and permissions, and keeps
 * `file://` (which can read any local file) out of the picture.
 */
import { join, normalize, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { net, protocol } from 'electron';

const SCHEME = 'app';

/** Register the scheme's privileges. Must run before the app is ready. */
export function registerAppScheme(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } },
  ]);
}

/** Serve `out/renderer` on the scheme. Call once the app is ready. */
export function serveRenderer(): void {
  const root = normalize(join(__dirname, '../renderer'));
  protocol.handle(SCHEME, (request) => {
    const { pathname } = new URL(request.url);
    const file = normalize(join(root, decodeURIComponent(pathname)));
    // Refuse anything that escapes the renderer folder (path traversal).
    if (!file.startsWith(root + sep)) return new Response('Not found', { status: 404 });
    return net.fetch(pathToFileURL(file).toString());
  });
}
