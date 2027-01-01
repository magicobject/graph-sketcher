// A mended name stays open to being parted only for the very next keypad key (spec 4.3, "Mending a name").
import type { Page } from '@playwright/test';
import { boxOf, expect, graphOf, linkTo, lowerPanel, test } from './app.ts';

test.beforeEach(({}, testInfo) => test.skip(testInfo.project.name === 'desktop', 'a phone: the maths keys'));

const keys = (page: Page) => page.getByRole('group', { name: 'Maths keys' });

async function tapKeys(page: Page, ...names: readonly string[]): Promise<void> {
  for (const name of names) await keys(page).locator(`[data-key="${name}"]`).tap();
}

const frames = (page: Page): Promise<unknown> => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));

/** Moves the cursor as a tap or a dragged handle would: not with the keypad. */
async function placeCursor(page: Page, at: number): Promise<void> {
  await frames(page);
  await boxOf(page).evaluate((box: HTMLInputElement, place) => box.setSelectionRange(place, place), at);
  await frames(page);
}

/** Opens the curve and the keys, and walks the cursor back from the end with the arrow key. */
async function typeAt(page: Page, line: string, at: number): Promise<void> {
  await page.goto('about:blank');
  await page.goto(linkTo([line]));
  await expect(graphOf(page)).toBeVisible();
  await lowerPanel(page);
  await page.locator('.peek-box').tap();
  await expect(keys(page)).toBeVisible();
  await placeCursor(page, line.length);
  await tapKeys(page, ...Array.from({ length: line.length - at }, () => 'left'));
}

/** "y=ep(x)" with the x put in: the name is mended, with the cursor inside it. */
async function mend(page: Page): Promise<void> {
  await typeAt(page, 'y=ep(x)', 3);
  await tapKeys(page, 'letters', 'x', 'numbers');
  await expect(boxOf(page)).toHaveValue('y=exp(x)');
}

test('t a n ( typed in front of n(x+1) with the keys parts the letters again, however quickly', async ({ page }) => {
  for (let time = 0; time < 5; time += 1) {
    await typeAt(page, 'y=n(x+1)', 2);
    await tapKeys(page, 'letters', 't', 'a', 'n', 'numbers', 'open bracket');
    await expect(boxOf(page)).toHaveValue('y=tan( n(x+1)');
  }
});

test('the very next key still parts the letters after a pause, and after changes of page', async ({ page }) => {
  await mend(page);
  await page.waitForTimeout(300);
  await tapKeys(page, 'functions', 'letters', 'numbers', 'plus');
  await expect(boxOf(page)).toHaveValue('y=ex+ p(x)');
});

/** Done, taps and the like after a mend: each leaves the name like any other, which no key can break. */
const SINCE: readonly (readonly [string, (page: Page) => Promise<void>])[] = [
  ['Done and a tap back into the box', async (page) => {
    await tapKeys(page, 'Done');
    await expect(keys(page)).toBeHidden();
    await page.locator('.peek-box').or(boxOf(page)).first().tap();
    await expect(keys(page)).toBeVisible();
    await placeCursor(page, 4);
  }],
  ['the cursor moved away and back', async (page) => {
    await placeCursor(page, 0);
    await placeCursor(page, 4);
  }],
  ['a tap in the box', async (page) => {
    await boxOf(page).tap();
    await placeCursor(page, 4);
  }],
  ['the box left and come back to', async (page) => {
    await boxOf(page).evaluate((box: HTMLInputElement) => {
      box.blur();
      box.focus();
    });
    await placeCursor(page, 4);
  }],
  ['a link holding the same text', async (page) => {
    await page.goto(linkTo(['y=exp(x)'], '&window=-5,5,-6,6'));
    await expect(keys(page)).toBeHidden();
    await page.locator('.peek-box').tap();
    await placeCursor(page, 4);
  }],
  ['Undo and Redo', async (page) => {
    await page.getByRole('button', { name: 'Undo', exact: true }).tap();
    await expect(boxOf(page)).not.toHaveValue('y=exp(x)');
    // A phone keeps Redo in the menu, which ends typing, so the wide screen's button is clicked where it is.
    await page.locator('button.wide-only', { hasText: 'Redo' }).evaluate((button: HTMLButtonElement) => button.click());
    await expect(boxOf(page)).toHaveValue('y=exp(x)');
    await boxOf(page).focus();
    await placeCursor(page, 4);
  }],
  ['arrows on a real keyboard', async (page) => {
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowRight');
  }],
  ['typing on a real keyboard', async (page) => {
    await page.keyboard.type('q');
    await page.keyboard.press('Backspace');
  }],
  ['the app writing in the box', async (page) => {
    await boxOf(page).evaluate((box: HTMLInputElement) => {
      box.value = 'y=x';
      box.value = 'y=exp(x)';
    });
    await frames(page);
    await placeCursor(page, 4);
  }],
];
for (const [what, since] of SINCE) {
  test(`after ${what}, a mend is over`, async ({ page }) => {
    await mend(page);
    await since(page);
    await expect(boxOf(page)).toHaveValue('y=exp(x)');
    await expect(keys(page)).toBeVisible();
    await tapKeys(page, 'plus');
    await frames(page);
    await expect(boxOf(page)).toHaveValue('y=exp(x)');
  });
}

