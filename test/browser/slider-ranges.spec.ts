// A slider's ends and step, from a link or typed on the screen (spec 3, E7a).
import type { Locator, Page } from '@playwright/test';
import { boxAround, boxOf, expect, expectAddress, expectNoViolations, linkTo, open, raisePanel, test } from './app.ts';

const WINDOW = '&window=-5,5,-6,6';
const WHOLE = `${WINDOW}&range=n,1,8,1`;

const slider = (page: Page, name: string): Locator => page.getByRole('slider', { name, exact: true });
const valueBox = (page: Page, name: string): Locator => page.getByRole('textbox', { name: `${name} value` });
const endBox = (page: Page, name: string, end: 'from' | 'to'): Locator => page.getByRole('textbox', { name: `${name} ${end}` });
const hint = (page: Page): Locator => page.locator('.slider-hint');
const hashOf = (page: Page): string => decodeURIComponent(new URL(page.url()).hash);
const button = (page: Page, name: string): Locator => page.getByRole('button', { name, exact: true });

const openWhole = (page: Page, extra = ''): Promise<void> => open(page, linkTo(['y = x^2 + n'], `${WHOLE}${extra}`));

async function typeInto(box: Locator, words: string, key = 'Tab'): Promise<void> {
  await box.fill(words);
  await box.press(key);
}

/** Redo is a button, or on a narrow screen a line in the menu. */
async function redo(page: Page): Promise<void> {
  if (!(await button(page, 'Redo').isVisible())) await button(page, 'Menu').click();
  await button(page, 'Redo').click();
}

/** Takes hold of the slider's thumb and drags it to places along the track (0 to 1), saying the value box at each. */
async function dragTo(page: Page, name: string, places: readonly number[], hasTouch: boolean): Promise<string[]> {
  const range = slider(page, name);
  await range.scrollIntoViewIfNeeded();
  const box = await boxAround(range);
  const y = box.y + box.height / 2;
  const xAt = (place: number): number => box.x + 2 + (box.width - 4) * place;
  const seen: string[] = [];
  const finger = hasTouch ? await page.context().newCDPSession(page) : null;
  const start = { x: xAt(0.5), y };
  if (finger === null) {
    await page.mouse.move(start.x, y);
    await page.mouse.down();
  } else await finger.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] });
  for (const place of places) {
    if (finger === null) await page.mouse.move(xAt(place), y, { steps: 4 });
    else await finger.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: xAt(place), y }] });
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    seen.push(await valueBox(page, name).inputValue());
  }
  if (finger === null) await page.mouse.up();
  else await finger.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  return seen;
}

test('E7a a link gives the ends and the step, and the line under the slider says so', async ({ page }) => {
  await openWhole(page, '&n=3');
  await expect(slider(page, 'n')).toHaveAttribute('min', '1');
  await expect(slider(page, 'n')).toHaveAttribute('max', '8');
  await expect(slider(page, 'n')).toHaveAttribute('step', '1');
  await expect(endBox(page, 'n', 'from')).toHaveValue('1');
  await expect(endBox(page, 'n', 'to')).toHaveValue('8');
  await expect(hint(page)).toHaveText('n moves in steps of 1. Drag the slider to change it.');
  await expectNoViolations(page);
});

test('E7a with more than one slider the line names them with "or" if any has a step', async ({ page }) => {
  await open(page, linkTo(['y = a x^2 + b x + n'], WHOLE));
  await expect(hint(page)).toHaveText('Drag a slider to change a, b or n.');
  await open(page, linkTo(['y = a x + b'], `${WINDOW}&range=a,0,2`));
  await expect(hint(page)).toHaveText('a and b can be any numbers. Drag a slider to change one.');
});

test('E7a dragging keeps to the stops', async ({ page, hasTouch }) => {
  await openWhole(page, '&n=3');
  const seen = await dragTo(page, 'n', [0.6, 0.73, 0.9, 1, 0.22, 0], hasTouch);
  for (const value of seen) expect(value).toMatch(/^[1-8]$/);
  expect(seen[3]).toBe('8');
  expect(seen[5]).toBe('1');
  await expectAddress(page, /&n=1&/);
});

