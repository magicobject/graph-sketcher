// The phone sheet and the maths keypad (spec 4.1, 4.3 and 4.6), with fingers.
import type { Locator, Page } from '@playwright/test';
import { APP_PATH } from '../../scripts/test-server.ts';
import { boxAround, boxOf, curveList, expect, expectAddress, expectNoViolations, graphOf, linkTo, onGraph, open, pictureOf, test } from './app.ts';

const PHONE = { hasTouch: true, isMobile: true } as const;

/** Opens an address as a student would see it, with the panel where the app puts it. */
async function visit(page: Page, address: string = APP_PATH): Promise<void> {
  await page.goto('about:blank');
  await page.goto(address);
  await expect(graphOf(page)).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

const app = (page: Page): Locator => page.locator('.app');
const grab = (page: Page): Locator => page.getByRole('button', { name: 'Panel size' });
const keys = (page: Page): Locator => page.getByRole('group', { name: 'Maths keys' });
const key = (page: Page, name: string): Locator => keys(page).getByRole('button', { name, exact: true });
const peekBox = (page: Page): Locator => page.locator('.peek-box');
const menuButton = (page: Page): Locator => page.getByRole('button', { name: 'Menu' });
const atHeight = (page: Page, height: 'peek' | 'half' | 'full') => expect(app(page)).toHaveAttribute('data-sheet', height);

async function tapKeys(page: Page, ...names: readonly string[]): Promise<void> {
  for (const name of names) await key(page, name).tap();
}

/** Where the circle x^2 + y^2 = 4 is drawn: its width, and how far it is from the middle of the graph. */
const circleOf = (page: Page) => graphOf(page).evaluate((graph) => {
  const circle = graph.querySelector('svg path.curve')?.getBoundingClientRect();
  const around = graph.getBoundingClientRect();
  return circle === undefined ? null : { width: circle.width, offCentre: Math.hypot(circle.x + circle.width / 2 - around.x - around.width / 2, circle.y + circle.height / 2 - around.y - around.height / 2), graphHeight: around.height };
});

/** Drags the grab bar by so far, in this many moves with this long between them. */
async function dragGrab(page: Page, downPx: number, { moves = 10, everyMs = 60 } = {}): Promise<void> {
  const bar = await boxAround(grab(page));
  const start = { x: bar.x + bar.width / 2, y: bar.y + bar.height / 2 };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  for (let move = 1; move <= moves; move += 1) {
    await page.mouse.move(start.x, start.y + (downPx * move) / moves);
    await page.waitForTimeout(everyMs);
  }
  await page.mouse.up();
}

const sheetTop = async (page: Page): Promise<number> => (await boxAround(page.locator('.panel'))).y;

test.describe('the sheet', () => {
  test.beforeEach(({}, testInfo) => test.skip(testInfo.project.name === 'desktop', 'a phone'));

  test('a first visit opens at Half with the choice of level, and a link with a graph at Peek', async ({ page }) => {
    await visit(page);
    await atHeight(page, 'half');
    await expect(page.getByRole('group', { name: 'Level' })).toBeInViewport({ ratio: 1 });
    await visit(page, linkTo(['x^2 - 4']));
    await atHeight(page, 'peek');
    await expect(page.getByRole('button', { name: 'Change y equals x squared minus 4' })).toBeInViewport({ ratio: 1 });
    await expect(page.locator('.peek-facts')).toContainText('Minimum point');
    await expect(curveList(page)).toBeHidden();
    await expect(boxOf(page)).toBeHidden();
    // About 200 pixels, and nothing of the page to scroll.
    const height = (await boxAround(page.locator('.panel'))).height;
    expect(height).toBeGreaterThan(150);
    expect(height).toBeLessThan(220);
    expect(await page.evaluate(() => [document.documentElement.scrollHeight - innerHeight, document.documentElement.scrollWidth - innerWidth])).toEqual([0, 0]);
  });

  test('the grab bar goes to each height in turn and says which, and the graph keeps its scale and centre', async ({ page }) => {
    await visit(page, linkTo(['x^2 + y^2 = 4'], '&window=-5,5,-6,6'));
    await expect.poll(() => circleOf(page)).not.toBeNull();
    await expect(grab(page)).toHaveAccessibleDescription('Now small.');
    const seen = [await circleOf(page)];
    for (const [height, words] of [['half', 'Now half.'], ['full', 'Now full.'], ['peek', 'Now small.'], ['half', 'Now half.']] as const) {
      await grab(page).tap();
      await atHeight(page, height);
      await expect(grab(page)).toHaveAccessibleDescription(words);
      await page.waitForTimeout(250);
      seen.push(await circleOf(page));
    }
    for (const circle of seen) {
      expect(Math.abs((circle?.width ?? 0) - (seen[0]?.width ?? 0))).toBeLessThan(1);
      expect(circle?.offCentre ?? 99).toBeLessThan(1);
    }
    // Only at Full may the sheet cover the graph.
    const [peek, half, full] = seen;
    expect(half?.graphHeight ?? 0).toBeLessThan(peek?.graphHeight ?? 0);
    expect(full?.graphHeight).toBe(half?.graphHeight);
    const graph = await boxAround(graphOf(page));
    expect(Math.abs((await sheetTop(page)) - graph.y - graph.height)).toBeLessThan(1);
  });

  test('a drag of the header ends at the nearest height, and a flick goes one further', async ({ page }) => {
    await visit(page, linkTo(['x^2 - 4']));
    const peekTop = await sheetTop(page);
    await grab(page).tap();
    const halfTop = await sheetTop(page);
    await grab(page).tap();
    const fullTop = await sheetTop(page);
    await grab(page).tap();
    await dragGrab(page, (halfTop - peekTop) * 0.8);
    await atHeight(page, 'half');
    await dragGrab(page, (fullTop - halfTop) * 0.7);
    await atHeight(page, 'full');
    await dragGrab(page, (halfTop - fullTop) * 0.8);
    await atHeight(page, 'half');
    // A short, quick one.
    await dragGrab(page, -60, { moves: 1, everyMs: 0 });
    await atHeight(page, 'full');
    // A slow one as short goes back.
    await dragGrab(page, 60, { moves: 6, everyMs: 90 });
    await atHeight(page, 'full');
  });

  test('a finger taken away leaves the sheet where it was, and only the header moves it', async ({ page }) => {
    await visit(page, linkTo(['y = a x', 'y = x + b']));
    await grab(page).tap();
    const before = await sheetTop(page);
    const device = await page.context().newCDPSession(page);
    const touch = (type: 'touchStart' | 'touchMove' | 'touchCancel' | 'touchEnd', at: readonly { x: number; y: number }[]) => device.send('Input.dispatchTouchEvent', { type, touchPoints: [...at] });
    const bar = await boxAround(grab(page));
    const start = { x: bar.x + 100, y: bar.y + 20 };
    await touch('touchStart', [start]);
    await touch('touchMove', [{ x: start.x, y: start.y - 120 }]);
    await expect.poll(() => sheetTop(page)).toBeLessThan(before - 60);
    await touch('touchCancel', []);
    await expect.poll(() => sheetTop(page)).toBe(before);
    await atHeight(page, 'half');
    // The contents scroll; they do not move the sheet.
    const panel = await boxAround(page.locator('.panel'));
    const inside = { x: panel.x + 6, y: panel.y + panel.height - 30 };
    await touch('touchStart', [inside]);
    for (let move = 1; move <= 8; move += 1) await touch('touchMove', [{ x: inside.x, y: inside.y - move * 20 }]);
    await touch('touchEnd', []);
    await expect.poll(() => page.locator('.panel').evaluate((found) => found.scrollTop)).toBeGreaterThan(0);
    expect(await sheetTop(page)).toBe(before);
    expect(await page.evaluate(() => scrollY)).toBe(0);
  });

  test('dragging the sheet does not draw the graph again until it is let go', async ({ page }) => {
    await visit(page, linkTo(['x^2 - 4', 'sin x']));
    await expect(onGraph(page, 'min (0, \u22124)')).toBeVisible();
    await page.waitForTimeout(800);
    await pictureOf(page).evaluate((picture) => {
      new MutationObserver(() => picture.setAttribute('data-drawn-again', 'yes')).observe(picture, { childList: true });
    });
    const bar = await boxAround(grab(page));
    await page.mouse.move(bar.x + 100, bar.y + 20);
    await page.mouse.down();
    for (let move = 1; move <= 10; move += 1) {
      await page.mouse.move(bar.x + 100, bar.y + 20 - move * 30);
      await page.waitForTimeout(30);
    }
    await expect(pictureOf(page)).not.toHaveAttribute('data-drawn-again');
    await page.mouse.up();
    await expect(pictureOf(page)).toHaveAttribute('data-drawn-again', 'yes');
  });

  test('a tap on a curve chooses it at every height', async ({ page }) => {
    await visit(page, linkTo(['y = 2', 'y = -2'], '&window=-10,10,-10,10'));
    for (const height of ['peek', 'half', 'full'] as const) {
      await atHeight(page, height);
      for (const [index, chosen] of [[2, 'y equals minus 2'], [1, 'y equals 2']] as const) {
        const line = await boxAround(graphOf(page).locator(`svg path.curve-${index}`));
        // At Full only the top of the graph shows, so only what is there can be tapped.
        const top = height === 'full' ? await sheetTop(page) : Infinity;
        if (line.y >= top) continue;
        await page.touchscreen.tap(line.x + line.width * 0.65, line.y);
        const selected = curveList(page).getByRole('button', { name: `Select ${chosen}` });
        if (height === 'peek') await expect(peekBox(page)).toHaveAccessibleName(`Change ${chosen}`);
        else await expect(selected).toHaveAttribute('aria-pressed', 'true');
      }
      await grab(page).tap();
      // The graph is drawn at its new size a moment later, and two quick taps on it would be a double tap.
      await page.waitForTimeout(400);
    }
  });

  test('the Menu opens whole, above the sheet, at every height', async ({ page }) => {
    await visit(page, linkTo(['sin x']));
    for (const height of ['peek', 'half', 'full'] as const) {
      await atHeight(page, height);
      await menuButton(page).tap();
      const items = await page.locator('#menu-list').getByRole('button').all();
      expect(items).toHaveLength(8);
      for (const item of items) {
        await expect(item).toBeInViewport({ ratio: 1 });
        expect(await item.evaluate((found) => {
          const { left, top, width, height: tall } = found.getBoundingClientRect();
          return found.contains(document.elementFromPoint(left + width / 2, top + tall / 2));
        }), `${await item.textContent() ?? ''} at ${height}`).toBe(true);
      }
      await expectNoViolations(page);
      await menuButton(page).tap();
      await grab(page).tap();
    }
  });

  test('at every height there are no axe violations', async ({ page }) => {
    await visit(page, linkTo(['y = a x^2', 'r = 1 + 2cos \u03b8']));
    for (const height of ['peek', 'half', 'full'] as const) {
      await atHeight(page, height);
      await expectNoViolations(page);
      await grab(page).tap();
    }
  });
});

test.describe('the keypad', () => {
  test.beforeEach(({}, testInfo) => test.skip(testInfo.project.name === 'desktop', 'a touch screen'));

  test('opens with the box, keeps the phone keyboard shut, and the first key replaces the equation', async ({ page }) => {
    await visit(page);
    await expect(keys(page)).toBeHidden();
    await boxOf(page).tap();
    await expect(keys(page)).toBeVisible();
    await expect(boxOf(page)).toBeFocused();
    await expect(boxOf(page)).toHaveAttribute('inputmode', 'none');
    await tapKeys(page, 'x');
    await expect(boxOf(page)).toHaveValue('x');
    await expect(boxOf(page)).toBeFocused();
    await tapKeys(page, 'x squared', 'minus', '4');
    await expect(boxOf(page)).toHaveValue('x^2-4');
    await expect(onGraph(page, 'min (0, \u22124)')).toBeVisible();
  });

  test('types y = mx + c, and both sliders then move the line', async ({ page }) => {
    await visit(page);
    await boxOf(page).tap();
    await tapKeys(page, 'y', 'equals', 'letters', 'm', 'numbers', 'x', 'plus', 'letters', 'c', 'Done');
    await expect(boxOf(page)).toHaveValue('y=mx+c');
    await expect(keys(page)).toBeHidden();
    await atHeight(page, 'half');
    for (const [name, value] of [['m', '3'], ['c', '-2']] as const) await page.getByRole('slider', { name, exact: true }).fill(value);
    await expectAddress(page, /m=3/);
    await expectAddress(page, /c=-2/);
    await expect(onGraph(page, '(0, \u22122)')).toBeVisible();
  });

  test('a slider that appears while typing from Peek is not left out of sight', async ({ page }) => {
    await visit(page, linkTo(['x^2']));
    await peekBox(page).tap();
    await expect(keys(page)).toBeVisible();
    await tapKeys(page, 'right', 'plus', 'letters', 'c', 'Done');
    await atHeight(page, 'half');
    await expect(page.getByRole('slider', { name: 'c', exact: true })).toBeVisible();
  });

  test('Done keeps the curve and goes back to the height before, and Undo takes the typing back', async ({ page }) => {
    await visit(page, linkTo(['x^2']));
    await peekBox(page).tap();
    await tapKeys(page, 'right', 'minus', '1', 'Done');
    await atHeight(page, 'peek');
    await expect(peekBox(page)).toHaveAccessibleName('Change y equals x squared minus 1');
    await page.getByRole('button', { name: 'Undo', exact: true }).tap();
    await expect(peekBox(page)).toHaveAccessibleName('Change y equals x squared');
  });

  test('Undo and the Menu stay with the graph while typing, and Undo does not put the keys away', async ({ page }) => {
    await visit(page);
    await boxOf(page).tap();
    await tapKeys(page, 'x');
    await page.getByRole('button', { name: 'Undo', exact: true }).tap();
    await expect(boxOf(page)).toHaveValue('y = x^2 - 4');
    await expect(keys(page)).toBeVisible();
    await expect(menuButton(page)).toBeVisible();
  });

  test('the phone keyboard can be had, and the maths keys again', async ({ page }) => {
    await visit(page);
    await boxOf(page).tap();
    await page.getByRole('button', { name: 'Use the phone keyboard' }).tap();
    await expect(keys(page)).toBeHidden();
    await expect(boxOf(page)).toBeFocused();
    await expect(boxOf(page)).not.toHaveAttribute('inputmode');
    await boxOf(page).fill('x^3');
    await page.getByRole('button', { name: 'Use the maths keys' }).tap();
    await expect(keys(page)).toBeVisible();
    await expect(boxOf(page)).toHaveAttribute('inputmode', 'none');
    await tapKeys(page, 'plus', '1', 'Done');
    await expect(boxOf(page)).toHaveValue('x^3+1');
  });

  test('Add a curve opens the keys for a second curve', async ({ page }) => {
    await visit(page, linkTo(['x^2']));
    await grab(page).tap();
    await page.getByRole('button', { name: 'Add a curve' }).tap();
    await expect(keys(page)).toBeVisible();
    await tapKeys(page, 'x', 'plus', '2', 'Done');
    await atHeight(page, 'half');
    await expect(curveList(page).getByRole('listitem')).toHaveCount(2);
    await expectAddress(page, /line=x\+2/);
  });

  test('function keys wrap what is selected, and delete takes an empty function whole', async ({ page }) => {
    await visit(page, linkTo(['x']));
    await peekBox(page).tap();
    await boxOf(page).evaluate((box) => {
      if (box instanceof HTMLInputElement) box.select();
    });
    await tapKeys(page, 'sine');
    await expect(boxOf(page)).toHaveValue('sin(x)');
    await tapKeys(page, 'plus', 'cosine');
    await expect(boxOf(page)).toHaveValue('sin(x)+cos()');
    await tapKeys(page, 'delete');
    await expect(boxOf(page)).toHaveValue('sin(x)+');
  });

  test('a held delete key repeats, and no quick tap is lost', async ({ page }) => {
    await visit(page, linkTo(['x']));
    await peekBox(page).tap();
    await tapKeys(page, 'right');
    for (let tap = 0; tap < 20; tap += 1) {
      await key(page, '1').tap();
      await page.waitForTimeout(60);
    }
    await expect(boxOf(page)).toHaveValue(`x${'1'.repeat(20)}`);
    await key(page, 'delete').hover();
    await page.mouse.down();
    await page.waitForTimeout(1200);
    await page.mouse.up();
    const left = (await boxOf(page).inputValue()).length;
    expect(left).toBeGreaterThan(0);
    expect(left).toBeLessThan(16);
    await page.waitForTimeout(300);
    expect((await boxOf(page).inputValue()).length).toBe(left);
    expect(await key(page, '1').evaluate((found) => getComputedStyle(found).touchAction)).toBe('manipulation');
  });

  test('a long line keeps its cursor in sight', async ({ page }) => {
    await visit(page, linkTo(['x']));
    await peekBox(page).tap();
    await tapKeys(page, 'right');
    for (let count = 0; count < 60; count += 1) await key(page, '7').tap();
    expect(await boxOf(page).evaluate((box) => box.scrollLeft)).toBeGreaterThan(100);
    for (let count = 0; count < 61; count += 1) await key(page, 'left').tap();
    expect(await boxOf(page).evaluate((box) => box.scrollLeft)).toBe(0);
  });

  test('every page fits, with keys big enough to touch and no axe violations', async ({ page }) => {
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 700 });
      await visit(page);
      await boxOf(page).tap();
      for (const step of ['numbers', 'functions', 'hyperbolic functions', 'letters'] as const) {
        if (step !== 'numbers') await key(page, step).tap();
        const sizes = await keys(page).evaluate((group) => ({
          height: group.getBoundingClientRect().height, sideways: group.scrollWidth - group.clientWidth,
          keys: [...group.querySelectorAll('button')].map((button) => ({ name: button.querySelector('.visually-hidden')?.textContent ?? '', ...button.getBoundingClientRect().toJSON(), spills: button.scrollWidth - button.clientWidth })),
        }));
        expect(sizes.height, `${step} at ${width}`).toBeLessThanOrEqual(260);
        expect(sizes.sideways).toBeLessThanOrEqual(0);
        for (const found of sizes.keys) {
          expect(found.height, found.name).toBeGreaterThanOrEqual(44);
          expect(found.width, found.name).toBeGreaterThanOrEqual(40);
          expect(found.spills, `${found.name} is written wider than its key`).toBeLessThanOrEqual(0);
          expect(found.name).not.toBe('');
        }
        await expect(key(page, 'Done')).toBeInViewport({ ratio: 1 });
        await expectNoViolations(page);
      }
      // A strip of graph is left, worth having.
      expect((await boxAround(graphOf(page))).height).toBeGreaterThan(150);
    }
  });

  test('can be used by keyboard: Tab to the keys, Enter and Space to press, and Done leaves the focus somewhere', async ({ page }) => {
    await visit(page, linkTo(['x']));
    await peekBox(page).tap();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'Use the phone keyboard' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(key(page, 'sine')).toBeFocused();
    await key(page, 'x').focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Space');
    await expect(boxOf(page)).toHaveValue('xxx');
    await key(page, 'letters').focus();
    await page.keyboard.press('Enter');
    await expect(key(page, 'a')).toBeVisible();
    await expect(keys(page)).toBeVisible();
    await key(page, 'Done').focus();
    await page.keyboard.press('Enter');
    await expect(keys(page)).toBeHidden();
    await expect(peekBox(page)).toBeFocused();
  });

  test('rotating while typing keeps the line, the keys and some graph', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await visit(page);
    await boxOf(page).tap();
    await tapKeys(page, 'x', 'x squared');
    await page.setViewportSize({ width: 844, height: 390 });
    await expect(app(page)).toHaveAttribute('data-layout', 'side');
    await expect(key(page, 'Done')).toBeInViewport({ ratio: 1 });
    await expect(boxOf(page)).toBeInViewport({ ratio: 1 });
    await expect(boxOf(page)).toHaveValue('x^2');
    expect((await boxAround(graphOf(page))).width).toBeGreaterThan(400);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(app(page)).toHaveAttribute('data-layout', 'sheet');
    await tapKeys(page, 'plus', '1', 'Done');
    await expect(boxOf(page)).toHaveValue('x^2+1');
  });

  test('a command still needs the phone keyboard, and runs from it', async ({ page }) => {
    await visit(page);
    await boxOf(page).tap();
    await page.getByRole('button', { name: 'Use the phone keyboard' }).tap();
    await boxOf(page).fill('window -3 to 3');
    await boxOf(page).press('Enter');
    await expectAddress(page, /window=-3,3/);
  });
});

