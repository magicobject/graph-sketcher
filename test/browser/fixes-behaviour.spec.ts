// What the first review of the interface found, tried as a student would: with real key presses, at a human speed.
import { boxAround, boxOf, curveList, expect, expectAddress, expectNoViolations, graphOf, linkTo, onGraph, open, pictureOf, raisePanel, screenPlaceOf, test } from './app.ts';
import type { Page } from '@playwright/test';

const HUMAN_MS = 150;
const WINDOW = '&window=-5,5,-6,6';
const undoButton = (page: Page) => page.getByRole('button', { name: 'Undo', exact: true });
const dot = (page: Page) => page.getByRole('slider', { name: 'Point on the curve' });
const said = (page: Page, words: string | RegExp) => page.getByRole('paragraph').filter({ hasText: words });
const nameOf = async (page: Page): Promise<string> => (await pictureOf(page).getAttribute('aria-label')) ?? '';

/** The circle on the graph: its width, and how far it is from the middle of the graph. */
const circleOf = (page: Page) => graphOf(page).evaluate((graph) => {
  const circle = graph.querySelector('svg path.curve')?.getBoundingClientRect();
  const whole = graph.getBoundingClientRect();
  return circle === undefined ? null : {
    width: circle.width, offCentreX: circle.x + circle.width / 2 - whole.x - graph.clientWidth / 2, offCentreY: circle.y + circle.height / 2 - whole.y - graph.clientHeight / 2,
  };
});

/** Selects all of the box and types over it, as slowly as a person does. */
async function typeOver(page: Page, words: string, delayMs = HUMAN_MS): Promise<void> {
  await boxOf(page).focus();
  await page.keyboard.press('Control+a');
  await page.keyboard.type(words, { delay: delayMs });
}

for (const words of ['window -5 to 5', 'area 0 to 3', 'fit', 'window 5 to -5']) {
  test(`"${words}" typed slowly leaves the curve, the box and the history as they were`, async ({ page }) => {
    await open(page, linkTo(['x^3 - 3x']));
    await expect(onGraph(page, 'max (\u22121, 2)')).toBeVisible();
    await typeOver(page, words);
    // Longer than the pause that ends a step of typing.
    await page.waitForTimeout(1500);
    await expect(said(page, 'Press Enter to run this command.')).toBeVisible();
    await expect(pictureOf(page)).toHaveAccessibleName(/x cubed minus 3 ?x/);
    await page.keyboard.press('Enter');
    await expect(boxOf(page)).toHaveValue('x^3 - 3x');
    await expect(pictureOf(page)).toHaveAccessibleName(/x cubed minus 3 ?x/);
    await expect(said(page, 'Press Enter to run this command.')).toBeHidden();
    if (words === 'window -5 to 5') {
      await expectAddress(page, /window=-5,5,/);
      await undoButton(page).click();
      await expect.poll(() => page.url()).not.toContain('window=');
    }
    await expect(undoButton(page)).toBeDisabled();
    await expect(boxOf(page)).toHaveValue('x^3 - 3x');
  });
}

test('a pause after "a" on the way to "area" does no harm, and neither does deleting letter by letter', async ({ page }) => {
  await open(page, linkTo(['x + 2']));
  await typeOver(page, 'a');
  await expect(page.getByRole('slider', { name: 'a', exact: true })).toBeVisible();
  await page.waitForTimeout(1500);
  await page.keyboard.type('rea 0 to 3', { delay: 40 });
  await page.keyboard.press('Enter');
  await expect(boxOf(page)).toHaveValue('x + 2');
  await expect(undoButton(page)).toBeDisabled();
  for (let count = 0; count < 'x + 2'.length; count += 1) await page.keyboard.press('Backspace');
  await page.waitForTimeout(1300);
  await page.keyboard.type('fit', { delay: 40 });
  await page.keyboard.press('Enter');
  await expect(boxOf(page)).toHaveValue('x + 2');
  await expect(undoButton(page)).toBeDisabled();
});

