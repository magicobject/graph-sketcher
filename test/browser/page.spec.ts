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
  for (const control of await page.locator('.panel button, .panel input').all()) {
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
