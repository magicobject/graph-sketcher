// The server behind the browser tests: the course site's security header, and nothing outside dist/.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { get, type IncomingHttpHeaders } from 'node:http';
import { connect, createServer as createSocketServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { createTestServer } from '../../scripts/test-server.ts';

const folder = mkdtempSync(join(tmpdir(), 'graph-sketcher-server-'));
mkdirSync(join(folder, 'dist'));
writeFileSync(join(folder, 'dist', 'index.html'), 'the page');
writeFileSync(join(folder, 'secret.txt'), 'outside dist');
// A link to a folder, inside dist but leading out of it. "junction" needs no special rights on Windows; elsewhere the
// type is ignored and an ordinary link is made.
mkdirSync(join(folder, 'elsewhere'));
writeFileSync(join(folder, 'elsewhere', 'secret.txt'), 'outside dist');
symlinkSync(join(folder, 'elsewhere'), join(folder, 'dist', 'linked'), 'junction');

const server = createTestServer(join(folder, 'dist'));
let port = 0;
before(async () => {
  await new Promise<void>((listening) => server.listen(0, '127.0.0.1', listening));
  const address = server.address();
  assert.ok(address !== null && typeof address !== 'string');
  port = address.port;
});
after(() => {
  server.close();
  rmSync(folder, { recursive: true });
});

interface Answer { readonly status: number | undefined; readonly headers: IncomingHttpHeaders; readonly body: string }

/** Sends the path exactly as written: fetch() would tidy away the ".." first. */
function ask(path: string): Promise<Answer> {
  return new Promise((answered, failed) => {
    get({ host: '127.0.0.1', port, path }, (response) => {
      let body = '';
      response.on('data', (chunk) => (body += String(chunk)));
      response.on('end', () => answered({ status: response.statusCode, headers: response.headers, body }));
    }).on('error', failed);
  });
}

const HEADER = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'";

test('serves the page at /graph-sketcher/ with the security header, whatever the query', async () => {
  for (const path of ['/graph-sketcher/', '/graph-sketcher/index.html', '/graph-sketcher/?x=1']) {
    const answer = await ask(path);
    assert.equal(answer.status, 200, path);
    assert.equal(answer.body, 'the page', path);
    assert.equal(answer.headers['content-security-policy'], HEADER, path);
    assert.equal(answer.headers['content-type'], 'text/html; charset=utf-8', path);
  }
});

test('adds the closing slash, so that relative addresses work', async () => {
  const answer = await ask('/graph-sketcher');
  assert.equal(answer.status, 301);
  assert.equal(answer.headers.location, '/graph-sketcher/');
});

test('never serves a file outside dist', async () => {
  const attempts = [
    '/secret.txt', '/graph-sketcher/../secret.txt', '/graph-sketcher/%2e%2e/secret.txt', '/graph-sketcher/..%2fsecret.txt',
    '/graph-sketcher/..%5csecret.txt', `/graph-sketcher/${encodeURIComponent(join(folder, 'secret.txt'))}`,
    '/graph-sketcher/%00', '/graph-sketcher/%E0%A4', '/graph-sketcher/missing.js', '/graph-sketcher/.',
  ];
  for (const path of attempts) {
    const answer = await ask(path);
    assert.equal(answer.status, 404, path);
    assert.doesNotMatch(answer.body, /outside dist/, path);
    assert.equal(answer.headers['content-security-policy'], HEADER, path);
  }
});

test('never follows a link inside dist to a file outside it', async () => {
  const answer = await ask('/graph-sketcher/linked/secret.txt');
  assert.equal(answer.status, 404);
  assert.doesNotMatch(answer.body, /outside dist/);
});

test('refuses the address of another computer at once, without trying to reach it', async () => {
  // On Windows these name a share on another machine (192.0.2.x is reserved for examples, so nothing answers).
  for (const path of ['/graph-sketcher/%5C%5C192.0.2.1%5Cs%5Cx', '/graph-sketcher/%2F%2F192.0.2.1%2Fs%2Fx']) {
    const startedMs = performance.now();
    const answer = await ask(path);
    assert.equal(answer.status, 404, path);
    const tookMs = Math.round(performance.now() - startedMs);
    assert.ok(tookMs < 1000, path + ' took ' + tookMs + ' ms');
  }
});

/** A port that was free a moment ago. */
async function freePort(): Promise<number> {
  const probe = createSocketServer();
  probe.listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const address = probe.address();
  assert.ok(address !== null && typeof address !== 'string');
  probe.close();
  return address.port;
}

/** Whether something accepts a connection at this address. */
function answers(host: string, onPort: number): Promise<boolean> {
  return new Promise((decided) => {
    const socket = connect({ host, port: onPort });
    socket.setTimeout(2000);
    const finish = (accepted: boolean): void => {
      socket.destroy();
      decided(accepted);
    };
    socket.on('connect', () => finish(true)).on('error', () => finish(false)).on('timeout', () => finish(false));
  });
}

test('run as a program, listens on 127.0.0.1 only', async () => {
  const chosenPort = await freePort();
  const programPath = join(import.meta.dirname, '..', '..', 'scripts', 'test-server.ts');
  const program = spawn(process.execPath, [programPath], { env: { GS_TEST_PORT: String(chosenPort) } });
  try {
    await once(program.stdout, 'data');
    assert.equal(await answers('127.0.0.1', chosenPort), true);
    // Other addresses of this computer: a server listening on every address would answer them.
    assert.equal(await answers('127.0.0.2', chosenPort), false, '127.0.0.2');
    assert.equal(await answers('::1', chosenPort), false, '::1');
  } finally {
    program.kill();
  }
});