test('after a refused command the box follows the graph', async ({ page }) => {
  await open(page, linkTo(['x', 'x^2']));
  await typeOver(page, 'x + 1', 20);
  await page.keyboard.press('Enter');
  await typeOver(page, 'window 5 to -5', 20);
  await page.keyboard.press('Enter');
  await expect(said(page, 'Type a window like this: window -5 to 5.')).toBeVisible();
  await expect(boxOf(page)).toHaveValue('x + 1');
  await undoButton(page).click();
  await expect(boxOf(page)).toHaveValue('x');
  await expect(pictureOf(page)).toHaveAccessibleName(/^Graph of y equals x\./);
  // A command not yet run gives way too, once its curve is changed.
  await typeOver(page, 'wind', 20);
  await page.keyboard.type('ow', { delay: 20 });
  await page.getByRole('button', { name: 'Redo', exact: true }).or(undoButton(page)).first().focus();
  await curveList(page).getByRole('button', { name: 'Select y equals x squared' }).click();
  await expect(boxOf(page)).toHaveValue('x^2');
});

test('what a command says is a plain note, and only a mistake is in the red box', async ({ page }) => {
  await open(page, linkTo(['x']));
  const redBox = page.locator('#equation-problem');
  for (const [command, words] of [['fit', 'Fitted to the curves.'], ['area 0 to 3', 'This is coming soon: the Area tool.'], ['clear', 'Everything is cleared. Undo brings it back.']] as const) {
    await typeOver(page, command, 10);
    await page.keyboard.press('Enter');
    await expect(said(page, words)).toBeVisible();
    await expect(redBox).toBeHidden();
    await expectNoViolations(page);
  }
});

test('going into the box selects an equation the app put there, and a second click places the cursor', async ({ page }) => {
  await open(page);
  await boxOf(page).click();
  await page.keyboard.type('x^3');
  await expect(boxOf(page)).toHaveValue('x^3');
  // Away from the box. The app's name, which this used to click, is not on a phone's screen.
  await graphOf(page).focus();
  // Now it is the student's own.
  await boxOf(page).click();
  await page.keyboard.press('End');
  await page.keyboard.type(' + 1');
  await expect(boxOf(page)).toHaveValue('x^3 + 1');
});

test('an example just chosen is ready to be typed over, and two clicks place the cursor in it', async ({ page, hasTouch }) => {
  await open(page);
  await page.getByRole('list', { name: 'Examples' }).getByRole('button', { name: /natural log/ }).click();
  // On a touch screen the graph is what was asked for: the box is left until it is tapped.
  if (hasTouch) await boxOf(page).click();
  await expect(boxOf(page)).toBeFocused();
  await page.keyboard.type('2x');
  await expect(boxOf(page)).toHaveValue('2x');
  await open(page, linkTo(['y = sin x']));
  await page.reload();
  await raisePanel(page);
  await boxOf(page).click();
  await boxOf(page).click();
  await page.keyboard.press('End');
  await page.keyboard.type(' + 1');
  await expect(boxOf(page)).toHaveValue('y = sin x + 1');
});

test('a line too long is cut, and says so', async ({ page }) => {
  await open(page);
  await boxOf(page).fill(`x${' + 1'.repeat(60)}`);
  await expect(said(page, 'That is too long: I kept the first 200 characters.')).toBeVisible();
  expect((await boxOf(page).inputValue()).length).toBe(200);
});

test('E8 a tapped point far along a flat curve is not called exact', async ({ page }) => {
  await open(page, linkTo(['tanh x'], '&window=25,35,-2,2'));
  const on = await screenPlaceOf(page, 30, 1);
  await page.mouse.click(on.x, on.y);
  await expect(dot(page)).toHaveAttribute('aria-valuetext', /^\(30, \u2248 1\.00\)$/);
  await expect(page.getByRole('status')).toHaveText(/\u2248 1\.00/);
});

test('E8 the keyboard takes the dot over a gap, and never loses it', async ({ page }) => {
  await open(page, linkTo(['1/x'], WINDOW));
  const box = page.getByRole('textbox', { name: /Point on the curve/ });
  await box.fill('0.2');
  await box.press('Enter');
  await dot(page).focus();
  for (let press = 0; press < 12; press += 1) {
    await page.keyboard.press('ArrowLeft');
    // Long enough to be drawn: a dot that vanishes takes the focus with it.
    await page.waitForTimeout(60);
    await expect(dot(page)).toBeFocused();
  }
  expect(Number(await dot(page).getAttribute('aria-valuenow'))).toBeLessThan(0);
});

