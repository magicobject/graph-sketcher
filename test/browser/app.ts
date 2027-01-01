// What every test of the app shares: opening it under the course site's security header, and failing on any console
// error or warning, or any request to anywhere else.
import AxeBuilder from '@axe-core/playwright';
import { expect, test as base, type Locator, type Page } from '@playwright/test';
import { APP_PATH } from '../../scripts/test-server.ts';

export const test = base.extend<{ noProblems: void }>({
  noProblems: [async ({ page, baseURL }, use) => {
    const problems: string[] = [];
    const appAddress = new URL(APP_PATH, baseURL).href;
    page.on('console', (message) => {
      if (message.type() === 'error' || message.type() === 'warning') problems.push(message.text());
    });
    page.on('pageerror', (error) => problems.push(error.message));
    page.on('request', (request) => {
      if (!request.url().startsWith(appAddress)) problems.push(`request to ${request.url()}`);
    });
    await use();
    expect(problems).toEqual([]);
  }, { auto: true }],
});

export { expect };

/** A link holding these curves, with any other settings added as they appear in an address. */
export function linkTo(lines: readonly string[], extra = ''): string {
  return `${APP_PATH}#v=1${lines.map((line) => `&line=${encodeURIComponent(line)}`).join('')}${extra}`;
}

export async function open(page: Page, address: string = APP_PATH): Promise<void> {
  await page.goto(address);
  await expect(page.getByRole('group', { name: 'Graph', exact: true })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await raisePanel(page);
}

/** On a phone a link opens with the panel at Peek. This raises it, to reach the controls. Elsewhere it does nothing. */
export async function raisePanel(page: Page): Promise<void> {
  // A change of address is heard of a moment after it is made.
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve))));
  const grab = page.getByRole('button', { name: 'Panel size' });
  if (await grab.isVisible() && await page.locator('.app').getAttribute('data-sheet') === 'peek') {
    await grab.click();
    // The graph is drawn at its new size a moment later, and what is read off it before then is about to go.
    await expect.poll(() => page.locator('svg.graph').evaluate((picture) => Math.abs(Number(picture.getAttribute('viewBox')?.split(' ')[3]) - (picture.parentElement?.clientHeight ?? 0)))).toBeLessThan(2);
  }
}

/** A phone's link with a slider opens with the panel at Half. This puts it down to Peek, as a student would. */
export async function lowerPanel(page: Page): Promise<void> {
  const app = page.locator('.app');
  const grab = page.getByRole('button', { name: 'Panel size' });
  await expect(app).toHaveAttribute('data-sheet', 'half');
  await grab.click();
  await expect(app).toHaveAttribute('data-sheet', 'full');
  await grab.click();
  await expect(app).toHaveAttribute('data-sheet', 'peek');
}

export const graphOf = (page: Page): Locator => page.getByRole('group', { name: 'Graph', exact: true });
export const boxOf = (page: Page): Locator => page.getByRole('textbox', { name: 'Equation' });
export const curveList = (page: Page): Locator => page.getByRole('list', { name: 'Curves' });
/** The picture, whose name is the text version of the graph. */
export const pictureOf = (page: Page): Locator => graphOf(page).getByRole('img');
/** Words written on the graph. */
export const onGraph = (page: Page, words: string | RegExp): Locator => graphOf(page).getByRole('img').getByText(words, typeof words === 'string' ? { exact: true } : {});

export async function expectNoViolations(page: Page): Promise<void> {
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(' ')).join(', ')}`)).toEqual([]);
}

/** Waits for the address to hold what the test expects: it is written at most twice a second. */
export async function expectAddress(page: Page, part: RegExp): Promise<void> {
  await expect.poll(() => decodeURIComponent(page.url())).toMatch(part);
}

export interface Box { readonly x: number; readonly y: number; readonly width: number; readonly height: number }

export async function boxAround(found: Locator): Promise<Box> {
  // The app draws a graph afresh by putting new curves in place of the old, and a curve measured at that moment has no
  // place. So it is looked for again, for a short time only: what is really missing still fails.
  let box: Box | null = null;
  await expect.poll(async () => {
    box = await found.boundingBox();
    return box;
  }, { message: 'Expected it to be on screen.', timeout: 2_000 }).not.toBeNull();
  if (box === null) throw new Error('Expected it to be on screen.');
  return box;
}

/** The place on the screen of a point of the plane, read from where the axis numbers are. */
export async function screenPlaceOf(page: Page, x: number, y: number): Promise<{ readonly x: number; readonly y: number }> {
  const graph = await boxAround(graphOf(page));
  const link = new URL(page.url()).hash;
  const window = /window=([^&]+)/.exec(decodeURIComponent(link))?.[1]?.split(',').map(Number);
  if (window === undefined) throw new Error('The test needs a link with a window.');
  const [left = 0, right = 0, bottom = 0, top = 0] = window;
  return { x: graph.x + ((x - left) / (right - left)) * graph.width, y: graph.y + ((top - y) / (top - bottom)) * graph.height };
}
