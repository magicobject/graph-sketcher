// Rules about the repo itself. These always run.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { test } from 'node:test';
import { CHECKSUM_FILE, currentChecksums, REPO_ROOT } from '../support/checksums.ts';
import { deliveredIds } from '../support/package-test.ts';

const IGNORED_FOLDERS = new Set(['node_modules', 'dist', 'dist-cli', '.git', 'test-results', 'playwright-report', '__pycache__']);
const TEXT_FILE = /\.(ts|js|mjs|json|md|html|css|svg|yml|py)$/;

function textFiles(folder: string): readonly string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    if (IGNORED_FOLDERS.has(entry.name)) return [];
    const path = join(folder, entry.name);
    if (entry.isDirectory()) return textFiles(path);
    return TEXT_FILE.test(entry.name) && entry.name !== 'package-lock.json' ? [path] : [];
  });
}
const nameOf = (path: string): string => relative(REPO_ROOT, path).split(sep).join('/');
const files = textFiles(REPO_ROOT).map((path) => ({ name: nameOf(path), text: readFileSync(path, 'utf8') }));

test('the mark scheme (fixtures and acceptance tests) has not been changed', () => {
  assert.deepEqual(currentChecksums(), JSON.parse(readFileSync(CHECKSUM_FILE, 'utf8')));
});

test('a delivered package has no stub left', () => {
  for (const id of deliveredIds) {
    for (const { name, text } of files) if (!name.startsWith('test/')) assert.ok(!text.includes(`notBuiltYet('${id}')`), `${name} still has a stub for ${id}`);
  }
});

test('no personal name, address or number of anyone in the repo', () => {
  // Written in pieces so that this file does not match itself.
  const forbidden = [new RegExp(`(?<![a-z])${'gr'}${'eg'}(?![a-z])`, 'i'), new RegExp(`(?<![Pp]lay)${'Wr'}${'ight'}`), new RegExp(`[a-z0-9.]+${'@'}(gmail|outlook|hotmail)`, 'i'), /\b07\d{9}\b/];
  for (const { name, text } of files) for (const term of forbidden) assert.doesNotMatch(text, term, name);
});

test('the app never runs typed text as code and never talks to a server', () => {
  const banned = [/\beval\s*\(/, /new\s+Function/, /\.innerHTML/, /insertAdjacentHTML/, /\bfetch\s*\(/, /XMLHttpRequest/, /sendBeacon/, /document\.cookie/];
  for (const { name, text } of files) if (name.startsWith('src/')) for (const pattern of banned) assert.doesNotMatch(text, pattern, name);
});

test('no way round the type system', () => {
  for (const { name, text } of files) if (/^(src|cli)\//.test(name)) assert.doesNotMatch(text, /@ts-ignore|@ts-expect-error|@ts-nocheck|:\s*any\b|\bas any\b|as unknown as/, name);
});

test('imports point one way: core uses nothing, app uses core, only ui and draw use the page', () => {
  const allowed: Readonly<Record<string, readonly string[]>> = { core: ['core'], app: ['core', 'app'], draw: ['core', 'app', 'draw'], ui: ['core', 'app', 'draw', 'ui'] };
  for (const { name, text } of files) {
    const layer = /^src\/(core|app|draw|ui)\//.exec(name)?.[1];
    if (layer === undefined) continue;
    for (const [, target = ''] of text.matchAll(/from '(?:\.\.\/)+(core|app|draw|ui)\//g)) assert.ok(allowed[layer]?.includes(target), `${name} may not use ${target}`);
    if (layer === 'core' || layer === 'app') assert.doesNotMatch(text, /\b(document|window|localStorage|sessionStorage)\./, `${name} may not touch the page`);
  }
});
