// The line under the sliders that says what they are for (spec 3, E7).
import type { Locator, Page } from '@playwright/test';
import { boxAround, boxOf, expect, expectAddress, expectNoViolations, linkTo, lowerPanel, open, raisePanel, test } from './app.ts';

const WINDOW = '&window=-5,5,-6,6';
const ONE = 'c can be any number. Drag the slider to change it.';
const THREE = 'a, b and c can be any numbers. Drag a slider to change one.';

const hint = (page: Page): Locator => page.locator('.slider-hint');
const slider = (page: Page, name: string): Locator => page.getByRole('slider', { name, exact: true });
const openOne = (page: Page): Promise<void> => open(page, linkTo(['y = x^2 + c'], WINDOW));

test('E7 the line under one slider says what it is for', async ({ page }) => {
  await openOne(page);
  await expect(hint(page)).toHaveText(ONE);
  const below = await boxAround(hint(page));
  const above = await boxAround(page.locator('.slider').last());
  expect(below.y).toBeGreaterThanOrEqual(above.y + above.height);
  await expectNoViolations(page);
});

test('E7 with more than one slider the line names them all, and with none there is no line', async ({ page }) => {
  await open(page, linkTo(['y = a x^2 + b x + c'], WINDOW));
  await expect(hint(page)).toHaveText(THREE);
  await open(page, linkTo(['y = a x + b'], WINDOW));
  await expect(hint(page)).toHaveText('a and b can be any numbers. Drag a slider to change one.');
  await open(page, linkTo(['x^2'], WINDOW));
  await expect(hint(page)).toBeHidden();
});

const MOVES: readonly (readonly [string, (page: Page) => Promise<void>])[] = [
  ['moved', async (page) => slider(page, 'c').fill('2')],
  ['moved with an arrow key', async (page) => slider(page, 'c').press('ArrowRight')],
  ['played', async (page) => page.getByRole('button', { name: 'Play c' }).click()],
  ['given a typed value', async (page) => {
    await page.getByRole('textbox', { name: 'c value' }).fill('3');
    await page.getByRole('textbox', { name: 'c value' }).press('Enter');
  }],
];
for (const [how, move] of MOVES) {
  test(`E7 the line goes once a slider has been ${how}, and stays gone for other curves`, async ({ page }) => {
    await openOne(page);
    await expect(hint(page)).toBeVisible();
    await move(page);
    await expect(hint(page)).toBeHidden();
    await page.goto(linkTo(['y = a x + b'], WINDOW));
    await raisePanel(page);
    await expect(slider(page, 'a')).toBeVisible();
    await expect(hint(page)).toBeHidden();
  });
}

test('E7 a value from a link, Undo or new ends are not moving a slider, and a new visit starts again', async ({ page }) => {
  await openOne(page);
  await page.goto(linkTo(['y = x^2 + c'], `${WINDOW}&c=3`));
  await raisePanel(page);
  await expect(slider(page, 'c')).toHaveValue('3');
  await expect(hint(page)).toHaveText(ONE);
  await page.getByRole('textbox', { name: 'c to' }).fill('10');
  await page.getByRole('textbox', { name: 'c to' }).press('Tab');
  await expect(slider(page, 'c')).toHaveAttribute('max', '10');
  await page.getByRole('button', { name: 'Add a curve' }).click();
  await boxOf(page).fill('y = d');
  await boxOf(page).press('Enter');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(hint(page)).toHaveText(ONE);
  await slider(page, 'c').fill('1');
  await expect(hint(page)).toBeHidden();
  await page.reload();
  await raisePanel(page);
  await expect(hint(page)).toBeVisible();
});

test('E7 the line is plain words that a screen reader reads once, not a message that is announced', async ({ page }) => {
  await openOne(page);
  expect(await hint(page).evaluate((line) => line.closest('[aria-live], [role="status"], [role="alert"], [role="log"]') === null)).toBe(true);
  await expect(page.getByRole('paragraph').filter({ hasText: ONE })).toBeVisible();
  // It is not tied to the slider, or it would be read out again with it.
  await expect(slider(page, 'c')).not.toHaveAttribute('aria-describedby', /./);
});

const frames = (page: Page): Promise<unknown> => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));