for (const [width, height] of [[320, 568], [844, 390]] as const) {
  test.describe(`at ${width} by ${height}`, () => {
    test.use({ viewport: { width, height }, ...PHONE });
    test.beforeEach(({}, testInfo) => test.skip(testInfo.project.name !== 'pixel-7', 'one run of each size'));

    test('journey 1: type x^2 - 4 on the keys, read off the roots and the minimum, turn on sketch style', async ({ page }) => {
      await visit(page);
      await boxOf(page).tap();
      await tapKeys(page, 'x', 'x squared', 'minus', '4', 'Done');
      for (const words of ['(\u22122, 0)', '(2, 0)', 'min (0, \u22124)']) await expect(onGraph(page, words)).toBeVisible();
      await page.getByRole('switch', { name: 'Sketch style' }).tap();
      await expect(page.getByRole('switch', { name: 'Sketch style' })).toHaveAttribute('aria-checked', 'true');
      await expect(pictureOf(page)).toHaveAccessibleName(/Minimum point/);
      await expectNoViolations(page);
    });

    test('journeys 9 and 10: the address opens the same graph, and a hostile link breaks nothing', async ({ page }) => {
      await visit(page);
      await boxOf(page).tap();
      await tapKeys(page, 'x', 'x squared', 'x squared', 'Done');
      await expectAddress(page, /line=x\^2\^2/);
      const address = page.url();
      await visit(page, address);
      await expect(pictureOf(page)).toHaveAccessibleName(/x to the power/);
      await visit(page, `${APP_PATH}#v=1&line=%3Cimg%20src%3Dx%20onerror%3Dalert(1)%3E&level=%3Cscript%3E&window=1,1,1,1`);
      await expect(graphOf(page)).toBeVisible();
      await expect(page.locator('img[src="x"]')).toHaveCount(0);
    });

    test('nothing of the page scrolls, and typing shows box, keys and graph together', async ({ page }) => {
      await visit(page, linkTo(['y = a x']));
      expect(await page.evaluate(() => [document.documentElement.scrollHeight - innerHeight, document.documentElement.scrollWidth - innerWidth])).toEqual([0, 0]);
      if (width === 844) await boxOf(page).tap();
      else await peekBox(page).tap();
      for (const part of [boxOf(page), key(page, 'sine'), key(page, 'Done'), menuButton(page)]) await expect(part).toBeInViewport({ ratio: 1 });
      const graph = await boxAround(graphOf(page));
      expect(graph.height).toBeGreaterThan(200);
      await expectNoViolations(page);
    });

    test('with text twice the size the page scrolls, and the graph and every control can be reached', async ({ page }) => {
      await visit(page, linkTo(['y = a x^2']));
      await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
      await expect(app(page)).toHaveAttribute('data-layout', 'page');
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
      const controls = [boxOf(page), graphOf(page), menuButton(page), page.getByRole('button', { name: 'Fit', exact: true }), page.getByRole('button', { name: 'Play a' }), page.getByRole('button', { name: 'Add a curve' })];
      for (const control of controls) {
        await control.scrollIntoViewIfNeeded();
        await expect(control).toBeInViewport();
        await control.click({ trial: true });
      }
      await boxOf(page).scrollIntoViewIfNeeded();
      await boxOf(page).tap();
      for (const name of ['sine', 'x', 'delete', 'Done']) {
        await key(page, name).scrollIntoViewIfNeeded();
        // Text this large leaves boxes on parts of a pixel.
        await expect(key(page, name)).toBeInViewport({ ratio: 0.99 });
      }
      await expectNoViolations(page);
    });
  });
}

