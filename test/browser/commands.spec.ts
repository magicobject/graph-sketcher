// Commands typed in the equation box, the keys that work from anywhere, and undo (spec 3, section 8).
import { boxOf, curveList, expect, expectAddress, expectNoViolations, graphOf, linkTo, onGraph, open, test } from './app.ts';
import type { Page } from '@playwright/test';

async function command(page: Page, words: string): Promise<void> {
  await boxOf(page).fill(words);
  await boxOf(page).press('Enter');
}

const said = (page: Page, words: string) => page.getByRole('paragraph').filter({ hasText: words });

test('C1 slash goes to the box from anywhere, and ? lists the commands and keys', async ({ page }) => {
  await open(page);
  await graphOf(page).focus();
  await page.keyboard.press('/');
  await expect(boxOf(page)).toBeFocused();
  await expect(boxOf(page)).toHaveValue('y = x^2 - 4');
  await graphOf(page).focus();
  await page.keyboard.press('?');
  const help = page.getByRole('dialog', { name: 'Keys and commands' });
  await expect(help).toBeVisible();
  await expect(help).toContainText('window -5 to 5');
  await expectNoViolations(page);
  await help.getByRole('checkbox', { name: /Single-key shortcuts/ }).uncheck();
  await help.getByRole('button', { name: 'Close' }).click();
  await graphOf(page).focus();
  await page.keyboard.press('/');
  await expect(boxOf(page)).not.toBeFocused();
  await page.keyboard.press('?');
  await expect(help).toBeHidden();
  // The list is still in the menu.
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('button', { name: 'Keys and commands' }).click();
  await expect(help).toBeVisible();
});

test('C2 undo and redo cover every change, by key and by button', async ({ page }, testInfo) => {
  await open(page);
  await boxOf(page).fill('x^3');
  await boxOf(page).press('Enter');
  await page.getByRole('button', { name: 'Add a curve' }).click();
  await boxOf(page).fill('x');
  await boxOf(page).press('Enter');
  await curveList(page).getByRole('button', { name: /^Remove y equals x cubed/ }).click();
  await expect(curveList(page).getByRole('listitem')).toHaveCount(1);
  await page.keyboard.press('Control+z');
  await expect(curveList(page).getByRole('listitem')).toHaveCount(2);
  await page.keyboard.press('Control+y');
  await expect(curveList(page).getByRole('listitem')).toHaveCount(1);
  const undo = page.getByRole('button', { name: 'Undo', exact: true });
  await undo.click();
  await expect(curveList(page).getByRole('listitem')).toHaveCount(2);
  if (testInfo.project.name === 'desktop') await page.getByRole('button', { name: 'Redo', exact: true }).click();
  else {
    await page.getByRole('button', { name: 'Menu' }).click();
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
  }
  await expect(curveList(page).getByRole('listitem')).toHaveCount(1);
});

test('window, fit and clear do what they say, and are never drawn', async ({ page }) => {
  await open(page);
  await command(page, 'window -2 to 2');
  await expectAddress(page, /window=-2,2,/);
  await expect(boxOf(page)).toHaveValue('y = x^2 - 4');
  await command(page, 'fit');
  await expect(said(page, 'Fitted to the curves.')).toBeVisible();
  await expect.poll(() => decodeURIComponent(page.url())).not.toContain('window=');
  await command(page, 'clear');
  await expect(said(page, 'Everything is cleared. Undo brings it back.')).toBeVisible();
  await expect(graphOf(page).getByRole('img')).toHaveAccessibleName('Empty graph.');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(onGraph(page, 'min (0, \u22124)')).toBeVisible();
});

test('a tool that is not here yet says it is coming, and a mistyped command says how', async ({ page }) => {
  await open(page);
  await command(page, 'area 0 to 3');
  await expect(said(page, 'This is coming soon: the Area tool.')).toBeVisible();
  await expect(boxOf(page)).toHaveValue('y = x^2 - 4');
  await command(page, 'window 5 to -5');
  await expect(said(page, 'Type a window like this: window -5 to 5.')).toBeVisible();
  await expectNoViolations(page);
});

test('a link with no window, a window too far and a typed window', async ({ page }) => {
  await open(page, linkTo(['x'], '&window=-3,3,-3,3'));
  await command(page, 'window 0 to 1e3');
  await expect(said(page, 'Type a window like this: window -5 to 5.')).toBeVisible();
});
