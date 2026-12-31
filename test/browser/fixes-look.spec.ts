// How the screen looks (spec 3, E6, E9 and K3; spec 4.2, 4.4 and 4.6): what the first reviews found.
import type { Locator, Page } from '@playwright/test';
import { boxAround, boxOf, curveList, expect, expectNoViolations, graphOf, linkTo, onGraph, open, test, type Box } from './app.ts';

const NOTE = 'Some points are not labelled. Tap a dot to see what it is, or zoom in.';

const doubleText = (page: Page) => page.evaluate(() => {
  document.documentElement.style.fontSize = '200%';
});
const overlap = (first: Box, second: Box): boolean => first.x < second.x + second.width - 1 && second.x < first.x + first.width - 1
  && first.y < second.y + second.height - 1 && second.y < first.y + first.height - 1;
const sidewaysScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);

async function boxesOf(found: Locator): Promise<readonly { readonly name: string; readonly box: Box }[]> {
  const boxes = [];
  for (const each of await found.all()) {
    if (await each.isVisible()) boxes.push({ name: (await each.textContent()) ?? '', box: await boxAround(each) });
  }
  return boxes;
}

/** How far the nearest point of the drawn curves is from the middle of each label, dot and thin line, measured on the page. */
const measured = (page: Page) => graphOf(page).evaluate((graph) => {
  const curves = [...graph.querySelectorAll('svg.graph path.curve')].flatMap((path) => {
    if (!(path instanceof SVGPathElement)) return [];
    const length = path.getTotalLength();
    return Array.from({ length: Math.ceil(length / 1.5) }, (_, index) => path.getPointAtLength(index * 1.5)).map(({ x, y }) => ({ x, y }));
  });
  const labels = [...graph.querySelectorAll('svg.graph .label')].flatMap((label) => {
    if (!(label instanceof SVGGraphicsElement)) return [];
    const { x, y, width, height } = label.getBBox();
    // Without the space above and below the letters.
    return [{ words: label.textContent, x, y: y + height * 0.2, width, height: height * 0.6 }];
  });
  const leaders = [...graph.querySelectorAll('svg.graph .leader')].map((line) => ['x1', 'y1', 'x2', 'y2'].map((name) => Number(line.getAttribute(name))));
  const dots = [...graph.querySelectorAll('svg.graph .dot')].map((dot) => ({ x: Number(dot.getAttribute('cx')), y: Number(dot.getAttribute('cy')) }));
  const isIn = (place: { x: number; y: number }, box: { x: number; y: number; width: number; height: number }): boolean =>
    place.x > box.x && place.x < box.x + box.width && place.y > box.y && place.y < box.y + box.height;
  const alongLeaders = leaders.flatMap(([x1 = 0, y1 = 0, x2 = 0, y2 = 0]) => Array.from({ length: 19 }, (_, index) => ({ x: x1 + ((x2 - x1) * index) / 20, y: y1 + ((y2 - y1) * index) / 20 })));
  return {
    labelCount: labels.length,
    dotCount: dots.length,
    onCurves: labels.filter((label) => curves.some((place) => isIn(place, label))).map((label) => label.words),
    underLeaders: labels.filter((label) => alongLeaders.some((place) => isIn(place, label))).map((label) => label.words),
    dotsOffCurves: dots.map((dot) => Math.min(...curves.map((place) => Math.hypot(place.x - dot.x, place.y - dot.y)))).filter((distancePx) => distancePx > 2),
  };
});

test('K3 on the page: no label on a curve, no thin line through a label, and every dot on its curve', async ({ page }) => {
  for (const line of ['sin x', 'e^(-x) sin x', '(x^2 - 1)/(x - 2)', 'x^3 - 4x']) {
    for (const extra of ['', '&sketch=1']) {
      await page.goto('about:blank');
      await open(page, linkTo([line], extra));
      await expect.poll(async () => (await measured(page)).labelCount).toBeGreaterThan(1);
      const { onCurves, underLeaders, dotsOffCurves } = await measured(page);
      expect({ line, onCurves, underLeaders, dotsOffCurves }).toEqual({ line, onCurves: [], underLeaders: [], dotsOffCurves: [] });
    }
  }
});

