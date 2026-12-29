import { spawn } from 'node:child_process';

/** A program and its arguments, to be run without a shell, so nothing typed can become a command (docs/spec/3-tools.md, L4). */
export interface BrowserCommand {
  readonly program: string;
  readonly programArguments: readonly string[];
}

/**
 * The command that opens an address in the default browser on this system. null where the system is not one of the three named in the spec,
 * or where the text is not an address at all. The caller only ever gives it the app's own address. The address is written as plain ASCII first (new URL(...).href), so a letter such as
 * pi or theta cannot be damaged on its way to rundll32 (docs/spec/3-tools.md, L4).
 */
export function browserCommandFor(platform: NodeJS.Platform, address: string): BrowserCommand | null {
  const asciiAddress = asciiAddressOf(address);
  if (asciiAddress === null) return null;
  switch (platform) {
    case 'win32': return { program: 'rundll32', programArguments: ['url.dll,FileProtocolHandler', asciiAddress] };
    case 'darwin': return { program: 'open', programArguments: [asciiAddress] };
    case 'linux': return { program: 'xdg-open', programArguments: [asciiAddress] };
    default: return null;
  }
}

function asciiAddressOf(address: string): string | null {
  try {
    return new URL(address).href;
  } catch {
    return null;
  }
}

/** Windows drops everything after a # in a file: address opened this way, so such an address goes through the opening page (docs/spec/3-tools.md, L4a). */
export function needsOpeningPage(address: string): boolean {
  return address.startsWith('file:') && address.includes('#');
}

/** A page that moves straight on to the full address, keeping its # part. The address is a JSON string, with < written as \u003c so nothing can end the script. */
export function openingPageHtml(address: string): string {
  const addressAsScriptString = JSON.stringify(address).replaceAll('<', '\\u003c');
  return [
    '<!doctype html>',
    '<html lang="en">',
    '<meta charset="utf-8">',
    '<title>Graph sketcher</title>',
    '<p>Opening Graph sketcher.</p>',
    `<script>location.replace(${addressAsScriptString});</script>`,
    '',
  ].join('\n');
}

/** Starts the program and lets it run on its own, so the terminal is free. Resolves once it has started; rejects if it cannot be started. */
export function startBrowser(command: BrowserCommand): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command.program, [...command.programArguments], { detached: true, stdio: 'ignore', windowsHide: true, shell: false });
    child.unref();
    child.once('error', reject);
    child.once('spawn', () => resolve());
  });
}
