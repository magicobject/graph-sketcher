// Accessibility (spec 4.6), one test for each rule.
import { boxOf, curveList, expect, expectNoViolations, graphOf, linkTo, onGraph, open, pictureOf, test } from './app.ts';
import type { Locator, Page } from '@playwright/test';

const FIRST = 'Graph of y equals x squared minus 4.';

/** Presses Tab until this has the focus, and gives the number of presses. */
async function tabTo(page: Page, wanted: Locator): Promise<number> {
  for (let presses = 1; presses <= 80; presses += 1) {
    await page.keyboard.press('Tab');
    if (await wanted.evaluate((found) => found === document.activeElement)) return presses;
  }
  throw new Error('Tab never reached it.');
}

const ringOf = (page: Page) => page.evaluate(() => {
  const focused = document.activeElement;
  if (focused === null) return null;
  const style = getComputedStyle(focused);
  return `${style.outlineStyle} ${style.outlineWidth}`;
});

const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);

test('X1 no violations with the menu open, a popup, the table and the narrowest screen', async ({ page }) => {
  await open(page, linkTo(['x^2 - 4', '1/(x - 1)']));
  await expectNoViolations(page);
  await page.getByRole('button', { name: 'Menu' }).click();
  await expectNoViolations(page);
  await page.keyboard.press('Escape');
  await page.getByText('Key features', { exact: true }).first().click();
  await expectNoViolations(page);
  await page.setViewportSize({ width: 320, height: 640 });
  await expectNoViolations(page);
  expect(await sideways(page)).toBeLessThanOrEqual(0);
});

test('X2 everything can be done by keyboard, with a ring that can be seen', async ({ page }) => {
  await open(page);
  await tabTo(page, boxOf(page));
  expect(await ringOf(page)).toBe('solid 3px');
  await page.keyboard.press('Control+a');
  await page.keyboard.type('x^3');
  await tabTo(page, curveList(page).getByRole('button', { name: /^Remove y equals x cubed/ }));
  expect(await ringOf(page)).toBe('solid 3px');
  await tabTo(page, graphOf(page));
  await tabTo(page, page.getByRole('button', { name: 'Fit', exact: true }));
  expect(await ringOf(page)).toBe('solid 3px');
  await tabTo(page, page.getByRole('switch', { name: 'Sketch style' }));
  await page.keyboard.press('Space');
  await expect(page.getByRole('switch', { name: 'Sketch style' })).toHaveAttribute('aria-checked', 'true');
});

test('X3 the graph is a labelled picture with its facts in words, and in a table', async ({ page }) => {
  await open(page);
  await expect(pictureOf(page)).toHaveAccessibleName(new RegExp(`^${FIRST} .*Minimum point.*\\(0, \u22124\\)`));
  await page.getByText('Key features', { exact: true }).first().click();
  const table = page.getByRole('table', { name: 'Key features' });
  await expect(table.getByRole('row').filter({ hasText: 'Minimum point' })).toContainText('(0, \u22124)');
  await expect(table.getByRole('row').filter({ hasText: 'Root' })).toHaveCount(2);
});

test('X4 changes are announced once they stop', async ({ page }) => {
  await open(page);
  const status = page.getByRole('status');
  await expect(status).toHaveText('');
  await boxOf(page).fill('x^2 - 9');
  await expect(status).toHaveText('Graph of y equals x squared minus 9. 2 roots, 1 turning point.');
});

test('X5 the point has a slider with a name, value and range, and a number box too', async ({ page }) => {
  await open(page);
  const box = page.getByRole('textbox', { name: /Point on the curve/ });
  await box.fill('1');
  await box.press('Enter');
  const slider = page.getByRole('slider', { name: 'Point on the curve' });
  await expect(slider).toHaveAttribute('aria-valuetext', '(1, \u22123)');
  for (const attribute of ['aria-valuemin', 'aria-valuemax', 'aria-valuenow']) await expect(slider).toHaveAttribute(attribute, /^-?[\d.]+/);
});

test('X6 colour is never the only signal: each curve has its own dashes, and the chosen one a tick', async ({ page }) => {
  await open(page, linkTo(['x', '2x', '3x']));
  await expect(curveList(page).getByRole('listitem')).toHaveCount(3);
  const dashes = await graphOf(page).evaluate((graph) => [...graph.querySelectorAll('svg path.curve')].map((path) => getComputedStyle(path).strokeDasharray));
  expect(new Set(dashes).size).toBe(3);
  await expect(curveList(page).getByText('\u2713')).toHaveCount(1);
});

test('X7 with reduced motion nothing moves by itself, and play goes in steps', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page, linkTo(['y = a x']));
  await expect.poll(() => page.evaluate(() => document.getAnimations().length)).toBe(0);
  const value = page.getByRole('textbox', { name: 'a value' });
  await page.getByRole('button', { name: 'Play a' }).click();
  const seen = new Set<string>();
  for (let look = 0; look < 6; look += 1) {
    seen.add(await value.inputValue());
    await page.waitForTimeout(120);
  }
  await page.getByRole('button', { name: 'Pause a' }).click();
  expect(seen.size).toBeLessThan(4);
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
});

test('X8 text twice the size loses nothing and nothing scrolls sideways', async ({ page }) => {
  await open(page, linkTo(['y = a x^2', 'r = 1 + 2cos \u03b8']));
  for (const width of [320, 1280]) {
    await page.setViewportSize({ width, height: 700 });
    await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
    expect(await sideways(page)).toBeLessThanOrEqual(0);
    for (const control of [boxOf(page), page.getByRole('button', { name: 'Fit', exact: true }), page.getByRole('button', { name: 'Menu' }), page.getByRole('button', { name: 'Play a' })]) {
      await control.scrollIntoViewIfNeeded();
      await expect(control).toBeInViewport();
      await control.click({ trial: true });
    }
  }
});

test('X9 equations are MathML, labelled in spoken words', async ({ page }) => {
  await open(page, linkTo(['y = sqrt(x + 1)/2']));
  await expect(curveList(page).getByRole('math')).toHaveAccessibleName(/y equals .*square root of/);
});

test('X10 focus goes box, curves, graph, then the view buttons, and Remove says what it removes', async ({ page }) => {
  await open(page, linkTo(['y = sin x']));
  await expect(onGraph(page, /max/).first()).toBeVisible();
  await boxOf(page).focus();
  const order = [
    curveList(page).getByRole('button', { name: /^Select y equals/ }),
    curveList(page).getByRole('button', { name: /^Remove y equals/ }),
    page.getByRole('textbox', { name: /Point on the curve/ }),
    graphOf(page),
    page.getByRole('button', { name: 'Fit', exact: true }),
    page.getByRole('switch', { name: 'Sketch style' }),
  ];
  for (const next of order) await tabTo(page, next);
  // Had any come before the one ahead of it, Tab would have had to go round the whole page to reach it.
  await boxOf(page).focus();
  let presses = 0;
  for (const next of order) presses += await tabTo(page, next);
  expect(presses).toBeLessThan(25);
});