test('E8 a tap beside a steep curve puts the dot within a few pixels', async ({ page }) => {
  await open(page, linkTo(['1/x'], WINDOW));
  const at = await screenPlaceOf(page, 0.2, 5);
  await page.mouse.click(at.x - 9, at.y);
  const found = await boxAround(dot(page));
  expect(Math.hypot(found.x + found.width / 2 - (at.x - 9), found.y + found.height / 2 - at.y)).toBeLessThan(14);
});

test('E8 the dot holds at a feature on the way, by key press, and is never carried past one', async ({ page }) => {
  await open(page, linkTo(['(x - 0.333)^2 - 1'], WINDOW));
  await expect(onGraph(page, /^min/)).toBeVisible();
  const box = page.getByRole('textbox', { name: /Point on the curve/ });
  await box.fill('0');
  await box.press('Enter');
  await dot(page).focus();
  const seen: number[] = [];
  for (let press = 0; press < 12; press += 1) {
    const before = (await dot(page).getAttribute('aria-valuenow')) ?? '';
    await page.keyboard.press('ArrowRight');
    await expect(dot(page)).not.toHaveAttribute('aria-valuenow', before);
    seen.push(Number(await dot(page).getAttribute('aria-valuenow')));
  }
  expect(seen.some((value) => Math.abs(value - 0.333) < 1e-9)).toBe(true);
  expect(seen.at(-1)).toBeGreaterThan(0.4);
});

test('E9 a curve typed out of view is fitted again, and moving away from every curve offers Fit', async ({ page }) => {
  await open(page, linkTo(['x'], WINDOW));
  await typeOver(page, 'x^2 + 50', 30);
  await expect(onGraph(page, 'min (0, 50)')).toBeVisible();
  await undoButton(page).click();
  await expectAddress(page, /window=-5,5,-6,6/);
  await open(page, linkTo(['x^2'], '&window=-5,5,-60,-50'));
  await page.reload();
  await expect(said(page, 'The curve is out of view.')).toBeVisible();
  await expectNoViolations(page);
  await page.getByRole('button', { name: 'Fit the curve in view' }).click();
  await expect(said(page, 'The curve is out of view.')).toBeHidden();
  await expect(pictureOf(page)).toHaveAccessibleName(/Minimum point.*\(0, 0\)/);
  await expect.poll(() => page.url()).not.toContain('window=');
});

