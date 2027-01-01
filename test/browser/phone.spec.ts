// The phone sheet and the maths keypad (spec 4.1, 4.3 and 4.6), with fingers.
import type { Locator, Page } from '@playwright/test';
import { APP_PATH } from '../../scripts/test-server.ts';
import { boxAround, boxOf, curveList, expect, expectAddress, expectNoViolations, graphOf, linkTo, lowerPanel, onGraph, open, pictureOf, test } from './app.ts';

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
const key = (page: Page, name: string): Locator => keys(page).locator(`[data-key="${name}"]`);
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
    await lowerPanel(page);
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
          keys: [...group.querySelectorAll('button')].map((button) => ({ name: button.getAttribute('aria-label') ?? '', ...button.getBoundingClientRect().toJSON(), spills: button.scrollWidth - button.clientWidth })),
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
      // A power of a power is bracketed, so that it is not read as x to the power of 2 squared.
      await expectAddress(page, /line=\(x\^2\)\^2/);
      const address = page.url();
      await visit(page, address);
      await expect(pictureOf(page)).toHaveAccessibleName(/x squared close bracket squared/);
      await visit(page, `${APP_PATH}#v=1&line=%3Cimg%20src%3Dx%20onerror%3Dalert(1)%3E&level=%3Cscript%3E&window=1,1,1,1`);
      await expect(graphOf(page)).toBeVisible();
      await expect(page.locator('img[src="x"]')).toHaveCount(0);
    });

    test('nothing of the page scrolls, and typing shows box, keys and graph together', async ({ page }) => {
      await visit(page, linkTo(['y = a x']));
      // On its side the panel has no heights.
      if (width !== 844) await lowerPanel(page);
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

// ---------- What the first round of reviews found ----------

/** The circle's width, and how far its middle is from the graph's: its scale and its centre. */
async function placeOfCircle(page: Page): Promise<readonly number[]> {
  await page.waitForTimeout(500);
  return graphOf(page).evaluate((graph) => {
    const circle = graph.querySelector('svg path.curve')?.getBoundingClientRect();
    const around = graph.getBoundingClientRect();
    return circle === undefined ? [] : [circle.width, circle.x + circle.width / 2 - around.x - around.width / 2, circle.y + circle.height / 2 - around.y - around.height / 2];
  });
}
function expectSamePlace(found: readonly number[], wanted: readonly number[]): void {
  expect(found).toHaveLength(3);
  for (const [index, value] of wanted.entries()) expect(Math.abs((found[index] ?? 1e9) - value), `${found.join(' ')} for ${wanted.join(' ')}`).toBeLessThan(1.5);
}

/** Touches put down and lifted one at a time, as two thumbs do. */
async function fingers(page: Page) {
  const device = await page.context().newCDPSession(page);
  return (type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel', at: readonly { x: number; y: number; id: number }[]) => device.send('Input.dispatchTouchEvent', { type, touchPoints: [...at] });
}
const middleOf = async (target: Locator): Promise<{ x: number; y: number }> => {
  const box = await boxAround(target);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

async function dragGraph(page: Page): Promise<void> {
  const touch = await fingers(page);
  const graph = await boxAround(graphOf(page));
  const start = { x: graph.x + graph.width * 0.3, y: graph.y + Math.min(graph.height, 300) * 0.6, id: 1 };
  await touch('touchStart', [start]);
  for (let move = 1; move <= 5; move += 1) await touch('touchMove', [{ x: start.x + move * 6, y: start.y - move * 3, id: 1 }]);
  await touch('touchEnd', []);
}
/** Chrome ignores a tap within about a tenth of a second of a drag (it stops the glide). No student is that quick. */
const moveFingerAway = (page: Page): Promise<void> => page.waitForTimeout(300);
async function pinchGraph(page: Page): Promise<void> {
  const touch = await fingers(page);
  const graph = await boxAround(graphOf(page));
  const [x, y] = [graph.x + graph.width / 2, graph.y + 120];
  const at = (apart: number) => [{ x: x - apart, y, id: 1 }, { x: x + apart, y, id: 2 }];
  await touch('touchStart', at(60));
  for (let move = 1; move <= 5; move += 1) await touch('touchMove', at(60 - move * 2));
  await touch('touchEnd', []);
}

async function reload(page: Page): Promise<void> {
  await page.waitForTimeout(800);
  await page.reload();
  await expect(graphOf(page)).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

test.describe('round two', () => {
  test.use({ viewport: { width: 390, height: 844 }, ...PHONE });
  test.beforeEach(({}, testInfo) => test.skip(testInfo.project.name !== 'pixel-7', 'one run'));

  const CIRCLE = linkTo(['x^2 + y^2 = 1']);

  for (const [what, move] of [['drag', dragGraph], ['pinch', pinchGraph]] as const) {
    for (const height of ['peek', 'half', 'full'] as const) {
      test(`a graph moved by a ${what} at ${height} is the same after each of four reloads`, async ({ page }) => {
        await visit(page, CIRCLE);
        for (let round = 1; round <= 4; round += 1) {
          for (let taps = 0; taps < ['peek', 'half', 'full'].indexOf(height); taps += 1) await grab(page).tap();
          await atHeight(page, height);
          // At Full the graph's top is all there is to touch.
          if (height === 'full') {
            await grab(page).tap();
            await move(page);
            await moveFingerAway(page);
            await grab(page).tap();
            await grab(page).tap();
          } else await move(page);
          const before = await placeOfCircle(page);
          await reload(page);
          await atHeight(page, 'peek');
          expectSamePlace(await placeOfCircle(page), before);
        }
      });
    }
  }

  test('a graph moved while typing is the same after a reload', async ({ page }) => {
    await visit(page, CIRCLE);
    for (let round = 1; round <= 4; round += 1) {
      await peekBox(page).tap();
      await dragGraph(page);
      const before = await placeOfCircle(page);
      await reload(page);
      expectSamePlace(await placeOfCircle(page), before);
    }
  });

  test('on its side, and where the page scrolls, a moved graph is the same after a reload', async ({ page }) => {
    for (const [width, height] of [[844, 390], [568, 320]] as const) {
      await page.setViewportSize({ width, height });
      await visit(page, CIRCLE);
      await dragGraph(page);
      const once = await placeOfCircle(page);
      await reload(page);
      expectSamePlace(await placeOfCircle(page), once);
    }
  });

  test('Share gives the address that shows the graph as it is, and so does a slider holding the window', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.addInitScript(() => Object.defineProperty(navigator, 'share', { value: undefined }));
    await visit(page, linkTo(['x^2 + y^2 = 4a']));
    await grab(page).tap();
    await page.getByRole('slider', { name: 'a', exact: true }).fill('2');
    await dragGraph(page);
    await moveFingerAway(page);
    await grab(page).tap();
    await grab(page).tap();
    const before = await placeOfCircle(page);
    await menuButton(page).tap();
    await page.getByRole('button', { name: 'Share' }).tap();
    const shared = await page.evaluate(() => navigator.clipboard.readText());
    await visit(page, shared);
    expectSamePlace(await placeOfCircle(page), before);
  });

  test('two thumbs: a second key is heard before the first is let go', async ({ page }) => {
    await visit(page, linkTo(['x']));
    await peekBox(page).tap();
    await key(page, 'right').tap();
    const touch = await fingers(page);
    const [one, two] = [{ ...(await middleOf(key(page, '1'))), id: 1 }, { ...(await middleOf(key(page, '2'))), id: 2 }];
    await touch('touchStart', [one]);
    await touch('touchStart', [one, two]);
    await touch('touchEnd', []);
    await expect(boxOf(page)).toHaveValue('x12');
    await page.waitForTimeout(300);
    await expect(boxOf(page)).toHaveValue('x12');
  });

  test('a key that moves the keys as it types still types once', async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await visit(page, linkTo(['x']));
    await boxOf(page).tap();
    await key(page, 'right').tap();
    // As a line appearing under the box would: the keys move down while the finger is on them.
    await boxOf(page).evaluate((box) => box.addEventListener('input', () => {
      const pad = document.querySelector<HTMLElement>('.keypad');
      if (pad !== null) pad.style.marginTop = `${(Number.parseInt(pad.style.marginTop) || 0) - 52}px`;
    }));
    const touch = await fingers(page);
    await touch('touchStart', [{ ...(await middleOf(key(page, '5'))), id: 1 }]);
    await page.waitForTimeout(80);
    await touch('touchEnd', []);
    await page.waitForTimeout(300);
    await expect(boxOf(page)).toHaveValue('x5');
  });

  test('a held delete stops when let go, when slid off and when the finger is taken away', async ({ page }) => {
    await visit(page, linkTo(['x']));
    await peekBox(page).tap();
    await key(page, 'right').tap();
    for (let tap = 0; tap < 30; tap += 1) await key(page, '7').tap();
    const touch = await fingers(page);
    const at = { ...(await middleOf(key(page, 'delete'))), id: 1 };
    const length = async (): Promise<number> => (await boxOf(page).inputValue()).length;
    for (const end of ['lift', 'slide', 'cancel'] as const) {
      const start = await length();
      await touch('touchStart', [at]);
      // One at once, and no more until it has been held.
      await expect.poll(length).toBe(start - 1);
      await page.waitForTimeout(700);
      if (end === 'slide') await touch('touchMove', [{ ...at, x: at.x - 120 }]);
      else await touch(end === 'lift' ? 'touchEnd' : 'touchCancel', []);
      await page.waitForTimeout(50);
      const stopped = await length();
      expect(stopped).toBeLessThan(start - 1);
      await page.waitForTimeout(400);
      expect(await length(), end).toBe(stopped);
      if (end === 'slide') await touch('touchEnd', []);
    }
  });

  test('a second finger cannot start a drag of the sheet', async ({ page }) => {
    await visit(page, CIRCLE);
    const before = await sheetTop(page);
    const touch = await fingers(page);
    const graph = await boxAround(graphOf(page));
    const first = { x: graph.x + 60, y: graph.y + 200, id: 1 };
    const second = { ...(await middleOf(grab(page))), id: 2 };
    await touch('touchStart', [first]);
    await touch('touchStart', [first, second]);
    await touch('touchMove', [first, { ...second, y: second.y - 300 }]);
    await page.waitForTimeout(100);
    expect(await sheetTop(page)).toBe(before);
    await touch('touchEnd', []);
    await atHeight(page, 'peek');
  });

  test('what was typed is fitted when the keys are put away', async ({ page }) => {
    await visit(page, linkTo(['x^2 + y^2 = 4']));
    await peekBox(page).tap();
    await boxOf(page).evaluate((box) => {
      if (box instanceof HTMLInputElement) box.setSelectionRange(box.value.length - 1, box.value.length);
    });
    await tapKeys(page, '1', '0', '0', 'Done');
    // As it would be fitted from its link: not as it was fitted to the little graph above the keys.
    const afterDone = await placeOfCircle(page);
    await reload(page);
    await grab(page).tap();
    await atHeight(page, 'half');
    expectSamePlace(await placeOfCircle(page), afterDone);
  });

  test('a new address puts the keys away', async ({ page }) => {
    await visit(page, CIRCLE);
    await peekBox(page).tap();
    await expect(keys(page)).toBeVisible();
    await page.evaluate(() => (location.hash = '#v=1&line=x%5E3'));
    await expect(keys(page)).toBeHidden();
    await atHeight(page, 'peek');
  });

  test('Level in the Menu shows the choice, even from typing begun at Peek', async ({ page }) => {
    await visit(page, CIRCLE);
    await peekBox(page).tap();
    await menuButton(page).tap();
    await page.getByRole('button', { name: 'Level', exact: true }).tap();
    await expect(keys(page)).toBeHidden();
    await atHeight(page, 'half');
    await expect(page.getByRole('group', { name: 'Level' })).toBeInViewport({ ratio: 1 });
  });

  test('a key that would pass 200 characters types nothing, and says so', async ({ page }) => {
    await visit(page, linkTo(['x']));
    await peekBox(page).tap();
    const full = `${'1+'.repeat(99)}12`;
    await boxOf(page).evaluate((box, text) => {
      if (!(box instanceof HTMLInputElement)) return;
      box.value = text;
      box.dispatchEvent(new Event('input', { bubbles: true }));
      box.setSelectionRange(2, 2);
    }, full);
    await key(page, 'sine').tap();
    await expect(boxOf(page)).toHaveValue(full);
    await expect(page.locator('.entry')).toContainText('That is too long: I kept the first 200 characters.');
  });

  test('every key is named by what it shows, and axe agrees', async ({ page }) => {
    await visit(page);
    await boxOf(page).tap();
    await expect(key(page, 'sine')).toHaveAccessibleName('sin, sine');
    await expect(key(page, 'natural log')).toHaveAccessibleName('ln, natural log');
    await expect(key(page, 'letters')).toHaveAccessibleName('abc, letters');
    await expectNoViolations(page);
  });

  test('a page key pressed from a keyboard leaves the focus on the way back', async ({ page }) => {
    await visit(page, linkTo(['x']));
    await peekBox(page).tap();
    await key(page, 'letters').focus();
    await page.keyboard.press('Enter');
    await expect(key(page, 'numbers')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(key(page, 'letters')).toBeFocused();
  });

  test('Shift and Tab out of the box, typing from Peek, goes back to the Peek button', async ({ page }) => {
    await visit(page, CIRCLE);
    await peekBox(page).tap();
    await page.keyboard.press('Shift+Tab');
    await expect(peekBox(page)).toBeFocused();
    await atHeight(page, 'peek');
  });

  test('a new slider is at the top of the panel when Done brings it', async ({ page }) => {
    for (const [width, height] of [[320, 568], [390, 844], [844, 390]] as const) {
      await page.setViewportSize({ width, height });
      await visit(page, linkTo(['x^2']));
      if (width === 844) await boxOf(page).tap();
      else await peekBox(page).tap();
      await tapKeys(page, 'right', 'plus', 'letters', 'c', 'Done');
      const slider = await boxAround(page.locator('.slider').first());
      const under = width === 844 ? await boxAround(page.locator('.panel')) : await boxAround(grab(page));
      const top = width === 844 ? under.y : under.y + under.height;
      expect(slider.y - top, `${width}`).toBeGreaterThanOrEqual(-1);
      expect(slider.y - top, `${width}`).toBeLessThan(24);
    }
  });

  test('while typing, the line under the box shows the equation as read, and nothing jumps', async ({ page }) => {
    await visit(page, linkTo(['x']));
    await peekBox(page).tap();
    const asRead = page.locator('.as-read');
    await expect(asRead).toBeVisible();
    await expect(asRead).toHaveAttribute('aria-hidden', 'true');
    const places = async () => [(await boxAround(boxOf(page))).y, (await boxAround(keys(page))).y];
    const before = await places();
    await tapKeys(page, 'right', 'divide', '2');
    await expect(asRead.locator('mfrac')).toHaveCount(1);
    expect(await places()).toEqual(before);
    await tapKeys(page, 'plus', 'open bracket');
    await expect(page.locator('.problem')).toBeVisible();
    await expect(asRead).toBeHidden();
    expect(await places()).toEqual(before);
    await page.setViewportSize({ width: 390, height: 580 });
    await expect(asRead).toBeHidden();
  });

  test('on a small phone the examples are in sight at a first visit', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await visit(page);
    await expect(page.getByRole('list', { name: 'Examples' }).getByRole('button').first()).toBeInViewport({ ratio: 1 });
  });

  test('with text twice the size every column of keys is on the screen', async ({ page }) => {
    for (const width of [390, 412]) {
      await page.setViewportSize({ width, height: 844 });
      await visit(page, linkTo(['x']));
      await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
      await expect(app(page)).toHaveAttribute('data-layout', 'page');
      await boxOf(page).tap();
      for (const name of ['delete', 'Done']) {
        await expect(key(page, name)).toBeVisible();
        const found = await boxAround(key(page, name));
        expect(found.x + found.width, `${name} at ${width}`).toBeLessThanOrEqual(width);
      }
      expect(await keys(page).evaluate((group) => group.scrollWidth - group.clientWidth)).toBeLessThanOrEqual(0);
    }
  });

  test('Help says where the maths keys are', async ({ page }) => {
    await visit(page);
    await menuButton(page).tap();
    await page.getByRole('button', { name: 'Help' }).tap();
    const help = page.getByRole('dialog', { name: 'Help' });
    for (const words of ['abc page', 'f(x) page', 'keyboard button beside the box', 'Done']) await expect(help).toContainText(words);
    await expectNoViolations(page);
  });

  test('a tapped example does not take the focus to the box', async ({ page }) => {
    await visit(page);
    await page.getByRole('list', { name: 'Examples' }).getByRole('button').nth(1).tap();
    await expect(boxOf(page)).not.toBeFocused();
    await expect(keys(page)).toBeHidden();
  });

  test('a drag of the sheet downwards shows graph behind it, and the facts drag it too', async ({ page }) => {
    await visit(page, linkTo(['x^2 - 1']));
    await grab(page).tap();
    const touch = await fingers(page);
    const at = { ...(await middleOf(grab(page))), id: 1 };
    await touch('touchStart', [at]);
    for (let move = 1; move <= 5; move += 1) await touch('touchMove', [{ ...at, y: at.y + move * 30 }]);
    await page.waitForTimeout(100);
    const [graph, top] = [await boxAround(graphOf(page)), await sheetTop(page)];
    expect(graph.y + graph.height).toBeGreaterThanOrEqual(top - 1);
    await touch('touchCancel', []);
    await atHeight(page, 'half');
    await grab(page).tap();
    await grab(page).tap();
    await atHeight(page, 'peek');
    const facts = { ...(await middleOf(page.locator('.peek-facts'))), id: 1 };
    await touch('touchStart', [facts]);
    // Slowly, so that it is a drag and not a flick.
    for (let move = 1; move <= 5; move += 1) {
      await page.waitForTimeout(80);
      await touch('touchMove', [{ ...facts, y: facts.y - move * 45 }]);
    }
    await touch('touchEnd', []);
    // Half or Full, by how fast the machine made the drag.
    await expect(app(page)).toHaveAttribute('data-sheet', /^(half|full)$/);
  });

  test('on its side a mistake shows the line marked, and at 568 by 320 the box stays on the screen', async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await visit(page, linkTo(['x']));
    await boxOf(page).tap();
    await tapKeys(page, 'right', 'plus', 'open bracket');
    await expect(page.locator('.marked-line')).toBeVisible();
    await expect(key(page, 'Done')).toBeInViewport({ ratio: 1 });
    await page.setViewportSize({ width: 568, height: 320 });
    await visit(page, linkTo(['x']));
    const box = (await peekBox(page).isVisible()) ? peekBox(page) : boxOf(page);
    await box.tap();
    await expect(boxOf(page)).toBeInViewport({ ratio: 1 });
    await expect(key(page, 'Done')).toBeInViewport({ ratio: 0.99 });
  });
});

// ---------- The keypad fixes before Release 1 ----------

const overflowRound = (page: Page): Promise<readonly number[]> => page.evaluate(() => {
  const [panel, pad] = [document.querySelector('.panel'), document.querySelector('.keypad')];
  return panel === null || pad === null ? [] : [panel.scrollHeight - panel.clientHeight, pad.scrollWidth - pad.clientWidth];
});

/** Two thumbs: the second lands before the first has lifted, and both then lift. */
async function twoThumbs(page: Page, first: string, second: string): Promise<void> {
  const touch = await fingers(page);
  const [one, two] = [{ ...(await middleOf(key(page, first))), id: 1 }, { ...(await middleOf(key(page, second))), id: 2 }];
  await touch('touchStart', [one]);
  await touch('touchStart', [one, two]);
  await touch('touchEnd', []);
}

async function typeAt(page: Page): Promise<void> {
  if (await peekBox(page).isVisible()) await peekBox(page).tap();
  else await boxOf(page).tap();
}

test.describe('keypad fixes', () => {
  test.use({ viewport: { width: 390, height: 844 }, ...PHONE });
  test.beforeEach(({}, testInfo) => test.skip(testInfo.project.name !== 'pixel-7', 'one run'));

  const CIRCLE = linkTo(['x^2 + y^2 = 1']);

  test('two thumbs are both heard where the page scrolls', async ({ page }) => {
    await page.setViewportSize({ width: 568, height: 320 });
    await visit(page, linkTo(['x']));
    await expect(app(page)).toHaveAttribute('data-layout', 'page');
    await typeAt(page);
    await key(page, 'right').tap();
    await key(page, '1').scrollIntoViewIfNeeded();
    await twoThumbs(page, '1', '2');
    await expect(boxOf(page)).toHaveValue('x12');
    await page.waitForTimeout(300);
    await expect(boxOf(page)).toHaveValue('x12');
  });

  test('a scroll that starts on a key scrolls the page and types nothing', async ({ page }) => {
    await page.setViewportSize({ width: 568, height: 320 });
    await visit(page, linkTo(['x']));
    await typeAt(page);
    await key(page, '1').scrollIntoViewIfNeeded();
    const before = await page.evaluate(() => scrollY);
    const touch = await fingers(page);
    const from = { ...(await middleOf(key(page, '1'))), id: 1 };
    await touch('touchStart', [from]);
    for (let move = 1; move <= 8; move += 1) await touch('touchMove', [{ ...from, y: from.y + move * 15 }]);
    await touch('touchEnd', []);
    await expect.poll(() => page.evaluate(() => scrollY)).toBeLessThan(before);
    await page.waitForTimeout(300);
    await expect(boxOf(page)).toHaveValue('x');
  });

  test('on its side an offer leaves nothing to scroll round the keys, and two thumbs are heard', async ({ page }) => {
    for (const [width, height] of [[844, 390], [667, 375]] as const) {
      await page.setViewportSize({ width, height });
      await visit(page, linkTo(['1/2x']));
      await boxOf(page).tap();
      await key(page, 'right').tap();
      await expect(page.locator('.suggestions button')).toBeVisible();
      await expect.poll(() => overflowRound(page)).toEqual([0, 0]);
      // And the offer is not cut off.
      expect(await page.locator('.entry').evaluate((entry) => entry.scrollHeight - entry.clientHeight)).toBeLessThanOrEqual(0);
      await twoThumbs(page, '3', '4');
      await expect(boxOf(page)).toHaveValue('1/2x34');
    }
  });

  test('at 320 with large text the keys do not scroll sideways', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    for (const size of ['150%', '200%']) {
      await visit(page, linkTo(['x']));
      await page.evaluate((wanted) => (document.documentElement.style.fontSize = wanted), size);
      await expect(app(page)).toHaveAttribute('data-layout', 'page');
      await boxOf(page).tap();
      for (const next of ['functions', 'letters']) {
        expect((await overflowRound(page))[1], size).toBe(0);
        await key(page, next).tap();
      }
      expect((await overflowRound(page))[1], size).toBe(0);
    }
  });

  test('the set-out line is there from 680 pixels high, with fractions full size, and empty for an empty box', async ({ page }) => {
    const asRead = page.locator('.as-read');
    await page.setViewportSize({ width: 390, height: 680 });
    await visit(page, linkTo(['1/x']));
    await typeAt(page);
    await expect(asRead).toBeVisible();
    expect((await boxAround(asRead.locator('mfrac'))).height).toBeGreaterThan(25);
    await page.setViewportSize({ width: 390, height: 679 });
    await expect(asRead).toBeHidden();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(asRead).toBeVisible();
    await key(page, 'right').tap();
    for (let presses = 0; presses < 3; presses += 1) await key(page, 'delete').tap();
    await expect(boxOf(page)).toHaveValue('');
    await expect(asRead.locator('math')).toHaveCount(0);
  });

  test('a wide tablet, which lists the curve beside the keys, does not set it out a second time', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 1000 });
    await visit(page, linkTo(['x^2']));
    await boxOf(page).tap();
    await expect(keys(page)).toBeVisible();
    await expect(page.locator('.as-read')).toBeHidden();
  });

  test('Share from Peek after a drag gives the graph as it is', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.addInitScript(() => Object.defineProperty(navigator, 'share', { value: undefined }));
    await visit(page, CIRCLE);
    await dragGraph(page);
    const before = await placeOfCircle(page);
    await moveFingerAway(page);
    await menuButton(page).tap();
    await page.getByRole('button', { name: 'Share' }).tap();
    const shared = await page.evaluate(() => navigator.clipboard.readText());
    await visit(page, shared);
    expectSamePlace(await placeOfCircle(page), before);
  });

  test('the address follows a phone turned on its side', async ({ page }) => {
    await visit(page, CIRCLE);
    await dragGraph(page);
    await page.waitForTimeout(800);
    const upright = page.url();
    await page.setViewportSize({ width: 844, height: 390 });
    await expect(app(page)).toHaveAttribute('data-layout', 'side');
    const turned = await placeOfCircle(page);
    await expect.poll(() => page.url()).not.toBe(upright);
    await reload(page);
    expectSamePlace(await placeOfCircle(page), turned);
  });

  test('a new address closes the keypad itself, not only what shows of it', async ({ page }) => {
    await visit(page, CIRCLE);
    await peekBox(page).tap();
    await expect(keys(page)).toBeVisible();
    await page.evaluate(() => (location.hash = '#v=1&line=x%5E3'));
    await expect(page.locator('.keypad')).toHaveAttribute('hidden', '');
    await expect(page.locator('.swap-keyboard')).toHaveAttribute('hidden', '');
  });

  test('delete held with a mouse repeats, stops when let go, and a click deletes one', async ({ page }) => {
    await visit(page, linkTo(['x']));
    await peekBox(page).tap();
    await key(page, 'right').tap();
    for (let presses = 0; presses < 20; presses += 1) await key(page, '7').tap();
    const at = await middleOf(key(page, 'delete'));
    const length = async (): Promise<number> => (await boxOf(page).inputValue()).length;
    await page.mouse.click(at.x, at.y);
    await page.waitForTimeout(600);
    expect(await length()).toBe(20);
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.waitForTimeout(800);
    await page.mouse.up();
    const stopped = await length();
    expect(stopped).toBeLessThan(18);
    await page.waitForTimeout(400);
    expect(await length()).toBe(stopped);
  });

  test('on its side the whole Menu is on the screen', async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await visit(page, CIRCLE);
    await menuButton(page).tap();
    const list = page.locator('.menu-list');
    await expect(list).toBeVisible();
    expect(await list.evaluate((found) => found.scrollHeight - found.clientHeight)).toBe(0);
    await expect(page.getByRole('button', { name: 'Help' })).toBeInViewport({ ratio: 1 });
    await expectNoViolations(page);
  });

  test('Help with a finger names each key\'s page, with at least among them', async ({ page }) => {
    await visit(page);
    await menuButton(page).tap();
    await page.getByRole('button', { name: 'Help' }).tap();
    const help = page.getByRole('dialog', { name: 'Help' });
    for (const words of ['/ on the 123 page', 'for, <, >, \u2264 and \u2265 on the abc page']) await expect(help).toContainText(words);
  });
});