test('E7a a link with ends alone: dragging stays inside them', async ({ page, hasTouch }) => {
  await open(page, linkTo(['y = k^x'], `${WINDOW}&k=2&range=k,0.5,5`));
  const seen = await dragTo(page, 'k', [1, 0], hasTouch);
  expect(seen).toEqual(['5', '0.5']);
  await expectAddress(page, /&k=0\.5&.*range=k,0\.5,5/);
});

test('E7a the arrow keys, Home, End and the page keys go from stop to stop', async ({ page }) => {
  await openWhole(page, '&n=3');
  const presses: readonly (readonly [string, string])[] = [
    ['ArrowRight', '4'], ['ArrowUp', '5'], ['ArrowLeft', '4'], ['ArrowDown', '3'], ['End', '8'], ['ArrowRight', '8'], ['Home', '1'], ['ArrowLeft', '1'], ['PageUp', '2'], ['PageDown', '1'],
  ];
  for (const [key, value] of presses) {
    await slider(page, 'n').press(key);
    await expect(valueBox(page, 'n'), key).toHaveValue(value);
  }
  await expectAddress(page, /&n=1&/);
});

test('E7a the keys on a slider with ends alone keep to them', async ({ page }) => {
  await open(page, linkTo(['y = k^x'], `${WINDOW}&k=2&range=k,0.5,5`));
  await slider(page, 'k').press('Home');
  await expect(valueBox(page, 'k')).toHaveValue('0.5');
  await slider(page, 'k').press('ArrowLeft');
  await expect(valueBox(page, 'k')).toHaveValue('0.5');
  await slider(page, 'k').press('End');
  await expect(valueBox(page, 'k')).toHaveValue('5');
});

test('E7a decimal steps are written short', async ({ page }) => {
  await open(page, linkTo(['y = x + a'], `${WINDOW}&a=0&range=a,0,1,0.1`));
  for (const value of ['0.1', '0.2', '0.3']) {
    await slider(page, 'a').press('ArrowRight');
    await expect(valueBox(page, 'a')).toHaveValue(value);
    await expect(slider(page, 'a')).toHaveAttribute('aria-valuetext', value);
  }
  await expectAddress(page, /&a=0\.3&/);
});

test('E7a a value between stops is kept as it is until the slider is moved', async ({ page }) => {
  await openWhole(page, '&n=2.4');
  await expect(valueBox(page, 'n')).toHaveValue('2.4');
  await expect(slider(page, 'n')).toHaveValue('2');
  await expect(slider(page, 'n')).toHaveAttribute('aria-valuetext', '2.4');
  await slider(page, 'n').focus();
  await slider(page, 'n').blur();
  expect(hashOf(page)).toMatch(/&n=2\.4(&|$)/);
  await expect(button(page, 'Undo')).toBeDisabled();
  await slider(page, 'n').press('ArrowRight');
  await expect(valueBox(page, 'n')).toHaveValue('3');
  await typeInto(valueBox(page, 'n'), '2.5', 'Enter');
  await slider(page, 'n').press('ArrowLeft');
  await expect(valueBox(page, 'n')).toHaveValue('2');
});

test('E7a a typed value outside the ends stretches the track, and the next move goes to a stop', async ({ page, hasTouch }) => {
  await openWhole(page, '&n=3');
  await typeInto(valueBox(page, 'n'), '10.4', 'Enter');
  await expect(slider(page, 'n')).toHaveAttribute('max', '11');
  await expect(slider(page, 'n')).toHaveValue('10');
  await expect(endBox(page, 'n', 'to')).toHaveValue('8');
  await expectAddress(page, /&n=10\.4&/);
  await slider(page, 'n').press('ArrowLeft');
  await expect(valueBox(page, 'n')).toHaveValue('8');
  await typeInto(valueBox(page, 'n'), '-2.5', 'Enter');
  await expect(slider(page, 'n')).toHaveAttribute('min', '-3');
  await expect(endBox(page, 'n', 'from')).toHaveValue('1');
  // A box with the focus is left alone, and a finger on the slider does not take the focus from it.
  await valueBox(page, 'n').blur();
  const [seen] = await dragTo(page, 'n', [1], hasTouch);
  expect(seen).toBe('8');
});

