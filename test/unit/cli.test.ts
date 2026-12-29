import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { HELP_TEXT, requestFromArguments, type CliRequest } from '../../cli/address.ts';
import { browserCommandFor, needsOpeningPage, openingPageHtml, startBrowser } from '../../cli/open.ts';
import { parseCommand } from '../../src/core/command.ts';
import { decodeState, defaultState, encodeState } from '../../src/core/link.ts';
import { parseStatement } from '../../src/core/parse.ts';
import { withTemporaryFolder } from './temporary-folder.ts';

const LIVE = 'https://mathscourses.uk/graph-sketcher/';
const LOCAL = 'file:///C:/graph-sketcher/dist/index.html';
const MISTAKE_SHAPE = /^[A-Z].*[.?]$/s;
const REPO_ROOT = join(import.meta.dirname, '..', '..');
const SKETCH_SOURCE = join(REPO_ROOT, 'cli', 'sketch.ts');
const BUILT_INDEX_ADDRESS = pathToFileURL(join(REPO_ROOT, 'dist', 'index.html')).href;

/** The page's script text, between its one script tag. */
function scriptBodyOf(html: string): string {
  const start = html.indexOf('<script>');
  const end = html.indexOf('</script>');
  assert.ok(start >= 0 && end > start, 'the page has one script');
  return html.slice(start + '<script>'.length, end);
}

/** The JSON string the page passes to location.replace. */
function addressLiteralIn(html: string): string {
  const body = scriptBodyOf(html);
  const prefix = 'location.replace(';
  const suffix = ');';
  assert.ok(body.startsWith(prefix) && body.endsWith(suffix), body);
  return body.slice(prefix.length, -suffix.length);
}

function urlOf(request: CliRequest): string {
  assert.ok(request.kind === 'open' || request.kind === 'print', `expected an address, got ${request.kind}`);
  return request.url;
}

function messageOf(request: CliRequest): string {
  assert.ok(request.kind === 'mistake', `expected a mistake, got ${request.kind}`);
  return request.message;
}

test('the browser is started with a program and arguments, per system, never through a shell', () => {
  const address = 'file:///C:/graph-sketcher/dist/open.html';
  assert.deepEqual(browserCommandFor('win32', address), { program: 'rundll32', programArguments: ['url.dll,FileProtocolHandler', address] });
  assert.deepEqual(browserCommandFor('darwin', address), { program: 'open', programArguments: [address] });
  assert.deepEqual(browserCommandFor('linux', address), { program: 'xdg-open', programArguments: [address] });
  assert.equal(browserCommandFor('aix', address), null);
});

test('only a file: address with a # goes through the opening page', () => {
  assert.equal(needsOpeningPage(LOCAL + '#v=1&line=x%5E2'), true);
  assert.equal(needsOpeningPage(LOCAL), false);
  assert.equal(needsOpeningPage(LIVE + '#v=1&line=x%5E2'), false);
});

test('the opening page holds its address as a JSON string, with < written as \\u003c', () => {
  const address = LOCAL + '#v=1&line=x%5E2';
  const html = openingPageHtml(address);
  assert.equal(JSON.parse(addressLiteralIn(html)), address);
  assert.ok(html.includes('location.replace('));
});

test('hostile text in the opening page cannot end the script or add markup', () => {
  const hostileAddress = `${LOCAL}#line="</script><b>&|^%\`'</script>`;
  const hostileState = encodeState({ ...defaultState(), lines: ['y = x"</script><b>&|^%`'] });
  for (const address of [hostileAddress, LOCAL + '#' + hostileState]) {
    const html = openingPageHtml(address);
    assert.equal((html.match(/<\/script>/gi) ?? []).length, 1, 'only the closing tag of the one script');
    assert.doesNotMatch(html, /<b>|<script>alert/i);
    assert.equal(JSON.parse(addressLiteralIn(html)), address);
  }
});

