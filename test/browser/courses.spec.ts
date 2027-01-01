// The way to the courses (spec 4.1): the only link out of the app.
import type { BrowserContext, Locator, Page } from '@playwright/test';
import { boxAround, expect, expectNoViolations, linkTo, open, test } from './app.ts';

const ADDRESS = 'https://mathscourses.uk/courses/';
const WORDS = 'Free maths courses (new tab)';

const link = (page: Page): Locator => page.getByRole('link', { name: WORDS, exact: true });
const menuButton = (page: Page): Locator => page.getByRole('button', { name: 'Menu' });
const openHelp = async (page: Page): Promise<void> => {
  await menuButton(page).click();
  await page.getByRole('button', { name: 'Help', exact: true }).click();
};

/** Answers for the courses, so that no test reaches the real site. */
async function standInForCourses(context: BrowserContext): Promise<void> {
  await context.route('https://mathscourses.uk/**', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Courses</title>' }));
}

/** Follows the link, and checks that the new tab is told nothing about the graph or the app. */
async function followInNewTab(page: Page, follow: () => Promise<void>): Promise<void> {
  const before = page.url();
  const [tab] = await Promise.all([page.waitForEvent('popup'), follow()]);
  await tab.waitForLoadState();
  expect(tab.url()).toBe(ADDRESS);
  expect(await tab.evaluate(() => [document.referrer, window.opener === null])).toEqual(['', true]);
  await tab.close();
  expect(page.url()).toBe(before);
}

async function expectSafeAndLargeEnough(found: Locator): Promise<void> {
  await expect(found).toHaveAttribute('href', ADDRESS);
  await expect(found).toHaveAttribute('target', '_blank');
  await expect(found).toHaveAttribute('rel', 'noopener noreferrer');
  expect((await boxAround(found)).height).toBeGreaterThanOrEqual(44);
}

test('the link is the last thing in the Menu, opens a new tab and closes the Menu', async ({ page, context }) => {
  await standInForCourses(context);
  await open(page, linkTo(['x^2 - 4']));
  await expect(link(page)).toBeHidden();
  await menuButton(page).click();
  await expect(page.locator('#menu-list li').last().getByRole('link')).toHaveText(WORDS);
  await expectSafeAndLargeEnough(link(page));
  // Its words start where the other items' do.
  const wordsStart = (item: Locator): Promise<number> => item.evaluate((found) => {
    const words = document.createRange();
    words.selectNodeContents(found);
    return Math.round(words.getBoundingClientRect().x);
  });
  expect(await wordsStart(link(page))).toBe(await wordsStart(page.getByRole('button', { name: 'Help', exact: true })));
  await expectNoViolations(page);
  await followInNewTab(page, () => link(page).click());
  await expect(link(page)).toBeHidden();
  await expect(menuButton(page)).toHaveAttribute('aria-expanded', 'false');
});

test('the link in the Menu works by keyboard as the other items do', async ({ page, context }) => {
  await standInForCourses(context);
  await open(page, linkTo(['x^2 - 4']));
  await menuButton(page).press('Enter');
  await page.getByRole('button', { name: 'Help', exact: true }).focus();
  await page.keyboard.press('Tab');
  await expect(link(page)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(link(page)).toBeHidden();
  await expect(menuButton(page)).toBeFocused();
  await menuButton(page).press('Enter');
  await link(page).focus();
  await followInNewTab(page, () => page.keyboard.press('Enter'));
  await expect(link(page)).toBeHidden();
  await expect(menuButton(page)).toBeFocused();
});

test('tabbing on from the link closes the Menu', async ({ page }) => {
  await open(page, linkTo(['x^2 - 4']));
  await menuButton(page).press('Enter');
  await link(page).focus();
  await page.keyboard.press('Tab');
  await expect(link(page)).toBeHidden();
});

test('the link is the last thing in Help, by finger or keyboard', async ({ page, context }) => {
  await standInForCourses(context);
  await open(page, linkTo(['x^2 - 4']));
  await openHelp(page);
  const help = page.getByRole('dialog', { name: 'Help' });
  expect(await help.locator('.help-text').evaluate((text) => text.lastElementChild?.textContent)).toBe(WORDS);
  await link(page).scrollIntoViewIfNeeded();
  await expectSafeAndLargeEnough(link(page));
  await expectNoViolations(page);
  await followInNewTab(page, () => link(page).click());
  await expect(help).toBeVisible();
  await link(page).focus();
  await page.keyboard.press('Escape');
  await expect(help).toBeHidden();
});

test('at 320 pixels the link fits, in the Menu and in Help', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await open(page, linkTo(['x^2 - 4']));
  await menuButton(page).click();
  await link(page).scrollIntoViewIfNeeded();
  await expect(link(page)).toBeInViewport({ ratio: 1 });
  await page.getByRole('button', { name: 'Help', exact: true }).click();
  await link(page).scrollIntoViewIfNeeded();
  await expect(link(page)).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

test.describe('with JavaScript off', () => {
  test.use({ javaScriptEnabled: false });

  test('the page has the same link', async ({ page, context, baseURL }) => {
    await standInForCourses(context);
    await page.goto(`${baseURL ?? ''}/graph-sketcher/`);
    await expect(page.getByRole('paragraph').first()).toHaveText('Graph sketcher needs JavaScript to draw graphs.');
    await expectSafeAndLargeEnough(link(page));
    await followInNewTab(page, () => link(page).click());
  });
});
