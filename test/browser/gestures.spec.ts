// Moving about (spec 4.5): each row of the table with a mouse, a finger and the keyboard, and what a touch means.
import { boxAround, expect, expectAddress, graphOf, linkTo, onGraph, open, screenPlaceOf, test } from './app.ts';
import type { CDPSession, Page } from '@playwright/test';

const PARABOLA = linkTo(['x^2 - 4'], '&window=-5,5,-6,6');

/** The part of the plane shown, as the address has it. */
function windowOf(page: Page): readonly number[] {
  return /window=([^&]+)/.exec(decodeURIComponent(page.url()))?.[1]?.split(',').map(Number) ?? [];
}
const widthOf = (page: Page): number => (windowOf(page)[1] ?? 0) - (windowOf(page)[0] ?? 0);

async function opened(page: Page, address = PARABOLA): Promise<void> {
  await open(page, address);
  await expect(onGraph(page, 'min (0, \u22124)')).toBeVisible();
}

interface Finger { readonly x: number; readonly y: number }

async function touches(page: Page): Promise<CDPSession> {
  return page.context().newCDPSession(page);
}

async function touch(device: CDPSession, type: 'touchStart' | 'touchMove' | 'touchEnd', fingers: readonly Finger[]): Promise<void> {
  await device.send('Input.dispatchTouchEvent', { type, touchPoints: fingers.map((finger, id) => ({ x: finger.x, y: finger.y, id })) });
}

async function drag(device: CDPSession, from: Finger, to: Finger): Promise<void> {
  await touch(device, 'touchStart', [from]);
  for (let step = 1; step <= 5; step += 1) await touch(device, 'touchMove', [{ x: from.x + ((to.x - from.x) * step) / 5, y: from.y + ((to.y - from.y) * step) / 5 }]);
  await touch(device, 'touchEnd', []);
}

const tap = async (device: CDPSession, at: Finger): Promise<void> => {
  await touch(device, 'touchStart', [at]);
  await touch(device, 'touchEnd', []);
};

const dot = (page: Page) => page.getByRole('slider', { name: 'Point on the curve' });

test.describe('with a mouse', () => {
  test.beforeEach(({}, testInfo) => test.skip(testInfo.project.name !== 'desktop', 'a mouse'));

  test('dragging moves the view, the wheel zooms at the pointer and a double-click fits', async ({ page }) => {
    await opened(page);
    const from = await screenPlaceOf(page, 3, 2);
    const to = await screenPlaceOf(page, 1, 2);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 5 });
    await page.mouse.up();
    await expect.poll(() => windowOf(page)[0]).toBeCloseTo(-3, 1);
    expect(widthOf(page)).toBeCloseTo(10, 5);
    const at = await screenPlaceOf(page, 2, 0);
    await page.mouse.move(at.x, at.y);
    await page.mouse.wheel(0, -300);
    await expect.poll(() => widthOf(page)).toBeLessThan(8);
    // The place under the pointer stays under it.
    const after = await screenPlaceOf(page, 2, 0);
    expect(Math.abs(after.x - at.x)).toBeLessThan(2);
    const empty = await screenPlaceOf(page, 4, 1);
    await page.mouse.dblclick(empty.x, empty.y);
    await expect.poll(() => windowOf(page)).toEqual([]);
  });

  test('a handle is dragged', async ({ page }) => {
    await opened(page);
    const on = await screenPlaceOf(page, 1, -3);
    await page.mouse.click(on.x, on.y);
    await expect(dot(page)).toHaveAttribute('aria-valuenow', '1');
    const to = await screenPlaceOf(page, -1, -3);
    await page.mouse.move(on.x, on.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 4 });
    await page.mouse.up();
    await expect(dot(page)).toHaveAttribute('aria-valuenow', '-1');
    expect(windowOf(page)).toEqual([-5, 5, -6, 6]);
  });
});

test.describe('with the keyboard on the graph', () => {
  test('arrows move the view, plus and minus zoom, and 0 fits', async ({ page }) => {
    await opened(page);
    await graphOf(page).focus();
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => windowOf(page)[0]).toBeGreaterThan(-5);
    await page.keyboard.press('ArrowUp');
    await expect.poll(() => windowOf(page)[2]).toBeGreaterThan(-6);
    await page.keyboard.press('+');
    await expect.poll(() => widthOf(page)).toBeLessThan(10);
    await page.keyboard.press('-');
    await page.keyboard.press('-');
    await expect.poll(() => widthOf(page)).toBeGreaterThan(10);
    await page.keyboard.press('0');
    await expect.poll(() => windowOf(page)).toEqual([]);
  });

  test('Tab reaches the handle, arrows move it and Shift moves it further', async ({ page }) => {
    await opened(page);
    const box = page.getByRole('textbox', { name: /Point on the curve/ });
    await box.fill('1');
    await box.press('Enter');
    await expect(dot(page)).toBeVisible();
    await graphOf(page).focus();
    await page.keyboard.press('Tab');
    await expect(dot(page)).toBeFocused();
    const read = async (): Promise<number> => Number(await dot(page).getAttribute('aria-valuenow'));
    await page.keyboard.press('ArrowRight');
    await expect.poll(read).toBeGreaterThan(1);
    const small = (await read()) - 1;
    await page.keyboard.press('Shift+ArrowLeft');
    await expect.poll(read).toBeLessThan(1 - small * 5);
  });
});

