// The journeys of the test plan that release 1 needs, on a desktop and on phones. 9 and 10 are in links.spec.ts and
// the first half of 6 in polar.spec.ts.
import { boxOf, expect, expectNoViolations, graphOf, onGraph, open, test } from './app.ts';

test('journey 1: type x^2 - 4, read off the roots and the minimum, turn on sketch style', async ({ page }) => {
  await open(page);
  await boxOf(page).fill('');
  await boxOf(page).pressSequentially('x^2 - 4');
  await expect(boxOf(page)).toHaveValue('x^2 - 4');
  for (const words of ['(\u22122, 0)', '(2, 0)', 'min (0, \u22124)']) await expect(onGraph(page, words)).toBeVisible();
  await page.getByRole('switch', { name: 'Sketch style' }).click();
  for (const words of ['(\u22122, 0)', '(2, 0)', '(0, \u22124)']) await expect(onGraph(page, words)).toBeVisible();
  await expect(graphOf(page).getByRole('img')).toHaveAccessibleName(/Minimum point/);
  await expectNoViolations(page);
});