test('K3 a point with no room for its label keeps its dot, in sketch style too, and a note says so', async ({ page }) => {
  await open(page, linkTo(['x^2 - 4']));
  await expect(onGraph(page, 'min (0, \u22124)')).toBeVisible();
  await expect(page.getByText(NOTE).filter({ visible: true })).toHaveCount(0);
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('about:blank');
  await open(page, linkTo(['(x^2 - 1)/(x - 2)'], '&sketch=1'));
  await expect(page.getByText(NOTE).filter({ visible: true })).toHaveCount(1);
  expect((await measured(page)).dotCount).toBe(5);
  await expectNoViolations(page);
});

test('K2 a hole is drawn open, and a point that is there is drawn solid', async ({ page }) => {
  await open(page, linkTo(['(x^2 - 1)/(x - 1)'], '&sketch=1'));
  await expect(onGraph(page, '(1, 2)')).toBeVisible();
  const dots = await graphOf(page).evaluate((graph) => {
    const label = [...graph.querySelectorAll('svg .label')].find((found) => found.textContent === '(1, 2)');
    return [...graph.querySelectorAll('svg .dot')].map((dot) => {
      const { fill, stroke } = getComputedStyle(dot);
      return { isHole: dot.getAttribute('data-id') === label?.getAttribute('data-id'), isOpen: fill === 'rgb(255, 255, 255)' && stroke !== fill };
    });
  });
  expect(dots.filter(({ isHole }) => isHole)).toEqual([{ isHole: true, isOpen: true }]);
  expect(dots.filter(({ isHole }) => !isHole).map(({ isOpen }) => isOpen)).toEqual([false, false]);
});

test('E9 on a phone the highest point is clear of the buttons on the graph', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, linkTo(['3sin(2x) + 10']));
  await expect(onGraph(page, /max/).first()).toBeVisible();
  const buttons = await boxesOf(graphOf(page).locator('button'));
  for (const { box } of await boxesOf(graphOf(page).locator('svg .dot, svg .label'))) {
    for (const button of buttons) expect(overlap(box, button.box), button.name).toBe(false);
  }
});

test('X8 at twice the text size no button covers another, and every equation is whole', async ({ page }) => {
  await open(page, linkTo(['e^(-x) sin x for 0 <= x <= 2pi', '(x + 1)(x - 2)^2', 'y = sin x']));
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    await doubleText(page);
    await expect.poll(() => sidewaysScroll(page)).toBeLessThanOrEqual(0);
    const buttons = await boxesOf(graphOf(page).locator('button'));
    expect(buttons.map(({ name }) => name)).toEqual(expect.arrayContaining(['Degrees', 'Radians', 'Undo', 'Menu', 'Fit', 'Sketch style']));
    buttons.forEach((first, index) => {
      for (const second of buttons.slice(index + 1)) expect(overlap(first.box, second.box), `${first.name} and ${second.name} at ${width}`).toBe(false);
    });
    await expectWholeEquations(page);
  }
});

/** Each equation is inside its row and clear of the button that removes it. */
async function expectWholeEquations(page: Page): Promise<void> {
  for (const row of await curveList(page).getByRole('listitem').all()) {
    const rowBox = await boxAround(row);
    const removeBox = await boxAround(row.getByRole('button', { name: /^Remove/ }));
    const parts = await row.locator('math:visible, math:visible mi, math:visible mn, math:visible mo, .typed-equation:visible > [aria-hidden]').all();
    expect(parts.length).toBeGreaterThan(0);
    for (const part of parts) {
      // Words that wrap are a box for each line.
      const lines = await part.evaluate((found) => [...found.getClientRects()].map(({ x, y, width, height }) => ({ x, y, width, height })));
      for (const line of lines) {
        expect(line.x + line.width).toBeLessThanOrEqual(rowBox.x + rowBox.width + 0.5);
        expect(line.y + line.height).toBeLessThanOrEqual(rowBox.y + rowBox.height + 0.5);
        expect(overlap({ ...line, y: line.y + line.height * 0.25, height: line.height * 0.5 }, { ...removeBox, y: removeBox.y + 10, height: removeBox.height - 20, x: removeBox.x + 12, width: 20 })).toBe(false);
      }
    }
  }
}

test('E2 a long equation is shown whole beside the graph, and is not a stop for the Tab key', async ({ page }) => {
  await open(page, linkTo(['e^(-x) sin x for 0 <= x <= 2pi']));
  await expectWholeEquations(page);
  await curveList(page).getByRole('button', { name: /^Select/ }).focus();
  await page.keyboard.press('Tab');
  await expect(curveList(page).getByRole('button', { name: /^Remove/ })).toBeFocused();
});

