// Polar curves (spec 3, section 7), all but the area tool (P4), which is a later release.
import { boxOf, expect, expectNoViolations, graphOf, linkTo, onGraph, open, test } from './app.ts';
import type { Page } from '@playwright/test';

const CARDIOID = 'r = 1 + 2cos \u03b8';

const dashed = (page: Page) => graphOf(page).evaluate((graph) => [...graph.querySelectorAll('svg path.curve')]
  .filter((path) => getComputedStyle(path).strokeDasharray !== 'none').length);

test('P1 a polar curve gets circles and rays, with angles in pi', async ({ page }) => {
  await open(page, linkTo([CARDIOID]));
  for (const angle of ['\u03c0/6', '\u03c0/3', '11\u03c0/6']) await expect(onGraph(page, angle)).toBeVisible();
  await expectNoViolations(page);
});

test('P2 play draws the curve with a turning ray, showing theta and r as it goes', async ({ page }) => {
  await open(page, linkTo([CARDIOID]));
  await page.getByRole('button', { name: 'Play the curve' }).click();
  await expect(page.getByRole('button', { name: 'Stop' })).toBeVisible();
  await expect(graphOf(page).getByRole('img').getByText(/\(r, \u03b8\) = /).first()).toBeVisible();
  await expect.poll(() => graphOf(page).evaluate((graph) => graph.querySelectorAll('svg .ray').length)).toBe(1);
  await page.getByRole('button', { name: 'Stop' }).click();
  await expect(page.getByRole('button', { name: 'Play the curve' })).toBeVisible();
});

test('P3 and journey 6: the inner loop of r = 1 + 2cos theta is dashed, and can be hidden', async ({ page }) => {
  await open(page);
  await boxOf(page).fill(CARDIOID);
  await expect(page.getByText('The dashed part is where r is negative: the point is plotted on the opposite side of the pole.')).toBeVisible();
  await expect.poll(() => dashed(page)).toBeGreaterThan(0);
  await expectNoViolations(page);
  await page.getByRole('checkbox', { name: 'Show where r is negative' }).uncheck();
  await expect.poll(() => dashed(page)).toBe(0);
  await expect(page.getByText(/The dashed part is where r is negative/)).toBeHidden();
});

test('P5 tracing shows (r, theta) and (x, y) together', async ({ page }) => {
  await open(page, linkTo([CARDIOID]));
  const box = page.getByRole('textbox', { name: /Point on the curve/ });
  await box.fill('pi/2');
  await box.press('Enter');
  await expect(page.getByRole('slider', { name: 'Point on the curve' })).toHaveAttribute('aria-valuetext', '(r, \u03b8) = (1, \u03c0/2), (x, y) = (0, 1)');
});

test('P6 transform, inverse and gradient are not offered, and the app says what is', async ({ page }) => {
  await open(page, linkTo([CARDIOID]));
  for (const [command, tool] of [['inverse', 'Inverse'], ['gradient at 2', 'Gradient'], ['translate 1 2', 'Transform']] as const) {
    await boxOf(page).fill(command);
    await boxOf(page).press('Enter');
    await expect(page.getByRole('paragraph').filter({ hasText: `${tool} is not offered for polar curves. Explore is, and Area is coming soon.` })).toBeVisible();
    await expect(boxOf(page)).toHaveValue(CARDIOID);
  }
});
