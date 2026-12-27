import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import type { Session } from 'electron';
import { app, protocol } from 'electron';

const SCHEME = 'pup';
const ORIGIN = `${SCHEME}://app`;
const RENDERER_ROOT = resolve(import.meta.dirname, '../renderer');

export type PageName = 'overlay' | 'toolbar' | 'settings';

/** Set by electron-vite during development only. A packaged app always ignores it. */
const devServer = app.isPackaged ? undefined : process.env['ELECTRON_RENDERER_URL'];

export const pageUrl = (page: PageName): string => `${devServer ?? ORIGIN}/${page}/index.html`;

const CONTENT_SECURITY_POLICY = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

/** Must run before the app is ready. */
export function lockDownApp(): void {
  // Chromium has background requests of its own that never reach a session's request filter.
  app.commandLine.appendSwitch('host-resolver-rules', 'MAP * ~NOTFOUND, EXCLUDE localhost');
  // Electron answers page requests with Node's fetch classes, which Node loads on first use.
  // That can fail once the app is running and would leave every window empty, so load them now.
  void new Response(null);
  protocol.registerSchemesAsPrivileged([
    { scheme: SCHEME, privileges: { standard: true, secure: true } },
  ]);
}

async function serveFile(url: string): Promise<Response> {
  const { host, pathname } = new URL(url);
  const file = resolve(RENDERER_ROOT, `.${decodeURIComponent(pathname)}`);
  const type = CONTENT_TYPES[extname(file)];
  if (host !== 'app' || !type || !file.startsWith(RENDERER_ROOT + sep)) {
    return new Response(null, { status: 404 });
  }
  try {
    return new Response(new Uint8Array(await readFile(file)), {
      headers: {
        'Content-Type': type,
        'Content-Security-Policy': CONTENT_SECURITY_POLICY,
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch {
    return new Response(null, { status: 404 });
  }
}

export const isAppUrl = (url: string): boolean =>
  url.startsWith(`${ORIGIN}/`) || (devServer !== undefined && url.startsWith(`${devServer}/`));

function isAllowedRequest(url: string): boolean {
  if (isAppUrl(url) || /^(?:data|blob|devtools):/.test(url)) return true;
  // Vite's hot reload socket shares the dev server's address.
  return devServer !== undefined && url.startsWith(devServer.replace(/^http/, 'ws'));
}

/** Serves the app's own files and refuses every other request, permission and navigation. */
export function secureSession(session: Session): void {
  session.protocol.handle(SCHEME, ({ url }) => serveFile(url));
  session.webRequest.onBeforeRequest(({ url }, callback) => {
    callback({ cancel: !isAllowedRequest(url) });
  });
  session.setPermissionRequestHandler((_contents, _permission, callback) => {
    callback(false);
  });
  session.setPermissionCheckHandler(() => false);
  // Turning the spell checker off isn't enough: its dictionary would still be downloaded.
  session.setSpellCheckerLanguages([]);
  session.setSpellCheckerEnabled(false);
  app.on('web-contents-created', (_event, contents) => {
    contents.setWindowOpenHandler(() => ({ action: 'deny' }));
    contents.on('will-navigate', (event) => {
      event.preventDefault();
    });
    contents.on('will-attach-webview', (event) => {
      event.preventDefault();
    });
  });
}