/** Holds a slider's handle and drags it along, with a finger on a phone, and says where the slider was before and is while held. */
async function dragSlider(page: Page, name: string, hasTouch: boolean): Promise<{ readonly before: number; readonly held: number }> {
  const range = slider(page, name);
  await range.scrollIntoViewIfNeeded();
  const at = await boxAround(range);
  const y = at.y + at.height / 2;
  const [from, to] = [{ x: at.x + at.width / 2, y }, { x: at.x + at.width * 0.8, y }];
  const finger = hasTouch ? await page.context().newCDPSession(page) : null;
  if (finger === null) {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 5 });
  } else {
    await finger.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from] });
    for (let step = 1; step <= 5; step += 1) await finger.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x + ((to.x - from.x) * step) / 5, y }] });
  }
  await expect(range).not.toHaveValue('1');
  await frames(page);
  const held = (await boxAround(range)).y;
  await expect(hint(page)).toBeHidden();
  if (finger === null) await page.mouse.up();
  else await finger.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  return { before: at.y, held };
}

test('E7 the slider being dragged does not move, and the line goes as it is dragged', async ({ page, hasTouch }) => {
  await open(page, linkTo(['y = a x^2 + b x + c'], WINDOW));
  const { before, held } = await dragSlider(page, 'c', hasTouch);
  expect(held).toBe(before);
  await expect(hint(page)).toBeHidden();
});

test('E7 the line keeps its space when it goes, until the sliders themselves change', async ({ page }) => {
  await openOne(page);
  /** How tall the line is, and how far under the sliders, wherever the panel has scrolled to. */
  const spaceOfLine = async (): Promise<readonly number[]> => {
    const [line, last] = [await boxAround(hint(page)), await boxAround(page.locator('.slider').last())];
    return [line.height, Math.round(line.y - last.y)];
  };
  const before = await spaceOfLine();
  await slider(page, 'c').fill('2');
  await expect(hint(page)).toBeHidden();
  expect(await spaceOfLine()).toEqual(before);
  await boxOf(page).fill('y = x^2 + c + d');
  await expect(slider(page, 'd')).toBeVisible();
  await expect(hint(page)).toBeHidden();
  expect(await hint(page).boundingBox()).toBeNull();
});

/** A press as a hand makes it: down, a moment in which the page is drawn again, then up, wherever things now are. */
async function pressWhereItIs(page: Page, target: Locator): Promise<void> {
  await target.scrollIntoViewIfNeeded();
  const at = await boxAround(target);
  await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
  await page.mouse.down();
  await frames(page);
  await page.mouse.up();
}

/** What is pressed straight after typing a value, without Enter, and what shows that the press arrived. */
const PRESSED_NEXT: readonly (readonly [string, string, (page: Page) => Locator, (page: Page) => Promise<void>])[] = [
  ['Key features', 'y = x^2 + c', (page) => page.locator('.key-features summary'),
    async (page) => expect(page.getByRole('table', { name: 'Key features' })).toBeVisible()],
  ['Play the curve', 'r = c + cos \u03b8', (page) => page.getByRole('button', { name: 'Play the curve' }),
    async (page) => expect(page.getByRole('button', { name: 'Stop', exact: true })).toBeVisible()],
  ['Play c', 'y = x^2 + c', (page) => page.getByRole('button', { name: 'Play c' }),
    async (page) => expect(page.getByRole('button', { name: 'Pause c' })).toBeVisible()],
];
for (const [name, line, target, arrived] of PRESSED_NEXT) {
  test(`E7 a press on ${name} is not lost when it also takes a typed value`, async ({ page }) => {
    await open(page, linkTo([line], WINDOW));
    await target(page).scrollIntoViewIfNeeded();
    await page.getByRole('textbox', { name: 'c value' }).fill('3');
    await pressWhereItIs(page, target(page));
    await expectAddress(page, /c=/);
    await arrived(page);
  });
}

test.describe('on a phone', () => {
  test.beforeEach(({}, testInfo) => test.skip(testInfo.project.name === 'desktop', 'a phone'));

  for (const height of ['half', 'full'] as const) {
    test(`E7 at ${height}, scrolled to the end, a slider does not move under the finger`, async ({ page, hasTouch }) => {
      await open(page, linkTo(['y = a x^2 + b x + c'], WINDOW));
      if (height === 'full') await page.getByRole('button', { name: 'Panel size' }).tap();
      await expect(page.locator('.app')).toHaveAttribute('data-sheet', height);
      await page.locator('.panel').evaluate((panel) => (panel.scrollTop = panel.scrollHeight));
      const { before, held } = await dragSlider(page, 'c', hasTouch);
      expect(held).toBe(before);
      await expect(hint(page)).toBeHidden();
    });
  }

  test('E7 at small the sliders and their line are put away', async ({ page }) => {
    await page.goto(linkTo(['y = x^2 + c'], WINDOW));
    await lowerPanel(page);
    await expect(page.locator('.app')).toHaveAttribute('data-sheet', 'peek');
    await expect(hint(page)).toBeHidden();
    await raisePanel(page);
    await hint(page).scrollIntoViewIfNeeded();
    await expect(hint(page)).toBeInViewport({ ratio: 1 });
    await expectNoViolations(page);
  });
});