test('focus goes box, curves, graph, then the view buttons, under 900 pixels too', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, linkTo(['y = sin x']));
  const order = [
    boxOf(page), curveList(page).getByRole('button', { name: /^Select/ }), curveList(page).getByRole('button', { name: /^Remove/ }),
    page.getByRole('textbox', { name: /Point on the curve/ }), graphOf(page), menuButton(page), page.getByRole('button', { name: 'Fit', exact: true }),
  ];
  await boxOf(page).focus();
  let presses = 0;
  for (const next of order.slice(1)) {
    for (let press = 0; press < 12; press += 1) {
      await page.keyboard.press('Tab');
      presses += 1;
      if (await next.evaluate((found) => found === document.activeElement)) break;
    }
    await expect(next).toBeFocused();
  }
  expect(presses).toBeLessThan(20);
});

test.describe('from 900 pixels up', () => {
  test.beforeEach(({}, testInfo) => test.skip(testInfo.project.name !== 'desktop', 'a mouse'));

  test('the page is as it was: no grab bar, no Peek, and with a mouse no keys', async ({ page }) => {
    for (const width of [900, 1280]) {
      await page.setViewportSize({ width, height: 760 });
      await visit(page);
      await expect(app(page)).toHaveAttribute('data-layout', 'wide');
      await boxOf(page).click();
      await expect(keys(page)).toBeHidden();
      await expect(grab(page)).toBeHidden();
      await expect(peekBox(page)).toBeHidden();
      await expect(boxOf(page)).not.toHaveAttribute('inputmode');
      await expect(page.getByRole('heading', { level: 1, name: 'Graph sketcher' })).toBeInViewport({ ratio: 1 });
      expect((await boxAround(page.locator('.panel'))).width).toBe(340);
    }
  });

  test('a narrow window with a mouse has the sheet, and no keys', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 760 });
    await visit(page, linkTo(['x^2']));
    await peekBox(page).click();
    await expect(boxOf(page)).toBeFocused();
    await expect(keys(page)).toBeHidden();
    await atHeight(page, 'half');
  });

  test.describe('on a wide touch screen', () => {
    test.use({ viewport: { width: 1024, height: 768 }, hasTouch: true, isMobile: true });

    test('the keys go under the box in the panel', async ({ page }) => {
      await visit(page);
      await boxOf(page).tap();
      const [box, pad] = [await boxAround(boxOf(page)), await boxAround(keys(page))];
      expect(pad.y).toBeGreaterThan(box.y + box.height - 1);
      expect(pad.x + pad.width).toBeLessThanOrEqual(340);
      await expect(curveList(page)).toBeVisible();
      for (const button of await keys(page).getByRole('button').all()) expect((await boxAround(button)).width).toBeGreaterThanOrEqual(40);
      await expectNoViolations(page);
      await tapKeys(page, 'x', 'Done');
      await expect(keys(page)).toBeHidden();
    });
  });
});
