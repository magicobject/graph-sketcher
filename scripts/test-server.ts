// Serves dist/ at /graph-sketcher/ for the browser tests, with the course site's security header (spec 5.3).
// Run it as `node scripts/test-server.ts`. It listens on this computer only.
import { readFileSync, realpathSync, statSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { extname, isAbsolute, join, relative, resolve, sep } from 'node:path';

export const APP_PATH = '/graph-sketcher/';
/** Set GS_TEST_PORT to run the tests in two copies of the repo at once. */
export const TEST_PORT = Number(process.env['GS_TEST_PORT'] ?? 4823);

const SECURITY_HEADER = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'";

const CONTENT_TYPES: ReadonlyMap<string, string> = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.woff2', 'font/woff2'],
  ['.txt', 'text/plain; charset=utf-8'],
]);

function isWithin(folder: string, path: string): boolean {
  const fromFolder = relative(folder, path);
  return fromFolder !== '..' && !fromFolder.startsWith(`..${sep}`) && !isAbsolute(fromFolder);
}

/** The file a request asks for, or null if there is none inside the folder. */
function fileInside(folder: string, encodedName: string): string | null {
  try {
    const asked = resolve(folder, decodeURIComponent(encodedName) || 'index.html');
    // Checked as text before the disk is touched: merely looking up "\\\\computer\\share" makes Windows contact it.
    if (!isWithin(resolve(folder), asked)) return null;
    // And again once links have been followed.
    const path = realpathSync(asked);
    return isWithin(realpathSync(folder), path) && statSync(path).isFile() ? path : null;
  } catch {
    // A badly encoded name, a NUL, or no such file.
    return null;
  }
}

export function createTestServer(distFolder: string): Server {
  return createServer((request, response) => {
    response.setHeader('Content-Security-Policy', SECURITY_HEADER);
    const [requestPath = ''] = (request.url ?? '').split('?');
    if (requestPath === APP_PATH.slice(0, -1)) {
      response.writeHead(301, { Location: APP_PATH }).end();
      return;
    }
    const file = requestPath.startsWith(APP_PATH) ? fileInside(distFolder, requestPath.slice(APP_PATH.length)) : null;
    if (file === null) {
      response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Not found');
      return;
    }
    response.writeHead(200, { 'Content-Type': CONTENT_TYPES.get(extname(file)) ?? 'application/octet-stream' }).end(readFileSync(file));
  });
}

if (import.meta.main) {
  createTestServer(join(import.meta.dirname, '..', 'dist')).listen(TEST_PORT, '127.0.0.1', () => {
    console.log(`http://127.0.0.1:${TEST_PORT}${APP_PATH}`);
  });
}
