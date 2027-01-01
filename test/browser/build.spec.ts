// What `npm run build` leaves in dist/ (spec 5.1). It must also open straight from the disk, for `sketch --local`.
import { expect, test } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const DIST = join(import.meta.dirname, '..', '..', 'dist');

test('dist holds the page, one stylesheet, one script, the fonts and their licence', () => {
  const names = readdirSync(DIST);
  expect(names).toHaveLength(4);
  // The hashes decide the order of the names, so look for each kind rather than comparing a sorted list.
  for (const kind of [/^app-[A-Z0-9]{8}\.css$/, /^app-[A-Z0-9]{8}\.js$/, /^fonts$/, /^index\.html$/]) {
    expect(names.filter((name) => kind.test(name)), String(kind)).toHaveLength(1);
  }
  const fonts = readdirSync(join(DIST, 'fonts'));
  expect(fonts.filter((name) => name.endsWith('.woff2'))).toHaveLength(6);
  for (const name of fonts) expect(name).toMatch(/^(source-sans-3-(latin|greek)-[467]00-normal-[A-Z0-9]{8}\.woff2|LICENSE\.txt)$/);
  expect(readFileSync(join(DIST, 'fonts', 'LICENSE.txt'), 'utf8')).toContain('SIL Open Font License');
});

test('the page has no inline script or style, and only relative addresses but for the link to the courses', () => {
  const page = readFileSync(join(DIST, 'index.html'), 'utf8');
  const scripts = [...page.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)];
  expect(scripts).toHaveLength(1);
  expect(scripts[0]?.[2]).toBe('');
  expect(page).not.toMatch(/<style\b|\sstyle=|\son[a-z]+=/);
  // What the page fetches is its own. The one address elsewhere is a link a student chooses to follow (spec 4.1).
  const outward = [...page.matchAll(/(?:src|href)="([^"]*)"/g)].map(([, address = '']) => address).filter((address) => !address.startsWith('./'));
  expect(outward).toEqual(['https://mathscourses.uk/courses/']);
  expect(page).toMatch(/<noscript>[\s\S]*<a [^>]*href="https:\/\/mathscourses\.uk\/courses\/"[\s\S]*<\/noscript>/);
  const stylesheet = readFileSync(join(DIST, readdirSync(DIST).find((name) => name.endsWith('.css')) ?? ''), 'utf8');
  for (const [, address] of stylesheet.matchAll(/url\("?([^")]*)/g)) expect(address).toMatch(/^\.\/fonts\//);
});

test('a changed file gets a new name: the hashes are in the page', () => {
  const page = readFileSync(join(DIST, 'index.html'), 'utf8');
  for (const name of readdirSync(DIST).filter((file) => /\.(css|js)$/.test(file))) expect(page).toContain(`"./${name}"`);
});

test('opens from a file: address, script and fonts included', async ({ page }) => {
  const consoleErrors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  page.on('pageerror', (error) => consoleErrors.push(error.message));
  await page.goto(pathToFileURL(join(DIST, 'index.html')).href);
  await expect(page.getByRole('heading', { level: 1, name: 'Graph sketcher' })).toBeVisible();
  const loaded = await page.evaluate(async () => (await document.fonts.load('400 16px "Source Sans 3"', 'x \u03c0')).length);
  expect(loaded).toBe(2);
  expect(consoleErrors).toEqual([]);
});
