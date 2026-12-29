#!/usr/bin/env node
// `sketch`: opens Graph sketcher with the curves typed after it (docs/spec/3-tools.md, section 9). The words are read by address.ts;
// this file only reads the arguments, prints or opens, and sets the exit code.
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { requestFromArguments } from './address.ts';
import { browserCommandFor, needsOpeningPage, openingPageHtml, startBrowser } from './open.ts';

/** The site is not live yet (docs/spec/3-tools.md, L1). While it is not, the command behaves as if --local were given. Set to true when the live address works. */
const SITE_IS_LIVE = false;
const LIVE_ADDRESS = 'https://mathscourses.uk/graph-sketcher/';
/** This file and dist-cli/sketch.js are both one folder below the repository root, so the built app is always ../dist. */
const BUILT_FOLDER = join(import.meta.dirname, '..', 'dist');
const BUILT_INDEX_PATH = join(BUILT_FOLDER, 'index.html');
const OPENING_PAGE_PATH = join(BUILT_FOLDER, 'open.html');

async function runSketch(words: readonly string[]): Promise<number> {
  const localAddress = pathToFileURL(BUILT_INDEX_PATH).href;
  const request = requestFromArguments(words, SITE_IS_LIVE ? LIVE_ADDRESS : localAddress, localAddress);
  switch (request.kind) {
    case 'help': {
      process.stdout.write(`${request.message}\n`);
      return 0;
    }
    case 'mistake': {
      process.stderr.write(`${request.message}\n`);
      return 1;
    }
    case 'print': {
      if (!isBuiltCopyMissing(request.url, localAddress)) {
        process.stdout.write(`${request.url}\n`);
        return 0;
      }
      return reportMissingBuild();
    }
    case 'open': {
      if (isBuiltCopyMissing(request.url, localAddress)) return reportMissingBuild();
      const addressToOpen = needsOpeningPage(request.url) ? writeOpeningPage(request.url) : request.url;
      if (addressToOpen !== null && (await openInBrowser(addressToOpen))) return 0;
      return reportCannotOpen(request.url);
    }
    default: {
      const unhandled: never = request;
      return unhandled;
    }
  }
}

function isBuiltCopyMissing(address: string, localAddress: string): boolean {
  return address.startsWith(localAddress) && !existsSync(BUILT_INDEX_PATH);
}

function reportMissingBuild(): number {
  process.stderr.write('The copy of the app on this computer is missing. Run npm run build first.\n');
  return 1;
}

/** The browser could not be started, so the address is given to the person to open themselves. Exit code 1 (docs/spec/3-tools.md, L9). */
function reportCannotOpen(address: string): number {
  process.stderr.write('Could not start your browser. Open this address in a browser yourself:\n');
  process.stdout.write(`${address}\n`);
  return 1;
}

/**
 * Writes dist/open.html for an address with a # on a file: address, and returns the address of that page (docs/spec/3-tools.md, L4a).
 * null when the page cannot be written, for example because a folder has that name or the folder is read-only.
 */
function writeOpeningPage(address: string): string | null {
  try {
    writeFileSync(OPENING_PAGE_PATH, openingPageHtml(address), 'utf8');
    return pathToFileURL(OPENING_PAGE_PATH).href;
  } catch {
    return null;
  }
}

async function openInBrowser(address: string): Promise<boolean> {
  const command = browserCommandFor(process.platform, address);
  if (command === null) return false;
  return startBrowser(command).then(() => true, () => false);
}

process.exitCode = await runSketch(process.argv.slice(2));
