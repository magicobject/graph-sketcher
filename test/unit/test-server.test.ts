// The server behind the browser tests: the course site's security header, and nothing outside dist/.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { get, type IncomingHttpHeaders } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { createTestServer } from '../../scripts/test-server.ts';

const folder = mkdtempSync(join(tmpdir(), 'graph-sketcher-server-'));
mkdirSync(join(folder, 'dist'));
writeFileSync(join(folder, 'dist', 'index.html'), 'the page');
writeFileSync(join(folder, 'secret.txt'), 'outside dist');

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
