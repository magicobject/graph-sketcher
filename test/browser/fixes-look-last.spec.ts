// The last fixes to how the screen looks (spec 3, E4, E8, E9 and C1; spec 4.6): the dot's coordinates, the menu, the
// note with Fit, and Help.
import type { Locator, Page } from '@playwright/test';
import { boxAround, boxOf, expect, expectNoViolations, graphOf, linkTo, open, test, type Box } from './app.ts';

const NOTE = 'Some points are not labelled. Tap a dot to see what it is, or zoom in.';
const menuButton = (page: Page): Locator => page.getByRole('button', { name: 'Menu', exact: true });
const isInside = (inner: Box, outer: Box): boolean => inner.x >= outer.x - 0.5 && inner.y >= outer.y - 0.5
  && inner.x + inner.width <= outer.x + outer.width + 0.5 && inner.y + inner.height <= outer.y + outer.height + 0.5;
const doubleText = (page: Page) => page.evaluate(() => {
  document.documentElement.style.fontSize = '200%';
});

/** What is wrong with the coordinates of the dot, or null when they are there, on the graph and clear of the buttons. */
const faultWithTraceLabel = (page: Page): Promise<string | null> => graphOf(page).evaluate((graph) => {
  const area = graph.getBoundingClientRect();
  const dot = graph.querySelector('svg .trace')?.getBoundingClientRect();
  if (dot === undefined) return 'no dot';
  const [across, down] = [dot.left + dot.width / 2, dot.top + dot.height / 2];
  if (across < area.left || across > area.right || down < area.top || down > area.bottom) return null;
  const label = graph.querySelector('svg .label-trace')?.getBoundingClientRect();
  if (label === undefined) return 'no label';
  // Without the space above and below the letters.
  const [top, bottom] = [label.top + 2, label.bottom - 2];
  if (label.left < area.left || label.right > area.right || top < area.top || bottom > area.bottom) return 'off the graph';
  const covering = [...graph.querySelectorAll('button')].map((button) => ({ name: button.textContent, box: button.getBoundingClientRect() }))
    .find(({ box }) => box.width > 0 && label.left < box.right && box.left < label.right && top < box.bottom && box.top < bottom);
  return covering === undefined ? null : `under ${covering.name}`;
});

test('E8 on a phone the dot always has its coordinates, inside the graph and with nothing over them', async ({ page }) => {
  for (const [width, height] of [[320, 568], [390, 844]] as const) {
    await page.setViewportSize({ width, height });
    for (const line of ['sin x', 'tan x', 'e^(-x) sin x', '(x^2 - 1)/(x - 2)']) {
      await page.goto('about:blank');
      await open(page, linkTo([line]));
      const at = page.getByRole('textbox', { name: /Point on the curve/ });
      for (const x of ['-3', '-0.4', '0.5', '1.3', '3']) {
        await at.fill(x);
        await at.press('Enter');
        const place = `${line} at ${x}, ${width} wide`;
        await expect(graphOf(page).locator('svg .trace')).toHaveCount(1);
        // Measured all at once, and again until the labels have settled.
        await expect.poll(() => faultWithTraceLabel(page), place).toBeNull();
      }
    }
  }
});

test('E8 the plate behind the coordinates is solid white, and lies over the curve', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await open(page, linkTo(['tan x']));
  const at = page.getByRole('textbox', { name: /Point on the curve/ });
  await at.fill('-3');
  await at.press('Enter');
  const plate = graphOf(page).locator('svg .plate');
  await expect(plate).toHaveCount(1);
  expect(await plate.evaluate((found) => [getComputedStyle(found).fill, getComputedStyle(found).fillOpacity])).toEqual(['rgb(255, 255, 255)', '1']);
  expect(await plate.evaluate((found) => found.nextElementSibling?.classList.contains('label-trace'))).toBe(true);
  await expectNoViolations(page);
});