test('E9 when there is nothing to fit, the graph says why', async ({ page }) => {
  await open(page, linkTo(['sqrt(-1 - x^2)']));
  await expect(graphOf(page).getByText(/^I can't find any points to draw for /)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Fit the curve in view' })).toHaveCount(0);
  await typeOver(page, '1/(a x)', 20);
  await page.getByRole('textbox', { name: 'a value' }).fill('0');
  await page.getByRole('textbox', { name: 'a value' }).press('Enter');
  await expect(graphOf(page).getByText(/^I can't find any points to draw for [^\n]* when a = 0\.$/)).toBeVisible();
});

test('E7 play is one step to undo though the graph is moved meanwhile, and Undo stops it', async ({ page }) => {
  await open(page, linkTo(['a x^2'], `${WINDOW}&a=1`));
  await page.getByRole('button', { name: 'Play a' }).click();
  for (let press = 0; press < 5; press += 1) {
    await graphOf(page).press('ArrowRight');
    await page.waitForTimeout(150);
  }
  await undoButton(page).click();
  await expect(page.getByRole('button', { name: 'Play a' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'a value' })).toHaveValue('1');
  await page.waitForTimeout(300);
  await expect(page.getByRole('textbox', { name: 'a value' })).toHaveValue('1');
  for (let press = 0; press < 5; press += 1) await page.keyboard.press('Control+z');
  await expect(undoButton(page)).toBeDisabled();
  await expectAddress(page, /window=-5,5,-6,6/);
});

test('E7 and E9 a slider does not move the window, and the link then holds it', async ({ page }) => {
  await open(page, linkTo(['x^2 - a']));
  await expect(onGraph(page, 'min (0, \u22121)')).toBeVisible();
  const grid = (): Promise<string | null> => graphOf(page).evaluate((graph) => graph.querySelector('svg .grid')?.getAttribute('d') ?? null);
  const before = await grid();
  expect(before).not.toBeNull();
  await page.getByRole('slider', { name: 'a', exact: true }).fill('4');
  await expect(onGraph(page, 'min (0, \u22124)')).toBeVisible();
  await expectAddress(page, /window=/);
  expect(await grid()).toBe(before);
});

test('slider values and the point are exact, or say they are rounded, and echo what was typed', async ({ page }) => {
  await open(page, linkTo(['a x']));
  const value = page.getByRole('textbox', { name: 'a value' });
  await value.fill('1/3');
  await value.press('Tab');
  await expect(value).toHaveValue('1/3');
  await value.fill('sqrt(23)');
  await value.press('Tab');
  await expect(value).toHaveValue('sqrt(23)');
  const end = page.getByRole('textbox', { name: 'a to' });
  await end.fill('2pi');
  await end.press('Tab');
  await expect(end).toHaveValue('2pi');
  await expectAddress(page, /a=4\.795831/);
  await page.reload();
  await raisePanel(page);
  await expect(value).toHaveValue('\u2248 4.80');
  await value.focus();
  await expect(value).toHaveValue(/^4\.795831/);
  await value.press('Tab');
  await expect(value).toHaveValue('\u2248 4.80');
  await expectAddress(page, /a=4\.795831/);
  const point = page.getByRole('textbox', { name: /Point on the curve/ });
  await point.fill('1.3');
  await point.press('Tab');
  await expect(point).toHaveValue('1.3');
  await expect(dot(page)).toHaveAttribute('aria-valuetext', /^\(1\.3, /);
});

test('the point says when it is out of view, and the angle is called theta', async ({ page }) => {
  await open(page, linkTo(['x^2'], WINDOW));
  const point = page.getByRole('textbox', { name: /Point on the curve/ });
  await point.fill('4');
  await point.press('Enter');
  await expect(page.getByText('(4, 16). This point is out of view.')).toBeVisible();
  await open(page, linkTo(['r = 1 + cos \u03b8']));
  await page.reload();
  await raisePanel(page);
  await expect(page.getByRole('textbox', { name: 'Point on the curve: theta =' })).toBeVisible();
  await expect(page.getByText('Point on the curve: \u03b8 =')).toBeVisible();
});

test('the table groups its rows under each curve, and says what it does not list', async ({ page }) => {
  await open(page, linkTo(['x^2', 'x']));
  await page.getByText('Key features', { exact: true }).first().click();
  const table = page.getByRole('table', { name: 'Key features' });
  await expect(table.getByRole('math')).toHaveCount(4);
  await expect(table.getByRole('row').filter({ hasText: 'Meet at (0, 0)' })).toHaveCount(1);
  await expect(table.getByRole('row').filter({ hasText: 'Meet at (1, 1)' })).toHaveCount(1);
  expect(await nameOf(page)).toContain('y equals x squared and y equals x meet at (0, 0)');
  await expectNoViolations(page);
  await open(page, linkTo(['x^2 + y^2 = 9']));
  await page.reload();
  await raisePanel(page);
  await page.getByText('Key features', { exact: true }).first().click();
  await expect(page.getByText('This app lists key features for y = \u2026 curves only.')).toBeVisible();
});

test('the graph is described, and names each slider value', async ({ page }) => {
  await open(page, linkTo(['a x'], '&a=3'));
  await expect(graphOf(page)).toHaveAccessibleDescription('Arrow keys move, plus and minus zoom, 0 fits.');
  await expect(pictureOf(page)).toHaveAccessibleName(/ a = 3\.$/);
});

test('E4 the last good graph survives another curve being added, but not a new address', async ({ page }) => {
  await open(page, linkTo(['x^2 - 4']));
  await typeOver(page, 'x^2 - 9', 10);
  await page.keyboard.type(' + &', { delay: 10 });
  await page.getByRole('button', { name: 'Add a curve' }).click();
  await expect(boxOf(page)).toHaveValue('');
  await page.keyboard.type('x^2 + 7', { delay: 10 });
  await expect(pictureOf(page)).toHaveAccessibleName(/x squared plus 7/);
  expect(await nameOf(page)).toContain('x squared minus 9');
  // g is not defined there, so the second line has nothing to show, least of all the curve that was here before.
  await page.evaluate(() => (location.hash = '#v=1&line=x%5E3&line=y%3Dg(x)'));
  await expect(pictureOf(page)).toHaveAccessibleName(/^Graph of y equals x cubed/);
  expect(await nameOf(page)).not.toContain('squared');
});

test('a chosen window keeps its scale and its centre when the graph changes size', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'a window that can be resized');
  await open(page, linkTo(['x^2 + y^2 = 4'], WINDOW));
  await expect.poll(() => circleOf(page)).not.toBeNull();
  const before = await circleOf(page);
  await page.setViewportSize({ width: 1000, height: 560 });
  await page.waitForTimeout(500);
  const after = await circleOf(page);
  expect(Math.abs((after?.width ?? 0) - (before?.width ?? 0))).toBeLessThan(1);
  expect(Math.hypot(after?.offCentreX ?? 99, after?.offCentreY ?? 99)).toBeLessThan(1);
});