test('E7a ends typed on the screen go into the link, keeping a step that still fits', async ({ page }) => {
  await openWhole(page, '&n=3');
  await typeInto(endBox(page, 'n', 'to'), '20');
  await expect(slider(page, 'n')).toHaveAttribute('max', '20');
  await expectAddress(page, /range=n,1,20,1/);
  await typeInto(endBox(page, 'n', 'to'), '1.5');
  await expectAddress(page, /range=n,1,1\.5(&|$)/);
  await expect(hint(page)).toHaveText('n can be any number. Drag the slider to change it.');
  await typeInto(endBox(page, 'n', 'from'), '-5');
  await typeInto(endBox(page, 'n', 'to'), '5');
  await expect.poll(() => hashOf(page)).not.toContain('range');
});

for (const key of ['Tab', 'Enter']) {
  test(`E7a ends that are not allowed are put back as they were (${key})`, async ({ page }) => {
    await openWhole(page, '&n=3');
    for (const words of ['8', '9', '-2000000', 'x', '']) {
      await typeInto(endBox(page, 'n', 'from'), words, key);
      await expect(endBox(page, 'n', 'from'), words).toHaveValue('1');
    }
    await expect(button(page, 'Undo')).toBeDisabled();
    await expect(slider(page, 'n')).toHaveAttribute('min', '1');
  });
}

test('E7a each change of an end is a step to undo and redo, and clear puts the ends back', async ({ page, hasTouch }) => {
  await openWhole(page, '&n=3');
  await typeInto(endBox(page, 'n', 'from'), '0');
  await typeInto(endBox(page, 'n', 'to'), '10');
  await button(page, 'Undo').click();
  await expect(endBox(page, 'n', 'to')).toHaveValue('8');
  await expect(endBox(page, 'n', 'from')).toHaveValue('0');
  await button(page, 'Undo').click();
  await expect(endBox(page, 'n', 'from')).toHaveValue('1');
  await redo(page);
  await expect(endBox(page, 'n', 'from')).toHaveValue('0');
  await expectAddress(page, /range=n,0,8,1/);
  // A touch screen types commands with the phone's own keyboard, which is another route to the same action.
  if (hasTouch) return;
  await boxOf(page).fill('clear');
  await boxOf(page).press('Enter');
  await expect.poll(() => hashOf(page)).not.toContain('range');
  await boxOf(page).fill('y = n');
  await expect(endBox(page, 'n', 'from')).toHaveValue('\u22125');
});

test('E7a a reload keeps the range', async ({ page }) => {
  await openWhole(page, '&n=3');
  await typeInto(endBox(page, 'n', 'to'), '12');
  await expectAddress(page, /range=n,1,12,1/);
  await page.reload();
  await raisePanel(page);
  await expect(endBox(page, 'n', 'to')).toHaveValue('12');
  await expect(slider(page, 'n')).toHaveAttribute('step', '1');
});

test('E7a the Share button copies the range', async ({ page, context }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'a phone opens its own share sheet');
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openWhole(page, '&n=3');
  await typeInto(endBox(page, 'n', 'to'), '12');
  await button(page, 'Menu').click();
  await button(page, 'Share').click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText()).then(decodeURIComponent)).toContain('range=n,1,12,1');
});

interface Shown { readonly value: string; readonly atMs: number }

/** Plays the slider and notes each value the box shows, with when it did. */
async function watchPlay(page: Page, name: string, count: number): Promise<readonly Shown[]> {
  await page.evaluate((label) => {
    const box = document.querySelector<HTMLInputElement>(`[aria-label="${label} value"]`);
    const seen: { value: string; atMs: number }[] = [];
    Object.assign(window, { seenValues: seen });
    const look = (): void => {
      if (box !== null && box.value !== seen.at(-1)?.value) seen.push({ value: box.value, atMs: performance.now() });
      requestAnimationFrame(look);
    };
    look();
  }, name);
  const read = (): Promise<Shown[]> => page.evaluate(() => (window as unknown as { seenValues: Shown[] }).seenValues);
  await button(page, `Play ${name}`).click();
  await expect.poll(async () => (await read()).length, { timeout: 15_000 }).toBeGreaterThan(count);
  await button(page, `Pause ${name}`).click();
  return (await read()).slice(1, count + 1);
}

