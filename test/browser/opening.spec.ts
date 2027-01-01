// A page opened at an address with a slider shows the slider (spec 4.1, "Opening with a slider"): a lesson that says
// "change k" must show k.
import type { Locator, Page } from '@playwright/test';
import { APP_PATH } from '../../scripts/test-server.ts';
import { boxAround, boxOf, curveList, expect, graphOf, test } from './app.ts';

const SIZES = [
  { width: 320, height: 568, layout: 'sheet' },
  { width: 390, height: 700, layout: 'sheet' },
  { width: 412, height: 839, layout: 'sheet' },
  { width: 768, height: 1024, layout: 'sheet' },
  { width: 844, height: 390, layout: 'side' },
  { width: 1280, height: 760, layout: 'wide' },
] as const;

const LINKS = [
  { name: 'one curve', hash: '#line=y=k^x&k=2&level=gcse', first: 'k', window: null },
  { name: 'f(x + a)', hash: '#line=f(x)=(x%2B1)(x-1)(x-3)&line=y=f(x%2Ba)&selected=1&a=1&window=-7,9,-10,10', first: 'a', window: { left: -7, right: 9, bottom: -10, top: 10 } },
  { name: 'three sliders', hash: '#line=y=x^2&line=y=a(x-b)^2%2Bc&selected=1&a=2&b=1&c=3', first: 'a', window: null },
  { name: 'polar', hash: '#level=further&line=r=a%2B2cos(theta)&a=1&window=-4,8,-6,6', first: 'a', window: { left: -4, right: 8, bottom: -6, top: 6 } },
] as const;

const NO_SLIDER = '#line=y=x^2-4';

const app = (page: Page): Locator => page.locator('.app');
const panel = (page: Page): Locator => page.locator('.panel');
const grab = (page: Page): Locator => page.getByRole('button', { name: 'Panel size' });
const sliderOf = (page: Page, name: string): Locator => page.locator('.slider').filter({ has: page.getByRole('slider', { name, exact: true }) });
const panelScroll = (page: Page): Promise<number> => panel(page).evaluate((found) => found.scrollTop);

/** Opens the address afresh, and waits until the key features have been found, which draws the page again. */
async function visit(page: Page, hash: string): Promise<void> {
  await page.goto('about:blank');
  await page.goto(`${APP_PATH}${hash}`);
  await expect(graphOf(page)).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(700);
}

/** The whole of the slider can be seen and touched: inside the panel, below the grab bar and on the screen. */
async function expectWhollyInView(page: Page, name: string): Promise<void> {
  await expect(sliderOf(page, name)).toBeInViewport({ ratio: 1 });
  const slider = await boxAround(sliderOf(page, name));
  const around = await boxAround(panel(page));
  const header = await grab(page).isVisible() ? (await boxAround(grab(page))).height : 0;
  expect(slider.y).toBeGreaterThanOrEqual(around.y + header - 0.5);
  expect(slider.y + slider.height).toBeLessThanOrEqual(around.y + around.height + 0.5);
  for (const part of [page.getByRole('textbox', { name: `${name} value` }), page.getByRole('slider', { name, exact: true })]) {
    await expect(part).toBeInViewport({ ratio: 1 });
  }
}

/** The size of the graph on the screen. */
const graphSize = (page: Page) => graphOf(page).evaluate((graph) => {
  const height = graph.getBoundingClientRect().height;
  const width = graph.getBoundingClientRect().width;
  return { width, height };
});

for (const size of SIZES) {
  test.describe(`opened at ${size.width} by ${size.height}`, () => {
    test.use({ viewport: { width: size.width, height: size.height }, hasTouch: size.layout !== 'wide', isMobile: size.layout !== 'wide' });
    test.beforeEach(({}, testInfo) => test.skip(testInfo.project.name !== 'desktop', 'the size is set here, so once is enough'));

    for (const link of LINKS) {
      test(`${link.name}: the first slider is whole and in view`, async ({ page }, testInfo) => {
        await visit(page, link.hash);
        await expect(app(page)).toHaveAttribute('data-layout', size.layout);
        if (size.layout === 'sheet') await expect(app(page)).toHaveAttribute('data-sheet', 'half');
        await expectWhollyInView(page, link.first);
        await testInfo.attach(`${size.width}x${size.height} ${link.name}`, { body: await page.screenshot(), contentType: 'image/png' });
        // The panel goes no further than the slider needs, so that what is above it can still be read.
        const slider = await boxAround(sliderOf(page, link.first));
        const around = await boxAround(panel(page));
        if (await panelScroll(page) > 0) expect(around.y + around.height - (slider.y + slider.height)).toBeLessThan(24);
        expect(await page.evaluate(() => [scrollX, scrollY])).toEqual([0, 0]);
      });
    }

    test('with no slider the panel starts as it did', async ({ page }) => {
      await visit(page, NO_SLIDER);
      if (size.layout === 'sheet') await expect(app(page)).toHaveAttribute('data-sheet', 'peek');
      expect(await panelScroll(page)).toBe(0);
    });
  });
}