test('hostile text in an address is escaped, and the curve reads back unchanged', () => {
  const typedLine = 'y = x"<>`&%';
  const hash = encodeState({ ...defaultState(), lines: [typedLine] });
  assert.doesNotMatch(hash, /["<>`]/);
  assert.deepEqual(decodeState(hash).lines, [typedLine]);
});

test('an empty command opens the bare address, and --local alone the built copy', () => {
  assert.deepEqual(requestFromArguments([], LIVE, LOCAL), { kind: 'open', url: LIVE });
  assert.deepEqual(requestFromArguments(['--local'], LIVE, LOCAL), { kind: 'open', url: LOCAL });
});

test('options set the level, unit and sketch style', () => {
  const state = decodeState(new URL(urlOf(requestFromArguments(['y = x^2 - 4', '--level', 'gcse', '--sketch'], LIVE, LOCAL))).hash);
  assert.equal(state.level, 'gcse');
  assert.equal(state.angleUnit, 'degrees');
  assert.equal(state.sketchStyle, true);
  assert.deepEqual(state.lines, ['y = x^2 - 4']);
});

test('the last of repeated options wins, and --degrees or --radians beats the level', () => {
  const levelOf = (words: readonly string[]) => decodeState(new URL(urlOf(requestFromArguments(words, LIVE, LOCAL))).hash).level;
  const unitOf = (words: readonly string[]) => decodeState(new URL(urlOf(requestFromArguments(words, LIVE, LOCAL))).hash).angleUnit;
  assert.equal(levelOf(['x', '--level', 'gcse', '--level', 'further']), 'further');
  assert.equal(unitOf(['--level', 'gcse', '--radians', 'sin x']), 'radians');
  assert.equal(unitOf(['--degrees', '--radians', 'sin x']), 'radians');
  assert.equal(unitOf(['sin x', '--level', 'gcse', '--degrees']), 'degrees');
});

test('a level without a unit uses that level usual unit: degrees at GCSE, radians otherwise', () => {
  const unitOf = (words: readonly string[]) => decodeState(new URL(urlOf(requestFromArguments(words, LIVE, LOCAL))).hash).angleUnit;
  assert.equal(unitOf(['sin x', '--level', 'gcse']), 'degrees');
  assert.equal(unitOf(['sin x', '--level', 'further']), 'radians');
  assert.equal(unitOf(['sin x', '--level', 'a-level']), 'radians');
});

test('the tool command sets the tool, and the last tool given wins', () => {
  const toolOf = (words: readonly string[]) => decodeState(new URL(urlOf(requestFromArguments(words, LIVE, LOCAL))).hash).tool;
  assert.deepEqual(toolOf(['x', 'area 0 to 3', 'gradient at 2']), { kind: 'gradient', at: 2, chord: null });
  assert.deepEqual(toolOf(['x', 'inverse']), { kind: 'inverse', stretchAt: null });
  assert.equal(toolOf(['x', 'translate 3 -2']).kind, 'transform');
});

test('a window sets the x range, with the y range as wide and centred on 0; fit clears it', () => {
  const windowOf = (words: readonly string[]) => decodeState(new URL(urlOf(requestFromArguments(words, LIVE, LOCAL))).hash).window;
  assert.deepEqual(windowOf(['x', 'window -5 to 5', 'window 0 to 10']), { left: 0, right: 10, bottom: -5, top: 5 });
  assert.equal(windowOf(['x', 'window -5 to 5', 'fit']), null);
});

test('a seventh line is a mistake', () => {
  const words = Array.from({ length: 7 }, (_, index) => `y = x + ${index}`);
  assert.equal(messageOf(requestFromArguments(words, LIVE, LOCAL)), 'Use at most 6 lines.');
  assert.ok(urlOf(requestFromArguments(words.slice(0, 6), LIVE, LOCAL)).includes('#'));
});

test('an unknown option, a level with no value and an unknown level are mistakes; the first is explained', () => {
  assert.match(messageOf(requestFromArguments(['x', '--nonsense', '--level'], LIVE, LOCAL)), /--nonsense/);
  assert.match(messageOf(requestFromArguments(['x', '--level'], LIVE, LOCAL)), /gcse, a-level or further/);
  assert.match(messageOf(requestFromArguments(['x', '--level', '--degrees'], LIVE, LOCAL)), /gcse, a-level or further/);
  assert.match(messageOf(requestFromArguments(['x', '--level', 'phd'], LIVE, LOCAL)), /gcse, a-level or further/);
});

test('clear is a mistake, and a command word with nothing usable gets the command message', () => {
  assert.match(messageOf(requestFromArguments(['clear'], LIVE, LOCAL)), /nothing to clear/);
  assert.equal(messageOf(requestFromArguments(['x', 'area 0 - 3'], LIVE, LOCAL)), notUnderstoodMessageOf('area 0 - 3'));
});

function notUnderstoodMessageOf(text: string): string {
  const command = parseCommand(text);
  assert.ok(command.kind === 'not-understood');
  return command.message;
}

test('a line the parser refuses gets the parser own message, and nothing opens', () => {
  const parsed = parseStatement('y = 2x +');
  assert.equal(parsed.ok, false);
  const request = requestFromArguments(['y = 2x +'], LIVE, LOCAL);
  assert.equal(messageOf(request), parsed.ok ? '' : parsed.message);
  assert.equal('url' in request, false);
});

test('help wins wherever it is, and goes to the help text', () => {
  assert.deepEqual(requestFromArguments(['x', '--help'], LIVE, LOCAL), { kind: 'help', message: HELP_TEXT });
  assert.deepEqual(requestFromArguments(['--help', 'y = 2x +'], LIVE, LOCAL), { kind: 'help', message: HELP_TEXT });
  assert.match(HELP_TEXT, /--local/);
  assert.match(HELP_TEXT, /sketch "y = x\^2 - 4"/);
});

test('--print prints the address the same way --local would', () => {
  const printed = requestFromArguments(['x^2', '--print', '--local'], LIVE, LOCAL);
  assert.ok(printed.kind === 'print' && printed.url === urlOf(requestFromArguments(['x^2', '--local'], LIVE, LOCAL)));
});

test('running from another folder prints help, and a mistake exits 1 with its message on the error stream', () => withTemporaryFolder('sketch-', (otherFolder) => {
  const help = spawnSync(process.execPath, [SKETCH_SOURCE, '--help'], { cwd: otherFolder, encoding: 'utf8' });
  assert.equal(help.status, 0);
  assert.ok(help.stdout.startsWith(HELP_TEXT));
  assert.equal(help.stderr, '');

  const mistake = spawnSync(process.execPath, [SKETCH_SOURCE, '--nonsense'], { cwd: otherFolder, encoding: 'utf8' });
  assert.equal(mistake.status, 1);
  assert.equal(mistake.stdout, '');
  assert.match(mistake.stderr.trimEnd(), MISTAKE_SHAPE);
}));

test('from another folder, --print finds the built copy beside the command, or says to run npm run build', () => withTemporaryFolder('sketch-', (otherFolder) => {
  const printed = spawnSync(process.execPath, [SKETCH_SOURCE, 'x^2', '--print'], { cwd: otherFolder, encoding: 'utf8' });
  if (existsSync(join(REPO_ROOT, 'dist', 'index.html'))) {
    assert.equal(printed.status, 0, printed.stderr);
    assert.equal(printed.stdout.trim(), `${BUILT_INDEX_ADDRESS}#v=1&line=x^2`);
    assert.equal(printed.stderr, '');
  } else {
    assert.equal(printed.status, 1);
    assert.equal(printed.stdout, '');
    assert.match(printed.stderr, /npm run build/);
  }
}));

test('a program that cannot be started is reported, and a started one is not', async () => {
  await assert.rejects(startBrowser({ program: 'graph-sketcher-no-such-program', programArguments: [] }));
  await startBrowser({ program: process.execPath, programArguments: ['-e', ''] });
});

test('a curve with letters such as pi or theta reads back unchanged, and the opener gets plain ASCII', () => {
  for (const curve of ['y = \u03c0x', 'r = 1 + cos \u03b8']) {
    const address = urlOf(requestFromArguments([curve], LIVE, LOCAL));
    assert.deepEqual(decodeState(new URL(address).hash).lines, [curve]);
    const command = browserCommandFor('win32', address);
    assert.ok(command !== null);
    const addressSentToBrowser = command.programArguments[1] ?? '';
    assert.match(addressSentToBrowser, /^[\x20-\x7e]*$/);
    assert.deepEqual(decodeState(new URL(addressSentToBrowser).hash).lines, [curve]);
  }
});

test('an address the browser cannot be given, such as one that is not a URL, has no command', () => {
  assert.equal(browserCommandFor('win32', 'not an address'), null);
});