test('E7 nothing about the line is put in the address', async ({ page }) => {
  await openOne(page);
  await slider(page, 'c').fill('2');
  await expectAddress(page, /c=2/);
  expect(new URL(page.url()).hash).not.toMatch(/hint|moved/);
});

/** Scrolled to the end, then a value typed without Enter: the redraw that takes it must leave the panel where it is. */
const THREE_PRESSED: readonly (readonly [string, (page: Page) => Locator, (page: Page) => Promise<void>])[] = [
  ['Play c', (page) => page.getByRole('button', { name: 'Play c' }), async (page) => expect(page.getByRole('button', { name: 'Pause c' })).toBeVisible()],
  ['Key features', (page) => page.locator('.key-features summary'), async (page) => expect(page.getByRole('table', { name: 'Key features' })).toBeVisible()],
];
test.describe('in a wide window', () => {
  test.beforeEach(({}, testInfo) => test.skip(testInfo.project.name !== 'desktop', 'a wide window'));

  for (const heightPx of [600, 700, 760, 800, 900]) {
    for (const [name, target, arrived] of THREE_PRESSED) {
      test(`E7 ${heightPx}px high, a press on ${name} at the end of the panel is not lost to a typed value`, async ({ page }) => {
        await page.setViewportSize({ width: 1280, height: heightPx });
        await open(page, linkTo(['y = a x^2 + b x + c'], WINDOW));
        await page.getByRole('textbox', { name: 'c value' }).fill('3');
        await page.locator('.panel').evaluate((panel) => (panel.scrollTop = panel.scrollHeight));
        await pressWhereItIs(page, target(page));
        await expectAddress(page, /c=3/);
        await arrived(page);
      });
    }
  }
});

const panelScroll = (page: Page): Promise<number> => page.locator('.panel').evaluate((panel) => panel.scrollTop);
const scrollPanelToEnd = (page: Page): Promise<number> => page.locator('.panel').evaluate((panel) => (panel.scrollTop = panel.scrollHeight));
/** Any change redraws the page; a new end for a slider is one that no press is needed for. */
const redraw = async (page: Page): Promise<void> => {
  await page.getByRole('textbox', { name: 'c to' }).evaluate((box: HTMLInputElement) => {
    box.value = '20';
    box.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await frames(page);
};

/** The window, its layout, and whether the panel keeps its place there when the page is redrawn. */
const PLACES: readonly (readonly [number, number, string])[] = [
  [900, 600, 'wide'],
  [844, 390, 'side'],
];
for (const [width, height, layout] of PLACES) {
  test(`E7 ${width} by ${height}, the panel keeps its place when the page is redrawn`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page, linkTo(['y = a x^2 + b x + c'], WINDOW));
    await expect(page.locator('.app')).toHaveAttribute('data-layout', layout);
    const place = await scrollPanelToEnd(page).then(() => panelScroll(page));
    expect(place).toBeGreaterThan(0);
    await redraw(page);
    await expect(page.getByRole('textbox', { name: 'c to' })).toHaveValue('20');
    expect(await panelScroll(page)).toBe(place);
  });
}

test('E7 a wide window narrowed to a sheet at Small shows the top of the panel', async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 700 });
  await page.goto(linkTo(['y = a x^2 + b x + c'], WINDOW));
  await expect(page.locator('.app')).toHaveAttribute('data-layout', 'wide');
  await scrollPanelToEnd(page);
  await page.setViewportSize({ width: 899, height: 700 });
  await expect(page.locator('.app')).toHaveAttribute('data-layout', 'sheet');
  await expect(page.locator('.app')).toHaveAttribute('data-sheet', 'peek');
  await expect.poll(() => panelScroll(page)).toBe(0);
  await page.setViewportSize({ width: 900, height: 700 });
  await expect(page.locator('.app')).toHaveAttribute('data-layout', 'wide');
});