test.describe('with fingers', () => {
  test.beforeEach(({}, testInfo) => test.skip(testInfo.project.name === 'desktop', 'a touch screen'));

  test('one finger moves the view and the page does not scroll, two pinch, and a double tap fits', async ({ page }) => {
    await opened(page);
    const device = await touches(page);
    await drag(device, await screenPlaceOf(page, 3, 2), await screenPlaceOf(page, 3, -1));
    await expect.poll(() => windowOf(page)[2]).toBeCloseTo(-3, 1);
    expect(await page.evaluate(() => scrollY)).toBe(0);
    const centre = await screenPlaceOf(page, 1, 3);
    await touch(device, 'touchStart', [{ x: centre.x - 30, y: centre.y }, { x: centre.x + 30, y: centre.y }]);
    await touch(device, 'touchMove', [{ x: centre.x - 60, y: centre.y }, { x: centre.x + 60, y: centre.y }]);
    await touch(device, 'touchEnd', []);
    await expect.poll(() => widthOf(page)).toBeCloseTo(5, 1);
    const empty = await screenPlaceOf(page, 1, 3);
    await tap(device, empty);
    await tap(device, empty);
    await expect.poll(() => windowOf(page)).toEqual([]);
  });

  test('touch order 1: a second finger makes it a pinch, and the drag of the dot is undone', async ({ page }) => {
    await opened(page);
    const device = await touches(page);
    const on = await screenPlaceOf(page, 1, -3);
    await tap(device, on);
    await expect(dot(page)).toHaveAttribute('aria-valuenow', '1');
    const moved = await screenPlaceOf(page, 1.8, -3);
    const other = await screenPlaceOf(page, -3, 3);
    await touch(device, 'touchStart', [on]);
    await touch(device, 'touchMove', [moved]);
    await touch(device, 'touchStart', [moved, other]);
    await touch(device, 'touchEnd', []);
    await expect(dot(page)).toHaveAttribute('aria-valuenow', '1');
  });

  test('touch order 2 to 4: the dot within 22 pixels, then a label, then a curve within 12', async ({ page }) => {
    await opened(page, linkTo(['x^2 - 4', 'x + 1'], '&window=-5,5,-6,6'));
    const device = await touches(page);
    // 4: a tap beside the second curve chooses it and puts the dot there.
    // Well away from the first curve.
    const beside = await screenPlaceOf(page, -4, -3);
    await tap(device, { x: beside.x, y: beside.y + 9 });
    await expect(page.getByRole('list', { name: 'Curves' }).getByRole('button', { name: 'Select y equals x plus 1' })).toHaveAttribute('aria-pressed', 'true');
    await expect(dot(page)).toBeVisible();
    // 2: a drag starting near the dot moves the dot, not the view.
    const at = await boxAround(dot(page));
    const from = { x: at.x + at.width / 2 + 15, y: at.y + at.height / 2 };
    const before = await dot(page).getAttribute('aria-valuenow');
    await drag(device, from, await screenPlaceOf(page, 1, 2));
    await expect.poll(() => dot(page).getAttribute('aria-valuenow')).not.toBe(before);
    expect(windowOf(page)).toEqual([-5, 5, -6, 6]);
    // 3: a tap on a dot says what it is.
    await tap(device, await screenPlaceOf(page, 0, -4));
    await expect(graphOf(page).getByText(/^Minimum point.*\(0, \u22124\)$/)).toBeVisible();
  });

  test('touch order 6: anywhere else moves the view, and a double tap on a curve does not fit', async ({ page }) => {
    await opened(page);
    const device = await touches(page);
    const on = await screenPlaceOf(page, 1.5, -1.75);
    await tap(device, on);
    await tap(device, on);
    await expectAddress(page, /window=-5,5,-6,6/);
    await drag(device, await screenPlaceOf(page, -3, -3), await screenPlaceOf(page, -2, -3));
    await expect.poll(() => windowOf(page)[0]).toBeCloseTo(-6, 1);
  });
});