test('P2 the ray turns as a polar curve is played', async ({ page }) => {
  await open(page, linkTo(['r = 1 + 2cos \u03b8']));
  const ray = (): Promise<string> => graphOf(page).evaluate((graph) => graph.querySelector('svg .ray')?.outerHTML ?? '');
  await page.getByRole('button', { name: 'Play the curve' }).click();
  await expect.poll(ray).not.toBe('');
  const seen = new Set<string>();
  for (let look = 0; look < 5; look += 1) {
    seen.add(await ray());
    await page.waitForTimeout(150);
  }
  expect(seen.size).toBeGreaterThan(3);
});

test.describe('with fingers', () => {
  test.beforeEach(({}, testInfo) => test.skip(testInfo.project.name === 'desktop', 'a touch screen'));

  test('a drag of the view that becomes a pinch is taken back first, and is no step of its own', async ({ page }) => {
    await open(page, linkTo(['x^2 - 4'], WINDOW));
    const device = await page.context().newCDPSession(page);
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', fingers: readonly { x: number; y: number }[]) =>
      device.send('Input.dispatchTouchEvent', { type, touchPoints: fingers.map((finger, id) => ({ ...finger, id })) });
    const from = await screenPlaceOf(page, 3, 3);
    const moved = { x: from.x - 60, y: from.y };
    const other = { x: moved.x, y: moved.y + 80 };
    await touch('touchStart', [from]);
    await touch('touchMove', [{ x: from.x - 30, y: from.y }]);
    await touch('touchMove', [moved]);
    await expectAddress(page, /window=(?!-5,5)/);
    await touch('touchStart', [moved, other]);
    await touch('touchEnd', []);
    await expectAddress(page, /window=-5,5,-6,6/);
    await expect(undoButton(page)).toBeDisabled();
  });

  test('losing the finger without a word ends the touch', async ({ page }) => {
    await open(page, linkTo(['x^2 - 4'], WINDOW));
    await graphOf(page).evaluate((graph) => {
      const picture = graph.querySelector('svg');
      const event = (type: string, x: number): PointerEvent => new PointerEvent(type, { pointerId: 1, pointerType: 'touch', clientX: x, clientY: 200, bubbles: true, isPrimary: true });
      if (picture === null) return;
      picture.setPointerCapture = () => undefined;
      picture.dispatchEvent(event('pointerdown', 100));
      picture.dispatchEvent(event('lostpointercapture', 100));
      // A new touch, by one finger: were the first still counted, this would be a pinch.
      const second = (type: string, x: number): PointerEvent => new PointerEvent(type, { pointerId: 2, pointerType: 'touch', clientX: x, clientY: 200, bubbles: true });
      picture.dispatchEvent(second('pointerdown', 100));
      picture.dispatchEvent(second('pointermove', 160));
      picture.dispatchEvent(second('pointerup', 160));
    });
    await expectAddress(page, /window=(?!-5,5)/);
    // Moved, not zoomed.
    const [left = 0, right = 0] = /window=([^&]+)/.exec(decodeURIComponent(page.url()))?.[1]?.split(',').map(Number) ?? [];
    expect(right - left).toBeCloseTo(10, 6);
  });
});

const SLOW = [1, 2, 3, 4, 5, 6].map((factor) => `tan(sin(${factor + 3}x)50) + |sin(${factor + 14}x)|`);

/** Notes the longest time the page is too busy to answer, from before the app begins. */
async function watchForWaits(page: Page): Promise<() => Promise<number>> {
  await page.addInitScript(() => {
    let last = performance.now();
    let longest = 0;
    setInterval(() => {
      const now = performance.now();
      longest = Math.max(longest, now - last);
      last = now;
      document.documentElement.setAttribute('data-longest-wait', String(longest));
    }, 5);
    document.addEventListener('test-forget-waits', () => (longest = 0));
  });
  return async () => {
    const longestMs = Number(await page.evaluate(() => document.documentElement.getAttribute('data-longest-wait')));
    await page.evaluate(() => document.dispatchEvent(new Event('test-forget-waits')));
    return Math.round(longestMs);
  };
}