// ---------- The second round on the keypad fixes ----------

test.describe('keys that stay still, and fingers that are not typing', () => {
  test.use({ viewport: { width: 390, height: 844 }, ...PHONE });
  test.beforeEach(({}, testInfo) => test.skip(testInfo.project.name !== 'pixel-7', 'one run'));

  const placeOf = async (page: Page, name: string): Promise<readonly number[]> => {
    const { x, y } = await boxAround(key(page, name));
    return [x, y];
  };

  for (const [width, height] of [[1024, 768], [1180, 820], [1024, 600], [932, 430], [844, 390], [667, 375]] as const) {
    test('at ' + width + ' by ' + height + ' the keys and the box do not move for a message or an offer', async ({ page }) => {
      await page.setViewportSize({ width, height });
      for (const [link, names, shown] of [[['x'], ['right', 'plus'], '.problem'], [['1/2x'], ['right'], '.suggestions button']] as const) {
        await visit(page, linkTo(link));
        await boxOf(page).tap();
        await expect(keys(page)).toBeVisible();
        const before = [await boxAround(boxOf(page)), await placeOf(page, 'x'), await placeOf(page, '7')];
        await tapKeys(page, ...names);
        await expect(page.locator(shown)).toBeVisible();
        await expect(page.locator(shown)).toBeInViewport({ ratio: 1 });
        expect([await boxAround(boxOf(page)), await placeOf(page, 'x'), await placeOf(page, '7')]).toEqual(before);
        // It covers no key.
        const [message, pad] = [await boxAround(page.locator(shown)), await boxAround(keys(page))];
        expect(message.x >= pad.x + pad.width || message.y >= pad.y + pad.height || message.y + message.height <= pad.y).toBe(true);
        await expectNoViolations(page);
      }
    });
  }

  test('room is made under a new slider, and none is kept while typing', async ({ page }) => {
    const room = () => page.locator('.panel').evaluate((panel) => {
      panel.style.setProperty('--tail', '300px');
      const after = getComputedStyle(panel, '::after');
      return after.content === 'none' ? 0 : parseFloat(after.height);
    });
    for (const [width, height] of [[390, 844], [844, 390]] as const) {
      await page.setViewportSize({ width, height });
      await visit(page, linkTo(['x']));
      expect(await room()).toBe(300);
      await typeAt(page);
      await expect(keys(page)).toBeVisible();
      expect(await room()).toBe(0);
    }
  });

  /** A page that scrolls, with the keys up and "x" in the box. */
  async function typingWherePageScrolls(page: Page): Promise<void> {
    await page.setViewportSize({ width: 568, height: 320 });
    await visit(page, linkTo(['x']));
    await expect(app(page)).toHaveAttribute('data-layout', 'page');
    await typeAt(page);
    await key(page, 'right').tap();
    await key(page, '1').scrollIntoViewIfNeeded();
  }

  test('of two thumbs where the page scrolls, the one that landed first is typed first', async ({ page }) => {
    await typingWherePageScrolls(page);
    const touch = await fingers(page);
    const [one, two] = [{ ...(await middleOf(key(page, '1'))), id: 1 }, { ...(await middleOf(key(page, '2'))), id: 2 }];
    await touch('touchStart', [one]);
    await touch('touchStart', [one, two]);
    await expect(boxOf(page)).toHaveValue('x');
    // The second lifts while the first is still down.
    await touch('touchEnd', [two]);
    await expect(boxOf(page)).toHaveValue('x12');
    await touch('touchEnd', []);
    await page.waitForTimeout(300);
    await expect(boxOf(page)).toHaveValue('x12');
  });

  test('when the browser takes one finger, neither is typed', async ({ page }) => {
    await typingWherePageScrolls(page);
    await page.evaluate(() => document.addEventListener('pointerdown', (event) => (document.body.dataset.lastFinger = String(event.pointerId)), { capture: true }));
    const touch = await fingers(page);
    const [one, two] = [{ ...(await middleOf(key(page, '1'))), id: 1 }, { ...(await middleOf(key(page, '2'))), id: 2 }];
    await touch('touchStart', [one]);
    await touch('touchStart', [one, two]);
    // A browser may say so of one finger before the other: the other was part of the same movement.
    const second = Number(await page.locator('body').getAttribute('data-last-finger'));
    await key(page, '2').dispatchEvent('pointercancel', { pointerId: second, bubbles: true });
    await touch('touchEnd', []);
    await page.waitForTimeout(300);
    await expect(boxOf(page)).toHaveValue('x');
  });

  // A second finger gives no click, so the page key and Done are clicked as a screen reader clicks them.
  for (const [press, shows] of [['letters', 'a'], ['Done', null]] as const) {
    test('the ' + press + ' key types the letter of a finger still waiting before it does its own work', async ({ page }) => {
      await typingWherePageScrolls(page);
      const touch = await fingers(page);
      await touch('touchStart', [{ ...(await middleOf(key(page, '1'))), id: 1 }]);
      await expect(boxOf(page)).toHaveValue('x');
      await key(page, press).dispatchEvent('click');
      await expect(boxOf(page)).toHaveValue('x1');
      if (shows !== null) await expect(key(page, shows)).toBeVisible();
      await touch('touchEnd', []);
      await page.waitForTimeout(300);
      await expect(boxOf(page)).toHaveValue('x1');
    });
  }

  for (const [doing, firstStep, secondStep] of [['a pinch', -12, 12], ['a two-finger scroll', 15, 15]] as const) {
    test(doing + ' on the keys types nothing', async ({ page }) => {
      await typingWherePageScrolls(page);
      const touch = await fingers(page);
      const [one, two] = [{ ...(await middleOf(key(page, '1'))), id: 1 }, { ...(await middleOf(key(page, '3'))), id: 2 }];
      await touch('touchStart', [one]);
      await touch('touchStart', [one, two]);
      for (let move = 1; move <= 8; move += 1) {
        const moved = (finger: typeof one, step: number) => (doing === 'a pinch' ? { ...finger, x: finger.x + move * step } : { ...finger, y: finger.y + move * step });
        await touch('touchMove', [moved(one, firstStep), moved(two, secondStep)]);
      }
      await touch('touchEnd', []);
      await page.waitForTimeout(300);
      await expect(boxOf(page)).toHaveValue('x');
    });
  }

  for (const [how, far] of [['just over the edge', 6], ['well away sideways', 90]] as const) {
    test('a finger that slides ' + how + ' of its key types nothing where the page scrolls', async ({ page }) => {
      await typingWherePageScrolls(page);
      const around = await boxAround(key(page, '1'));
      const from = { x: around.x + around.width - 2, y: around.y + around.height / 2, id: 1 };
      const touch = await fingers(page);
      await touch('touchStart', [from]);
      for (let move = 1; move <= 3; move += 1) await touch('touchMove', [{ ...from, x: from.x + (far * move) / 3 }]);
      await touch('touchEnd', []);
      await page.waitForTimeout(300);
      await expect(boxOf(page)).toHaveValue('x');
    });
  }

  test('a held delete where the page scrolls repeats, and lifting the finger deletes nothing more', async ({ page }) => {
    await page.setViewportSize({ width: 568, height: 320 });
    await visit(page, linkTo(['x+1+2+3+4+5+6+7+8+9+x+1+2+3+4+5+6+7+8+9']));
    await typeAt(page);
    await key(page, 'right').tap();
    const length = (await boxOf(page).inputValue()).length;
    // Counts what is typed from the moment the finger lifts.
    await page.evaluate(() => {
      let isLifted = false;
      document.addEventListener('pointerup', () => (isLifted = true), { capture: true });
      document.addEventListener('input', () => {
        if (isLifted) document.body.dataset.typedAfter = String(Number(document.body.dataset.typedAfter ?? 0) + 1);
      }, { capture: true });
    });
    await key(page, 'delete').scrollIntoViewIfNeeded();
    const touch = await fingers(page);
    await touch('touchStart', [{ ...(await middleOf(key(page, 'delete'))), id: 1 }]);
    await expect.poll(async () => (await boxOf(page).inputValue()).length).toBeLessThan(length - 2);
    await touch('touchEnd', []);
    await page.waitForTimeout(300);
    await expect(page.locator('body')).not.toHaveAttribute('data-typed-after');
  });

  test('the Help on touch says how sin squared x is typed', async ({ page }) => {
    await visit(page);
    await menuButton(page).tap();
    await page.getByRole('button', { name: 'Help' }).tap();
    await expect(page.getByRole('dialog')).toContainText('sin, then x');
  });
});
