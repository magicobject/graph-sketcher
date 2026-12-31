// The page frame, served as the course site will serve it.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { APP_PATH } from '../../scripts/test-server.ts';

/** Opens the app and returns lists that fill with anything that goes wrong. */
async function openApp(page: Page, baseURL: string): Promise<{ consoleErrors: string[]; strayRequests: string[] }> {
  const consoleErrors: string[] = [];
  const strayRequests: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') consoleErrors.push(message.text());
  });
  page.on('pageerror', (error) => consoleErrors.push(error.message));
  page.on('request', (request) => {
    if (!request.url().startsWith(new URL(APP_PATH, baseURL).href)) strayRequests.push(request.url());
  });
  await page.goto(APP_PATH);
  await expect(page.getByRole('heading', { level: 1, name: 'Graph sketcher' })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  return { consoleErrors, strayRequests };
}

test('loads under the security header with no console errors and no request elsewhere', async ({ page, baseURL }) => {
  const { consoleErrors, strayRequests } = await openApp(page, baseURL ?? '');
  await page.waitForLoadState('networkidle');
  await expect(page.getByRole('group', { name: 'Graph' })).toBeVisible();
  expect(consoleErrors).toEqual([]);
  expect(strayRequests).toEqual([]);
});

test('has no axe violations at the device size and at 320 pixels wide, with no sideways scrolling', async ({ page, baseURL }) => {
  await openApp(page, baseURL ?? '');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.setViewportSize({ width: 320, height: 640 });
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test('has a 340 pixel panel left of the graph when wide, and the graph above it when narrow', async ({ page, baseURL }) => {
  await openApp(page, baseURL ?? '');
  const graph = page.getByRole('group', { name: 'Graph' });
  const panel = page.locator('.panel');
  for (const width of [900, 899, 320]) {
    await page.setViewportSize({ width, height: 700 });
    const graphBox = await graph.boundingBox();
    const panelBox = await panel.boundingBox();
    expect(graphBox).not.toBeNull();
    expect(panelBox).not.toBeNull();
    if (graphBox === null || panelBox === null) return;
    expect(graphBox.height).toBeGreaterThan(200);
    if (width >= 900) {
      expect(panelBox.width).toBe(340);
      expect(graphBox.x).toBe(340);
      expect(graphBox.width).toBe(width - 340);
    } else {
      expect(graphBox.width).toBe(width);
      expect(panelBox.y).toBeGreaterThanOrEqual(graphBox.y + graphBox.height);
    }
  }
});

test('shows Greek letters in Source Sans 3', async ({ page, baseURL }) => {
  await openApp(page, baseURL ?? '');
  const loaded = await page.evaluate(async () => {
    const faces = await Promise.all(['400', '600', '700'].map((weight) => document.fonts.load(`${weight} 16px "Source Sans 3"`, 'x \u03b8 \u03c0')));
    return faces.map((found) => found.filter((face) => face.status === 'loaded').length);
  });
  // One Latin and one Greek face for each weight.
  expect(loaded).toEqual([2, 2, 2]);
});

test('the shared buttons, inputs, tabs and panel looks pass axe and are big enough to touch', async ({ page, baseURL }) => {
  await openApp(page, baseURL ?? '');
  await page.evaluate(() => {
    const samples = document.createElement('div');
    const add = (tag: string, attributes: Record<string, string>, text: string, parent: Element = samples): Element => {
      const made = document.createElement(tag);
      for (const [name, value] of Object.entries(attributes)) made.setAttribute(name, value);
      made.textContent = text;
      parent.append(made);
      return made;
    };
    add('button', { type: 'button' }, 'Fit');
    add('button', { type: 'button', class: 'primary' }, 'Done');
    add('button', { type: 'button', 'aria-pressed': 'true' }, 'Sketch style');
    add('label', { for: 'sample-input' }, 'Equation');
    add('input', { id: 'sample-input', type: 'text' }, '');
    const tabs = add('div', { role: 'tablist', 'aria-label': 'Tools' }, '');
    add('button', { type: 'button', role: 'tab', 'aria-selected': 'true' }, 'Explore', tabs);
    add('button', { type: 'button', role: 'tab', 'aria-selected': 'false' }, 'Area', tabs);
    add('div', { class: 'card' }, 'A card');
    add('p', { class: 'note' }, 'A note');
    document.querySelector('.panel')?.append(samples);
  });
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  // Only what is on screen can be touched: the app keeps some of its controls hidden until they are wanted.
  const controls = await page.locator('.panel button:visible, .panel input:visible').all();
  expect(controls.length).toBeGreaterThan(5);
  for (const control of controls) {
    expect((await control.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  }
});

test('the five tool tabs fit on one row in the wide panel, whichever is chosen', async ({ page, baseURL }) => {
  await openApp(page, baseURL ?? '');
  await page.setViewportSize({ width: 1280, height: 760 });
  const rowsPerChoice = await page.evaluate(async () => {
    const tabs = document.createElement('div');
    tabs.setAttribute('role', 'tablist');
    for (const name of ['Explore', 'Transform', 'Inverse', 'Gradient', 'Area']) {
      const tab = document.createElement('button');
      tab.setAttribute('role', 'tab');
      tab.textContent = name;
      tabs.append(tab);
    }
    document.querySelector('.panel')?.append(tabs);
    const buttons = [...tabs.children];
    const rows: number[] = [];
    for (const chosen of buttons) {
      for (const tab of buttons) tab.setAttribute('aria-selected', String(tab === chosen));
      // Lay out once so that the weights in use start loading, then measure with them.
      tabs.getBoundingClientRect();
      await document.fonts.ready;
      rows.push(new Set(buttons.map((tab) => tab.getBoundingClientRect().top)).size);
    }
    return rows;
  });
  expect(rowsPerChoice).toEqual([1, 1, 1, 1, 1]);
});

/** Adds a control of each kind to the panel, for the looks that no page uses yet. */
async function addSampleControls(page: Page): Promise<void> {
  await page.evaluate(() => {
    const panel = document.querySelector('.panel');
    const make = (tag: string, attributes: Record<string, string>, text: string, parent: Element | null = panel): Element => {
      const made = document.createElement(tag);
      for (const [name, value] of Object.entries(attributes)) made.setAttribute(name, value);
      made.textContent = text;
      parent?.append(made);
      return made;
    };
    make('button', { id: 'narrow' }, '1');
    make('button', { id: 'off', disabled: '' }, 'Redo');
    make('input', { type: 'text', 'aria-label': 'Equation' }, '');
    const tabs = make('div', { role: 'tablist', 'aria-label': 'Tools' }, '');
    for (const name of ['Explore', 'Transform', 'Inverse', 'Gradient', 'Area']) make('button', { role: 'tab', 'aria-selected': String(name === 'Explore') }, name, tabs);
    const label = make('label', {}, '');
    make('input', { type: 'checkbox' }, '', label);
    label.append('x');
  });
}

test('the focus ring of the graph is inside the window', async ({ page, baseURL }) => {
  await openApp(page, baseURL ?? '');
  const graph = page.getByRole('group', { name: 'Graph' });
  await graph.evaluate((area) => area.setAttribute('tabindex', '0'));
  for (const width of [1000, 390]) {
    await page.setViewportSize({ width, height: 700 });
    await page.evaluate(() => (document.activeElement instanceof HTMLElement ? document.activeElement.blur() : undefined));
    // A key press first, so that the focus counts as the keyboard's.
    await page.keyboard.press('Shift');
    await graph.focus();
    const ring = await graph.evaluate((area) => {
      const style = getComputedStyle(area);
      const box = area.getBoundingClientRect();
      const reachPx = parseFloat(style.outlineOffset) + parseFloat(style.outlineWidth);
      return { style: style.outlineStyle, left: box.left - reachPx, top: box.top - reachPx, right: box.right + reachPx, bottom: box.bottom + reachPx, windowWidth: innerWidth, windowHeight: innerHeight };
    });
    expect(ring.style).toBe('solid');
    expect(ring.left).toBeGreaterThanOrEqual(0);
    expect(ring.top).toBeGreaterThanOrEqual(0);
    expect(ring.right).toBeLessThanOrEqual(ring.windowWidth);
    expect(ring.bottom).toBeLessThanOrEqual(ring.windowHeight);
  }
});

test('every kind of control has a focus ring that can be seen', async ({ page, baseURL }) => {
  await openApp(page, baseURL ?? '');
  await addSampleControls(page);
  const blue = 'rgb(26, 91, 176)';
  const white = 'rgb(255, 255, 255)';
  const expected = [
    [page.locator('#narrow'), blue],
    // The app's own box, which comes before the sample one.
    [page.getByRole('textbox', { name: 'Equation' }).first(), blue],
    [page.getByRole('tab', { name: 'Explore' }), blue],
    [page.getByRole('tab', { name: 'Area' }), white],
    [page.getByRole('checkbox'), blue],
  ] as const;
  await page.keyboard.press('Shift');
  for (const [control, colour] of expected) {
    await control.focus();
    const ring = await control.evaluate((focused) => {
      const style = getComputedStyle(focused);
      return [style.outlineStyle, style.outlineWidth, style.outlineColor];
    });
    expect(ring).toEqual(['solid', '3px', colour]);
  }
});

test('the words on a disabled button can still be read', async ({ page, baseURL }) => {
  await openApp(page, baseURL ?? '');
  await addSampleControls(page);
  // axe leaves disabled controls out, so the contrast is worked out here.
  const ratio = await page.locator('#off').evaluate((button) => {
    const luminance = (colour: string): number => {
      const [red = 0, green = 0, blue = 0] = (colour.match(/[\d.]+/g) ?? []).map((part) => {
        const channel = Number(part) / 255;
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
    };
    const style = getComputedStyle(button);
    const [light = 0, dark = 0] = [luminance(style.color), luminance(style.backgroundColor)].sort((a, b) => b - a);
    return Number(style.opacity) === 1 ? (light + 0.05) / (dark + 0.05) : 0;
  });
  expect(ratio).toBeGreaterThanOrEqual(4.5);
});

test('a button with one narrow character is still wide enough to touch', async ({ page, baseURL }) => {
  await openApp(page, baseURL ?? '');
  await addSampleControls(page);
  // Outside the panel's column, which would stretch the button whatever its style said.
  const box = await page.locator('#narrow').evaluate((button) => {
    document.body.append(button);
    const { width, height } = button.getBoundingClientRect();
    return { width, height };
  });
  expect(box.width).toBeGreaterThanOrEqual(44);
  expect(box.height).toBeGreaterThanOrEqual(44);
});

test('at 320 pixels with text twice the size, the tabs wrap and nothing scrolls sideways', async ({ page, baseURL }) => {
  await openApp(page, baseURL ?? '');
  await addSampleControls(page);
  await page.setViewportSize({ width: 320, height: 640 });
  await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  const rows = await page.getByRole('tab').evaluateAll((tabs) => new Set(tabs.map((tab) => tab.getBoundingClientRect().top)).size);
  expect(rows).toBeGreaterThan(1);
});

test('a checkbox is ticked by touching anywhere on its label, at least 44 pixels each way', async ({ page, baseURL }) => {
  await openApp(page, baseURL ?? '');
  await addSampleControls(page);
  const label = page.locator('label', { has: page.getByRole('checkbox') });
  const box = await label.evaluate((found) => {
    document.body.append(found);
    const { width, height } = found.getBoundingClientRect();
    return { width, height };
  });
  expect(box.width).toBeGreaterThanOrEqual(44);
  expect(box.height).toBeGreaterThanOrEqual(44);
  await label.click({ position: { x: box.width - 2, y: box.height - 2 } });
  await expect(page.getByRole('checkbox')).toBeChecked();
});
