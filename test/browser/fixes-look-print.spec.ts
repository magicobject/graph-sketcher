// The printed page (spec 3, K4), looked at as paper: A4, less its margins.
import type { Page } from '@playwright/test';
import { boxAround, expect, graphOf, linkTo, open, test } from './app.ts';

const PAPER = { width: 703, height: 1031 } as const;

/** Prints to the screen instead, on a page of this size. */
async function printed(page: Page, lines: readonly string[], extra = ''): Promise<void> {
  await page.goto('about:blank');
  await open(page, linkTo(lines, extra));
  await expect(graphOf(page).locator('svg path.curve')).not.toHaveCount(0);
  await page.evaluate(() => dispatchEvent(new Event('beforeprint')));
  await page.emulateMedia({ media: 'print' });
  await page.setViewportSize(PAPER);
  await expect(page.getByRole('img', { name: 'Sketch' })).toBeVisible();
}

const backToScreen = (page: Page) => page.emulateMedia({ media: 'screen' });
const sketchOf = (page: Page) => page.getByRole('img', { name: 'Sketch' });
/** How much of the picture's width and height the curves take up. */
const shareOfPicture = (page: Page) => sketchOf(page).evaluate((picture) => {
  const boxes = [...picture.querySelectorAll('path.curve')].flatMap((path) => (path instanceof SVGGraphicsElement ? [path.getBBox()] : []));
  const [, , width = 1, height = 1] = (picture.getAttribute('viewBox') ?? '').split(' ').map(Number);
  const span = (low: readonly number[], high: readonly number[]): number => Math.max(...high) - Math.min(...low);
  return {
    across: span(boxes.map((box) => box.x), boxes.map((box) => box.x + box.width)) / width,
    up: span(boxes.map((box) => box.y), boxes.map((box) => box.y + box.height)) / height,
  };
});

test('K4 each axis is stretched to the page: a wave in degrees is not flat, and a parabola is not a sliver', async ({ page }) => {
  await printed(page, ['sin x'], '&unit=deg');
  let share = await shareOfPicture(page);
  expect(share.up).toBeGreaterThan(0.4);
  expect(share.across).toBeGreaterThan(0.9);
  await backToScreen(page);
  await printed(page, ['x^2 + 50'], '&window=-8,8,0,120');
  share = await shareOfPicture(page);
  expect(share.across).toBeGreaterThan(0.9);
});

test('K4 circles stay round on paper', async ({ page }) => {
  await printed(page, ['x^2 + y^2 = 9']);
  const size = await sketchOf(page).evaluate((picture) => {
    const curve = picture.querySelector('path.curve');
    const box = curve?.getBoundingClientRect();
    return box === undefined ? null : box.width / box.height;
  });
  expect(size).toBeGreaterThan(0.99);
  expect(size).toBeLessThan(1.01);
});

test('K4 what is marked is found for the page, and it is the window on the screen', async ({ page }) => {
  await printed(page, ['tan x'], '&window=-2,2,-5,5');
  await expect(sketchOf(page).getByText('x = \u03c0/2', { exact: true })).toBeVisible();
  await expect(sketchOf(page).getByText('x = \u2212\u03c0/2', { exact: true })).toBeVisible();
  // Three branches between -2 and 2, and no more.
  const branches = await sketchOf(page).evaluate((picture) => [...picture.querySelectorAll('path.curve')].map((path) => path.getAttribute('d') ?? '').join('').split('M').length - 1);
  expect(branches).toBe(3);
  await expect(sketchOf(page).locator('.asymptote')).toHaveAttribute('d', /^M[^M]+M[^M]+$/);
  await backToScreen(page);
  await printed(page, ['(x - 3)(x + 3)(x + 8)/8'], '&window=-4,2,-12,12');
  await expect(sketchOf(page).getByText('(\u22123, 0)', { exact: true })).toBeVisible();
  await expect(sketchOf(page).getByText('(3, 0)', { exact: true })).toHaveCount(0);
  await backToScreen(page);
  // Equal scales show more of the plane on tall paper than on a wide screen, and what is there is marked too.
  await printed(page, ['x^2 + y^2 = 9', '(x + 14)^2/10 - 14'], '&window=-20,20,-3,3');
  await expect(sketchOf(page).getByText('(\u221214, \u221214)', { exact: true })).toBeVisible();
});

test('K4 the page is used, with the line style and slider values beside the equations', async ({ page }) => {
  await printed(page, ['a x^2 - 4', 'y > x'], '&a=3');
  await expect(page.getByText('a = 3', { exact: true })).toBeVisible();
  const equations = page.locator('.print-equations p').filter({ has: page.getByRole('math') });
  await expect(equations).toHaveCount(2);
  await expect(equations.locator('.swatch path.curve')).toHaveCount(2);
  const dashes = await equations.locator('.swatch path.curve').evaluateAll((paths) => paths.map((path) => getComputedStyle(path).strokeDasharray));
  expect(dashes[0]).toBe('none');
  expect(dashes[1]).not.toBe('none');
  const picture = await boxAround(sketchOf(page));
  expect(picture.height).toBeGreaterThan(PAPER.height * 0.85);
  expect(picture.width).toBeGreaterThan(PAPER.width * 0.9);
  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(PAPER.height);
  // A quarter bigger than the 14 pixels labels had on paper.
  const label = await boxAround(sketchOf(page).getByText('(0, \u22124)', { exact: true }));
  expect(label.height).toBeGreaterThan(20);
});