for (const motion of ['no-preference', 'reduce'] as const) {
  test(`E7a Play goes from stop to stop, no faster than every 0.8 s for n from 1 to 8 (motion: ${motion})`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: motion });
    await openWhole(page, '&n=6');
    const seen = await watchPlay(page, 'n', 4);
    expect(seen.map(({ value }) => value)).toEqual(['7', '8', '7', '6']);
    const gaps = seen.slice(1).map(({ atMs }, index) => atMs - (seen[index]?.atMs ?? 0));
    for (const gap of gaps) expect(gap).toBeGreaterThan(700);
  });

  test(`E7a Play with many steps never rests between stops (motion: ${motion})`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: motion });
    await open(page, linkTo(['y = x + a'], `${WINDOW}&a=0&range=a,0,3,0.01`));
    const seen = await watchPlay(page, 'a', 3);
    const perMove = motion === 'reduce' ? 0.3 : 0.03;
    expect(seen.map(({ value }) => Number(value))).toEqual([1, 2, 3].map((move) => Number((move * perMove).toFixed(2))));
  });
}

test('E7a Play from between two stops goes to a stop at once', async ({ page }) => {
  await openWhole(page, '&n=2.5');
  await button(page, 'Play n').click();
  await expect(valueBox(page, 'n')).toHaveValue('3', { timeout: 600 });
  await button(page, 'Pause n').click();
});

test('E7a ends changed while a slider plays are followed, and Undo stops it', async ({ page }) => {
  await openWhole(page, '&n=6');
  await button(page, 'Play n').click();
  await typeInto(endBox(page, 'n', 'to'), '20');
  await expect(valueBox(page, 'n')).toHaveValue(/^(9|1\d)$/, { timeout: 5_000 });
  await expect(button(page, 'Pause n')).toBeVisible();
  await button(page, 'Undo').click();
  await expect(button(page, 'Play n')).toBeVisible();
});

test('E7a an address opened while a slider plays stops it and brings its own range', async ({ page }) => {
  await openWhole(page, '&n=6');
  await button(page, 'Play n').click();
  await page.goto(linkTo(['y = x^2 + n'], `${WINDOW}&n=0&range=n,0,2`));
  await raisePanel(page);
  await expect(button(page, 'Play n')).toBeVisible();
  await expect(endBox(page, 'n', 'to')).toHaveValue('2');
  await expect(valueBox(page, 'n')).toHaveValue('0');
});

test('E7a at 320 wide the end boxes show decimals whole', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await open(page, linkTo(['y = a x + b'], `${WINDOW}&range=a,0.25,1.75,0.25&range=b,-0.25,0.125`));
  for (const [name, end, words] of [['a', 'from', '0.25'], ['a', 'to', '1.75'], ['b', 'from', '\u22120.25'], ['b', 'to', '0.125']] as const) {
    const box = endBox(page, name, end);
    await expect(box).toHaveValue(words);
    expect(await box.evaluate((input: HTMLInputElement) => input.scrollWidth - input.clientWidth), words).toBeLessThanOrEqual(0);
  }
  await page.locator('.sliders').screenshot({ path: testInfo.outputPath('ends-at-320.png') });
  await expectNoViolations(page);
});

test('E7a a key that takes the slider nowhere is not a step to undo', async ({ page }) => {
  await open(page, linkTo(['y = x^2 + n'], '&range=n,1,8,1&n=8'));
  await slider(page, 'n').press('End');
  await slider(page, 'n').press('ArrowRight');
  await expect(valueBox(page, 'n')).toHaveValue('8');
  await expect(button(page, 'Undo')).toBeDisabled();
});