test.describe('once, when the page opens', () => {
  test.use({ viewport: { width: 390, height: 700 }, hasTouch: true, isMobile: true });
  test.beforeEach(({}, testInfo) => test.skip(testInfo.project.name !== 'desktop', 'the size is set here, so once is enough'));
  const [, , three] = LINKS;

  test('the window in the address is shown whole above the sheet at Half', async ({ page }) => {
    await visit(page, '#line=y=a x^2&a=1&window=-5,5,-5,5');
    const picture = await graphSize(page);
    // The same address once the student has put the panel down and up again says the same window.
    const address = page.url();
    for (const words of ['full', 'peek', 'half']) {
      await grab(page).tap();
      await expect(app(page)).toHaveAttribute('data-sheet', words);
    }
    expect(await graphSize(page)).toEqual(picture);
    expect(decodeURIComponent(page.url())).toBe(decodeURIComponent(address));
    expect(decodeURIComponent(page.url())).toContain('window=-5,5,-5,5');
  });

  test('a student who moves the sheet and the panel at once is left alone', async ({ page }) => {
    await page.goto(`${APP_PATH}${three.hash}`);
    await expect(app(page)).toHaveAttribute('data-sheet', 'half');
    await grab(page).tap();
    await panel(page).evaluate((found) => (found.scrollTop = 0));
    await page.waitForTimeout(900);
    await expect(app(page)).toHaveAttribute('data-sheet', 'full');
    expect(await panelScroll(page)).toBe(0);
  });

  test('not again after Undo, or after typing', async ({ page }) => {
    await visit(page, three.hash);
    await page.getByRole('slider', { name: 'a', exact: true }).fill('3');
    await panel(page).evaluate((found) => (found.scrollTop = 0));
    await page.getByRole('button', { name: 'Undo' }).tap();
    await page.waitForTimeout(300);
    expect(await panelScroll(page)).toBe(0);
    await boxOf(page).tap();
    await page.getByRole('group', { name: 'Maths keys' }).locator('[data-key="Done"]').tap();
    await expect(curveList(page)).toBeVisible();
    await page.waitForTimeout(300);
    expect(await panelScroll(page)).toBe(0);
  });

  test('not when the address is changed in the same page, or gone back to', async ({ page }) => {
    await visit(page, NO_SLIDER);
    await page.evaluate((hash) => (location.hash = hash), three.hash);
    await expect(page.getByRole('button', { name: /^Change y equals/ })).toBeVisible();
    await page.waitForTimeout(700);
    await expect(app(page)).toHaveAttribute('data-sheet', 'peek');
    await page.goBack();
    await page.waitForTimeout(700);
    await expect(app(page)).toHaveAttribute('data-sheet', 'peek');
  });

  test('nothing more is said than for a link with no slider', async ({ page }) => {
    const said = page.getByRole('status');
    await visit(page, NO_SLIDER);
    const withoutSlider = (await said.allTextContents()).join('');
    await visit(page, three.hash);
    const words = (await said.allTextContents()).join('');
    expect(words).not.toContain('Panel');
    expect(words === '').toBe(withoutSlider === '');
  });
});

test.describe('with a very long equation', () => {
  test.use({ viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true });
  test.beforeEach(({}, testInfo) => test.skip(testInfo.project.name !== 'desktop', 'the size is set here, so once is enough'));

  // The list of curves is taller once the maths that does not fit is written as words.
  test('the first slider is still whole and in view', async ({ page }) => {
    await visit(page, '#line=y = a sin(2x + 30) + 3cos(3x - 45) + 2sin(5x) + 4cos(7x + 10) - sin(9x) + cos(11x)');
    await expectWhollyInView(page, 'a');
  });
});

for (const size of [{ width: 320, height: 568 }, { width: 375, height: 667 }]) {
  test.describe(`a keyboard on a scrolled panel at ${size.width} by ${size.height}`, () => {
    test.use({ viewport: size, hasTouch: true, isMobile: true });
    test.beforeEach(({}, testInfo) => test.skip(testInfo.project.name !== 'desktop', 'the size is set here, so once is enough'));

    test('Tab to the equation box brings the whole of it out from under the grab bar', async ({ page }) => {
      await visit(page, '#line=y = a x^2 + b x + c');
      expect(await panelScroll(page)).toBeGreaterThan(0);
      await page.keyboard.press('Tab');
      await page.keyboard.press('Tab');
      await expect(boxOf(page)).toBeFocused();
      const bar = await boxAround(grab(page));
      expect((await boxAround(boxOf(page))).y).toBeGreaterThanOrEqual(bar.y + bar.height - 0.5);
    });
  });
}
