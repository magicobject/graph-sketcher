// Sketch style (spec 3, section 2), one test for each criterion.
import { expect, expectAddress, expectNoViolations, graphOf, linkTo, onGraph, open, test } from './app.ts';
import type { Page } from '@playwright/test';

const sketchSwitch = (page: Page) => page.getByRole('switch', { name: 'Sketch style' });

/** How many of each thing the picture on screen holds. */
const counted = (page: Page) => graphOf(page).evaluate((graph) => {
  const count = (selector: string): number => graph.querySelectorAll(`svg ${selector}`).length;
  return { grid: count('.grid:not([d=""])'), arrows: count('.arrow'), curves: count('path.curve'), asymptotes: count('.asymptote:not([d=""])'), dots: count('.dot') };
});

test('K1 one switch: the grid and scales go, and the axes stay with arrows, x, y and O', async ({ page }) => {
  await open(page, linkTo(['x^2 - 4']));
  await expect(onGraph(page, 'min (0, \u22124)')).toBeVisible();
  expect((await counted(page)).grid).toBeGreaterThan(0);
  await sketchSwitch(page).click();
  await expect(sketchSwitch(page)).toHaveAttribute('aria-checked', 'true');
  for (const letter of ['x', 'y', 'O']) await expect(onGraph(page, letter)).toBeVisible();
  const picture = await counted(page);
  expect(picture.grid).toBe(0);
  expect(picture.arrows).toBeGreaterThan(0);
  await expect(onGraph(page, '\u22121')).toHaveCount(0);
  await expectAddress(page, /sketch=1/);
  await expectNoViolations(page);
});

test('K2 what stays: the curve, its asymptotes with equations, and bare exact coordinates', async ({ page }) => {
  await open(page, linkTo(['1/(x - 1) + 2'], '&sketch=1'));
  await expect(onGraph(page, 'x = 1')).toBeVisible();
  await expect(onGraph(page, 'y = 2')).toBeVisible();
  await expect(onGraph(page, '(0, 1)')).toBeVisible();
  await expect(onGraph(page, '(1/2, 0)')).toBeVisible();
  expect((await counted(page)).asymptotes).toBeGreaterThan(0);
  await page.goto(linkTo(['x^2 - 4'], '&sketch=1'));
  await expect(onGraph(page, '(0, \u22124)')).toBeVisible();
  await expect(onGraph(page, /min|max/)).toHaveCount(0);
});

test('K3 labels never cover each other', async ({ page }) => {
  await open(page, linkTo(['y = x^2 - 4', 'y = x', 'y = 2x + 1'], '&sketch=1'));
  await expect(onGraph(page, '(0, 1)')).toBeVisible();
  const overlapping = await graphOf(page).evaluate((graph) => {
    const boxes = [...graph.querySelectorAll('svg .label')].map((label) => ({ words: label.textContent, box: label.getBoundingClientRect() }));
    return boxes.flatMap((first, index) => boxes.slice(index + 1)
      .filter((second) => first.box.left < second.box.right - 1 && second.box.left < first.box.right - 1
        && first.box.top < second.box.bottom - 3 && second.box.top < first.box.bottom - 3)
      .map((second) => `${first.words ?? ''} / ${second.words ?? ''}`));
  });
  expect(overlapping).toEqual([]);
});

test('K4 printing gives one page with the sketch and its equation, and nothing else', async ({ page }) => {
  await open(page, linkTo(['x^2 - 4']));
  await expect(onGraph(page, 'min (0, \u22124)')).toBeVisible();
  await page.evaluate(() => dispatchEvent(new Event('beforeprint')));
  await page.emulateMedia({ media: 'print' });
  await expect(page.getByRole('img', { name: 'Sketch' })).toBeVisible();
  await expect(page.getByRole('math', { name: 'y equals x squared minus 4' })).toBeVisible();
  await expect(page.getByRole('textbox')).toHaveCount(0);
  await expect(page.getByRole('button')).toHaveCount(0);
  await expect(page.getByRole('img', { name: 'Sketch' }).getByText('(0, \u22124)')).toBeVisible();
});

test('K4 the second choice prints blank axes to sketch on', async ({ page }) => {
  await open(page, linkTo(['x^2 - 4']));
  await page.evaluate(() => {
    window.print = () => document.body.setAttribute('data-printed', 'yes');
  });
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('button', { name: 'Print blank axes' }).click();
  await expect(page.locator('body[data-printed]')).toHaveCount(1);
  await page.emulateMedia({ media: 'print' });
  const blank = page.getByRole('img', { name: 'Blank axes' });
  await expect(blank).toBeVisible();
  await expect(blank.getByText('O', { exact: true })).toBeVisible();
  await expect(page.getByRole('math')).toHaveCount(0);
});