test('X8 every item of the menu can be reached on the smallest phone, by touch and by keyboard', async ({ page }) => {
  for (const [width, height, isDoubled] of [[320, 568, false], [844, 390, false], [320, 568, true], [1280, 800, false]] as const) {
    await page.setViewportSize({ width, height });
    await page.goto('about:blank');
    await open(page, linkTo(['sin x']));
    if (isDoubled) await doubleText(page);
    await menuButton(page).click();
    const list = page.locator('#menu-list');
    const items = await list.getByRole('button').all();
    expect(items).toHaveLength(width < 900 ? 8 : 4);
    const listBox = await boxAround(list);
    expect(isInside(listBox, { x: 0, y: 0, width, height }), `${width} by ${height}`).toBe(true);
    if (width === 320 && !isDoubled) for (const item of items) expect(isInside(await boxAround(item), listBox), 'no scrolling needed').toBe(true);
    if (width === 320 || width === 1280) await expectNoViolations(page);
    // What is really there, on top, once the keyboard has got to it.
    for (const item of items) {
      await page.keyboard.press('Tab');
      await expect(item).toBeFocused();
      expect(await item.evaluate((found) => {
        const { left, top, width: across, height: down } = found.getBoundingClientRect();
        return found.contains(document.elementFromPoint(left + across / 2, top + down / 2));
      }), `${await item.textContent() ?? ''} at ${width} by ${height}`).toBe(true);
    }
    await page.keyboard.press('Escape');
    await expect(list).toBeHidden();
    await expect(menuButton(page)).toBeFocused();
  }
});

test('E9 pressing Fit in the note leaves the keyboard on the graph', async ({ page }) => {
  for (const width of [320, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('about:blank');
    await open(page, linkTo(['x^2'], '&window=-5,5,-60,-50'));
    const fit = page.getByRole('button', { name: 'Fit the curve in view' });
    const sentenceEnd = await fit.evaluate((found) => {
      const range = document.createRange();
      const words = found.previousSibling;
      if (words === null) return null;
      range.selectNodeContents(words);
      const last = [...range.getClientRects()].at(-1);
      const button = found.getBoundingClientRect();
      return last === undefined || last.bottom < button.top ? null : button.left - last.right;
    });
    if (sentenceEnd !== null) expect(sentenceEnd, 'a gap before the button').toBeGreaterThanOrEqual(6);
    await expectNoViolations(page);
    await fit.focus();
    await page.keyboard.press('Enter');
    await expect(fit).toHaveCount(0);
    await expect(graphOf(page)).toBeFocused();
  }
});

test('C1 the heading and Close of Help stay in view, however far it is scrolled', async ({ page }) => {
  for (const [width, height, isDoubled] of [[320, 568, false], [320, 568, true], [844, 390, false], [1280, 800, false]] as const) {
    await page.setViewportSize({ width, height });
    await page.goto('about:blank');
    await open(page);
    if (isDoubled) await doubleText(page);
    await menuButton(page).click();
    await page.getByRole('button', { name: 'Help', exact: true }).click();
    const help = page.getByRole('dialog', { name: 'Help' });
    const text = help.getByRole('group', { name: 'Maths, keys and commands' });
    // The keyboard can scroll it straight away.
    await expect(text).toBeFocused();
    for (const isAtEnd of [false, true]) {
      if (isAtEnd) await text.evaluate((found) => found.scrollTo(0, found.scrollHeight));
      await expect(help.getByRole('heading', { name: 'Help' })).toBeInViewport({ ratio: 1 });
      await expect(help.getByRole('button', { name: 'Close' })).toBeInViewport({ ratio: 1 });
    }
    await expect(help.getByRole('checkbox')).toBeInViewport({ ratio: 1 });
    expect(await text.evaluate((found) => found.scrollWidth - found.clientWidth), 'no sideways scroll').toBeLessThanOrEqual(0);
    await expectNoViolations(page);
    await help.getByRole('button', { name: 'Close' }).click();
    await expect(help).toBeHidden();
  }
});

test('K3 on a phone the note is just above Key features, and says to tap a dot', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await open(page, linkTo(['sin(3x)', 'cos(3x)', 'tan x']));
  const note = page.getByText(NOTE).filter({ visible: true });
  await expect(note).toHaveCount(1);
  const [noteBox, facts] = [await boxAround(note), await boxAround(page.locator('.key-features summary'))];
  expect(facts.y - noteBox.y - noteBox.height).toBeGreaterThanOrEqual(0);
  expect(facts.y - noteBox.y - noteBox.height).toBeLessThan(24);
  expect(noteBox.y).toBeGreaterThan((await boxAround(boxOf(page))).y);
  await expectNoViolations(page);
});