test('4.4 the edge of a region is solid or dashed by its sign, on the graph and in the list', async ({ page }) => {
  await open(page, linkTo(['y > x', 'y <= 3', 'y >= -x', 'y < 5']));
  const dashesOf = (selector: string, root: Locator) => root.evaluate((found, wanted) => [1, 2, 3, 4].map((number) => {
    const path = found.querySelector(`${wanted}.curve-${number}`);
    return path === null ? 'missing' : getComputedStyle(path).strokeDasharray === 'none' ? 'solid' : 'dashed';
  }), selector);
  await expect(graphOf(page).locator('svg path.curve')).not.toHaveCount(0);
  expect(await dashesOf('svg path.curve', graphOf(page))).toEqual(['dashed', 'solid', 'solid', 'dashed']);
  expect(await dashesOf('.swatch path.curve', curveList(page))).toEqual(['dashed', 'solid', 'solid', 'dashed']);
  await expect(onGraph(page, 'y > x')).toBeVisible();
  await expectNoViolations(page);
});

test('first visit on a phone: two rows of examples show without scrolling, and go back when a curve is changed', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  const examples = page.getByRole('list', { name: 'Examples' }).getByRole('button');
  await expect(examples.nth(3)).toBeInViewport({ ratio: 1 });
  const before = (await boxAround(graphOf(page))).height;
  await boxOf(page).fill('x^3');
  await expect.poll(async () => (await boxAround(graphOf(page))).height).toBeGreaterThan(before + 50);
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto('about:blank');
  await open(page);
  const tops = (await boxesOf(examples)).map(({ box }) => Math.round(box.y));
  expect(new Set(tops).size, 'six examples in two rows of three').toBe(2);
});

test('on a phone the first equation typed is fitted like the same equation opened from a link', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 });
  await open(page, linkTo(['1/(x - 1) + 2']));
  const places = () => graphOf(page).locator('svg .dot').evaluateAll((dots) => dots.map((dot) => `${dot.getAttribute('cx') ?? ''} ${dot.getAttribute('cy') ?? ''}`));
  await expect.poll(async () => (await places()).length).toBe(2);
  const fromLink = await places();
  await page.goto('about:blank');
  await open(page);
  await boxOf(page).fill('1/(x - 1) + 2');
  await expect.poll(places).toEqual(fromLink);
});

test('4.2 clearing brings back the choice of level and its examples', async ({ page }) => {
  await open(page, linkTo(['x^3']));
  await expect(page.getByRole('group', { name: 'Level' })).toBeHidden();
  await boxOf(page).fill('clear');
  await boxOf(page).press('Enter');
  await expect(page.getByRole('group', { name: 'Level' })).toBeVisible();
  await page.getByRole('list', { name: 'Examples' }).getByRole('button').first().click();
  await expect(boxOf(page)).not.toHaveValue('');
});

test('a mistake says which equation is still showing, in front of it', async ({ page }) => {
  await open(page, linkTo(['x^2 - 4']));
  await boxOf(page).fill('x^2 - 4 + &');
  await expect(curveList(page).getByRole('button', { name: 'Select still showing y equals x squared minus 4' })).toBeVisible();
});

test('Undo with nothing to undo does not look like a part of the graph', async ({ page }) => {
  await open(page);
  const undo = page.getByRole('button', { name: 'Undo', exact: true });
  await expect(undo).toBeDisabled();
  expect(await undo.evaluate((found) => getComputedStyle(found).borderTopStyle)).toBe('solid');
});

test('Help starts with how to type maths', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 600 });
  await open(page);
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('button', { name: 'Help' }).click();
  const help = page.getByRole('dialog', { name: 'Help' });
  await expect(help.getByRole('heading', { name: 'Help' })).toBeInViewport();
  // No table of keys where there is only a finger to use.
  await expect(help.getByRole('table')).toHaveCount(testInfo.project.name === 'desktop' ? 3 : 2);
  await expect(help.getByRole('table').first()).toHaveAccessibleName('Typing maths');
  // With a finger there are the maths keys, so it says which key and page; otherwise what to type.
  const isTouch = testInfo.project.name !== 'desktop';
  await expect(help.getByRole('row', { name: isTouch ? 'Fractions / on the 123 page' : 'Fractions 1/(x - 1)' })).toBeInViewport();
  await expect(help.getByRole('row', { name: isTouch ? 'Part of a curve for, <, >, \u2264 and \u2265 on the abc page' : 'Part of a curve x^2 for 0 <= x < 3' })).toHaveCount(1);
  await expectNoViolations(page);
});
