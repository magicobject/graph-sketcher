// The wiring of cli/sketch.ts: what it writes, what it starts and what it prints. Each run is of a copy of the sources in a temporary
// folder with a fake built copy, and a preloaded stub replaces child_process.spawn, so no browser ever opens.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { browserCommandFor } from '../../cli/open.ts';
import { withTemporaryFolder } from './temporary-folder.ts';

const REPO_ROOT = join(import.meta.dirname, '..', '..');

/** Preloaded with node -r. Each call to spawn is written to a log file as the program and its arguments, and no program is started. SKETCH_STUB_FAIL=1 makes it fail to start. */
const SPAWN_STUB = `
const childProcess = require('node:child_process');
const fs = require('node:fs');
const { EventEmitter } = require('node:events');
const { syncBuiltinESMExports } = require('node:module');
childProcess.spawn = (program, programArguments, options) => {
  fs.appendFileSync(process.env.SKETCH_STUB_LOG, JSON.stringify({ argv: [program, ...programArguments], shell: options.shell === true }) + '\\n');
  const child = new EventEmitter();
  child.unref = () => {};
  process.nextTick(() => {
    if (process.env.SKETCH_STUB_FAIL === '1') child.emit('error', new Error('the stub cannot start a program'));
    else child.emit('spawn');
  });
  return child;
};
for (const otherWay of ['exec', 'execFile', 'execSync', 'execFileSync', 'spawnSync', 'fork']) {
  childProcess[otherWay] = () => { throw new Error('the stub lets no program start: ' + otherWay); };
}
syncBuiltinESMExports();
`;

interface Installation {
  readonly folder: string;
  readonly builtIndexAddress: string;
  readonly openingPagePath: string;
  readonly logPath: string;
}

/** A copy of the sources in the folder, with a stub, and with a fake built copy when asked for. The folder is the real path, so addresses match. */
function installIn(folder: string, withBuild: boolean): Installation {
  const realFolder = realpathSync(folder);
  cpSync(join(REPO_ROOT, 'src'), join(realFolder, 'src'), { recursive: true });
  cpSync(join(REPO_ROOT, 'cli'), join(realFolder, 'cli'), { recursive: true });
  copyFileSync(join(REPO_ROOT, 'package.json'), join(realFolder, 'package.json'));
  writeFileSync(join(realFolder, 'stub.cjs'), SPAWN_STUB);
  if (withBuild) {
    mkdirSync(join(realFolder, 'dist'));
    writeFileSync(join(realFolder, 'dist', 'index.html'), '<!doctype html>\n');
  }
  return {
    folder: realFolder,
    builtIndexAddress: pathToFileURL(join(realFolder, 'dist', 'index.html')).href,
    openingPagePath: join(realFolder, 'dist', 'open.html'),
    logPath: join(realFolder, 'spawn.log'),
  };
}

function runSketch(installation: Installation, words: readonly string[], options: { readonly failToStart?: boolean } = {}) {
  return spawnSync(process.execPath, ['-r', join(installation.folder, 'stub.cjs'), join(installation.folder, 'cli', 'sketch.ts'), ...words], {
    cwd: installation.folder,
    encoding: 'utf8',
    env: { ...process.env, SKETCH_STUB_LOG: installation.logPath, SKETCH_STUB_FAIL: options.failToStart === true ? '1' : '0' },
  });
}

/** What each stubbed spawn was asked to run: the program and its arguments, and whether a shell was used. */
function spawnCallsIn(installation: Installation): readonly unknown[] {
  if (!existsSync(installation.logPath)) return [];
  return readFileSync(installation.logPath, 'utf8').split('\n').filter((line) => line !== '').map((line) => JSON.parse(line));
}

const CURVE = 'x^2';
const CURVE_IN_ADDRESS = 'v=1&line=x^2';

test('the sketch file starts with its shebang line, so the built file runs on a Mac or Linux', () => {
  assert.equal(readFileSync(join(REPO_ROOT, 'cli', 'sketch.ts'), 'utf8').split('\n')[0], '#!/usr/bin/env node');
});

test('a local address with curves is opened through the opening page, which holds the full address', () => withTemporaryFolder('sketch-wiring-', (folder) => {
  const installation = installIn(folder, true);
  const result = runSketch(installation, [CURVE]);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, '');
  assert.equal(result.stderr, '');

  const openingPageAddress = pathToFileURL(installation.openingPagePath).href;
  const expectedCommand = browserCommandFor(process.platform, openingPageAddress);
  assert.ok(expectedCommand !== null, 'this system has a browser command');
  assert.deepEqual(spawnCallsIn(installation), [{ argv: [expectedCommand.program, ...expectedCommand.programArguments], shell: false }]);
  assert.ok(expectedCommand.programArguments.at(-1)?.endsWith("/dist/open.html"), "the browser is given the opening page");

  const openingPage = readFileSync(installation.openingPagePath, 'utf8');
  assert.ok(openingPage.includes(`${installation.builtIndexAddress}#${CURVE_IN_ADDRESS}`), 'the page moves on to the full address with its curves');
}));

test('a bare command opens the built index directly, and writes no opening page', () => withTemporaryFolder('sketch-wiring-', (folder) => {
  const installation = installIn(folder, true);
  const result = runSketch(installation, []);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(existsSync(installation.openingPagePath), false);
  const expectedCommand = browserCommandFor(process.platform, installation.builtIndexAddress);
  assert.ok(expectedCommand !== null);
  assert.deepEqual(spawnCallsIn(installation), [{ argv: [expectedCommand.program, ...expectedCommand.programArguments], shell: false }]);
}));

test('a missing build opens nothing and exits 1, saying to run npm run build', () => withTemporaryFolder('sketch-wiring-', (folder) => {
  const installation = installIn(folder, false);
  const result = runSketch(installation, [CURVE]);
  assert.equal(result.status, 1);
  assert.equal(result.stdout, '');
  assert.match(result.stderr, /npm run build/);
  assert.deepEqual(spawnCallsIn(installation), []);
}));

test('a browser that cannot be started prints the full address on stdout, a plain message on stderr, and exits 1', () => withTemporaryFolder('sketch-wiring-', (folder) => {
  const installation = installIn(folder, true);
  const result = runSketch(installation, [CURVE], { failToStart: true });
  assert.equal(result.status, 1);
  assert.equal(result.stdout.trimEnd(), `${installation.builtIndexAddress}#${CURVE_IN_ADDRESS}`);
  assert.match(result.stderr, /^Could not start your browser\./);
  assert.doesNotMatch(result.stderr, /\n\s+at /, 'no stack trace');
}));

test('an opening page that cannot be written prints the same as a browser that cannot be started, and starts nothing', () => withTemporaryFolder('sketch-wiring-', (folder) => {
  const installation = installIn(folder, true);
  mkdirSync(installation.openingPagePath);
  const result = runSketch(installation, [CURVE]);
  assert.equal(result.status, 1);
  assert.equal(result.stdout.trimEnd(), `${installation.builtIndexAddress}#${CURVE_IN_ADDRESS}`);
  assert.match(result.stderr, /^Could not start your browser\./);
  assert.doesNotMatch(result.stderr, /\n\s+at /, 'no stack trace');
  assert.doesNotMatch(result.stderr, /EISDIR|Error/, 'no system error text');
  assert.deepEqual(spawnCallsIn(installation), []);
}));