test('spec 4.8: six very hard curves open, and are dragged, without a freeze for their key features', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'one machine is enough for a timing');
  const longestWaitMs = await watchForWaits(page);
  await open(page, linkTo(SLOW));
  await expect(graphOf(page).getByText(/I can't label all/).first()).toBeVisible();
  await page.waitForTimeout(2000);
  const openingMs = await longestWaitMs();
  const from = await boxAround(graphOf(page));
  const start = { x: from.x + 200, y: from.y + from.height / 2 };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 10, start.y);
  await page.waitForTimeout(200);
  await longestWaitMs();
  const picture = () => pictureOf(page).getAttribute('viewBox');
  const before = await picture();
  for (let step = 2; step <= 12; step += 1) {
    await page.mouse.move(start.x + step * 10, start.y);
    await page.waitForTimeout(20);
  }
  expect(await picture()).not.toBe(before);
  const draggingMs = await longestWaitMs();
  await page.mouse.up();
  await expect.poll(picture).toMatch(/^0 0 /);
  console.log(`six very hard curves: longest wait ${openingMs} ms to open, ${draggingMs} ms while dragging`);
  // The features alone took over 10 seconds here. What is left is working out where the six curves go.
  expect(openingMs).toBeLessThan(6000);
  expect(draggingMs).toBeLessThan(200);
});

test('S1 a link opened just after typing is not lost to the late writing of the address', async ({ page }) => {
  await open(page);
  // The first change is written at once and the next one waits its turn, so the last one is still to be written.
  for (const text of ['2x', '2x + 1', '2x + 12']) await boxOf(page).fill(text);
  // The browser has the new address before the page hears of it. Here the page hears of it well after the writing is due.
  await page.evaluate(async (address) => {
    history.replaceState(null, '', `#${address}`);
    await new Promise((resolve) => setTimeout(resolve, 700));
    dispatchEvent(new HashChangeEvent('hashchange'));
  }, linkTo(['y = sin x']).split('#')[1] ?? '');
  await raisePanel(page);
  await expect(boxOf(page)).toHaveValue('y = sin x');
  await expectAddress(page, /sin/);
});

test('E9 pressing Degrees while a slider plays fits the curve again', async ({ page }) => {
  await open(page, linkTo(['a sin x'], '&a=1'));
  await page.getByRole('button', { name: 'Play a' }).click();
  await expectAddress(page, /window=/);
  await page.getByRole('button', { name: 'Degrees' }).click();
  // The slider holds the new window still, and it reaches 360.
  await expectAddress(page, /window=-\d+(\.\d+)?,[34]\d\d/);
});

test('E9 on a graph under 480 px wide, trig in radians opens one turn wide, and both axes are always there', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, linkTo(['y = sin x']));
  await expect(pictureOf(page)).toHaveAccessibleName(/\(\u03c0, 0\)/);
  await expect(pictureOf(page)).not.toHaveAccessibleName(/2\u03c0/);
  await open(page, linkTo(['y = x^2 + 50']));
  await expect(onGraph(page, 'min (0, 50)')).toBeVisible();
  // The x-axis is there: its numbers are, and 0 on the y-axis.
  await expect(graphOf(page).locator('svg')).toContainText('\u22124\u22122');
  await expect(graphOf(page).locator('svg').getByText('0', { exact: true })).toBeVisible();
});

test('P5 a tap on the top of a circle reads (0, 1), and so do the arrow keys', async ({ page }) => {
  await open(page, linkTo(['(cos t, sin t)']));
  // Read from the picture: equal scales can show more than the window in the link.
  const circle = await boxAround(graphOf(page).locator('svg path.curve').first());
  await page.mouse.click(circle.x + circle.width / 2, circle.y + 1);
  await expect(dot(page)).toHaveAttribute('aria-valuetext', /\u03c0\/2.*\(0, 1\)/);
  await dot(page).focus();
  await page.keyboard.press('ArrowRight');
  await expect(dot(page)).not.toHaveAttribute('aria-valuetext', /\(0, 1\)/);
  await page.keyboard.press('ArrowLeft');
  await expect(dot(page)).toHaveAttribute('aria-valuetext', /\u03c0\/2.*\(0, 1\)/);
});
