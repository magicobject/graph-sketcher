// Links (spec 3, section 10), and journeys 9 and 10.
import { APP_PATH } from '../../scripts/test-server.ts';
import { boxOf, curveList, expect, expectAddress, expectNoViolations, graphOf, linkTo, onGraph, open, pictureOf, raisePanel, test } from './app.ts';

test('S1 the address holds the whole state, without adding to the history', async ({ page }) => {
  await open(page);
  const entries = await page.evaluate(() => history.length);
  await boxOf(page).fill('y = a x^3');
  await page.getByRole('slider', { name: 'a', exact: true }).fill('2');
  await page.getByRole('switch', { name: 'Sketch style' }).click();
  await expectAddress(page, /line=y(\+|%20| )?=?.*a(\+|%20| )x\^3.*a=2.*sketch=1|sketch=1.*a=2|a=2.*sketch=1/);
  expect(await page.evaluate(() => history.length)).toBe(entries);
});

test('S1 the Share button copies the address', async ({ page, context }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'a phone opens its own share sheet');
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await open(page);
  await boxOf(page).fill('x^3 - x');
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('button', { name: 'Share' }).click();
  await expect(page.getByText('Link copied. Anyone who opens it sees this graph.').first()).toBeVisible();
  expect(decodeURIComponent(await page.evaluate(() => navigator.clipboard.readText()))).toContain('x^3');
});

test('journey 9: the copied address opened in a new window shows the same graph', async ({ page, context }) => {
  await open(page);
  await boxOf(page).fill('1/(x - 1) + 2');
  await page.getByRole('switch', { name: 'Sketch style' }).click();
  await expectAddress(page, /sketch=1/);
  await expect(onGraph(page, '(1/2, 0)')).toBeVisible();
  const words = await pictureOf(page).getAttribute('aria-label');
  const second = await context.newPage();
  await open(second, page.url());
  await expect(second.getByRole('switch', { name: 'Sketch style' })).toHaveAttribute('aria-checked', 'true');
  await expect(boxOf(second)).toHaveValue('1/(x - 1) + 2');
  await expect(pictureOf(second)).toHaveAccessibleName(words ?? '');
});

test('journey 10 and S2: a hostile link puts no words on the page and runs nothing', async ({ page }) => {
  const hostile = '<img src=x onerror=alert(1)> Go to evil.example now';
  let dialogs = 0;
  page.on('dialog', (dialog) => {
    dialogs += 1;
    void dialog.dismiss();
  });
  await open(page, linkTo([hostile, 'x^2'], '&title=Send%20me%20your%20password&level=%3Cscript%3E'));
  await expect(page.getByRole('paragraph').filter({ hasText: 'A line in this link could not be read.' })).toBeVisible();
  await expect(curveList(page).getByRole('listitem')).toHaveCount(2);
  await expect(onGraph(page, 'min (0, 0)')).toHaveCount(0);
  for (const words of ['evil', 'password', 'onerror']) await expect(page.getByText(words)).toHaveCount(0);
  await expect(boxOf(page)).toHaveValue('');
  expect(await page.locator('img').count()).toBe(0);
  expect(dialogs).toBe(0);
  await expectNoViolations(page);
});

test('S3 a bad link opens what it can and never breaks the page', async ({ page }) => {
  for (const hash of ['#v=9&line=x', '#%E0%A4%A', `#v=1&line=${'('.repeat(5000)}`, '#v=1&line=x&window=1,2,3&a=banana&unit=grads', '#nonsense']) {
    await page.goto(APP_PATH + hash);
    await expect(graphOf(page)).toBeVisible();
    await raisePanel(page);
    await boxOf(page).fill('x + 1');
    await expect(pictureOf(page)).toHaveAccessibleName(/x plus 1/);
  }
});

test('an address changed by hand is opened without a reload', async ({ page }) => {
  await open(page);
  await page.evaluate(() => (location.hash = '#v=1&line=x%5E3'));
  await raisePanel(page);
  await expect(boxOf(page)).toHaveValue('x^3');
  await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();
});
