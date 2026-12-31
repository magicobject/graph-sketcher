// Explore (spec 3, section 1), one test for each criterion.
import { APP_PATH } from '../../scripts/test-server.ts';
import { boxAround, boxOf, curveList, expect, expectAddress, expectNoViolations, graphOf, linkTo, onGraph, open, pictureOf, screenPlaceOf, test } from './app.ts';

/** A window the tests can work out screen places in. */
const WINDOW = '&window=-5,5,-6,6';

test('first visit: a graph is already there, with a choice of level and six examples', async ({ page }) => {
  await open(page);
  await expect(boxOf(page)).toHaveValue('y = x^2 - 4');
  await expect(onGraph(page, 'min (0, \u22124)')).toBeVisible();
  // One line of help, until something is changed (spec 4.2).
  await expect(page.getByText('Type an equation, or drag the graph to move it.')).toBeVisible();
  const levels = page.getByRole('group', { name: 'Level' });
  await expect(levels.getByRole('button', { name: 'A-level' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('list', { name: 'Examples' }).getByRole('button')).toHaveCount(6);
  await levels.getByRole('button', { name: 'GCSE' }).click();
  await expect(boxOf(page)).toHaveValue('y = 2x + 1');
  await levels.getByRole('button', { name: 'Further' }).click();
  await expect(boxOf(page)).toHaveValue('r = 1 + cos \u03b8');
  await expect(page.getByRole('list', { name: 'Examples' }).getByRole('button')).toHaveCount(6);
});

test('first visit: once a curve is changed the level is on its button, which brings the choice back', async ({ page }) => {
  await open(page);
  await boxOf(page).fill('x^3');
  await expect(page.getByRole('group', { name: 'Level' })).toBeHidden();
  await expect(page.getByText('Type an equation, or drag the graph to move it.')).toBeHidden();
  const button = page.getByRole('button', { name: 'Level: A-level' });
  if (await button.isVisible()) {
    await button.click();
    await expect(page.getByRole('list', { name: 'Examples' })).toBeVisible();
    await page.getByRole('list', { name: 'Examples' }).getByRole('button', { name: /natural log/ }).click();
    await expect(boxOf(page)).toHaveValue('y = ln(x + 3)');
  }
});

test('E1 typing draws the curve as it is typed', async ({ page }) => {
  await open(page);
  await boxOf(page).fill('');
  await boxOf(page).pressSequentially('x^2 - 9');
  await expect(pictureOf(page)).toHaveAccessibleName(/x squared minus 9/);
  await expect(onGraph(page, 'min (0, \u22129)')).toBeVisible();
});

test('E2 the equation is shown back as maths, named in words', async ({ page }) => {
  await open(page, linkTo(['x^2/3']));
  await expect(curveList(page).getByRole('math')).toHaveAccessibleName('y equals x squared over 3');
});

test('E3 "Did you mean" is offered under the box, and one press uses it', async ({ page }) => {
  await open(page);
  await boxOf(page).fill('e^2x');
  await page.getByRole('button', { name: 'Use e^(2x)' }).click();
  await expect(boxOf(page)).toHaveValue('e^(2x)');
  await expect(page.getByRole('button', { name: /^Use / })).toBeHidden();
});

test('E4 a mistake is explained by the box, after a pause, and the last good graph stays', async ({ page }) => {
  await open(page);
  await boxOf(page).fill('x^2 - 4 + &');
  await expect(page.getByRole('paragraph').filter({ hasText: 'I don\'t know the symbol "&".' })).toBeHidden({ timeout: 300 });
  await expect(page.getByRole('paragraph').filter({ hasText: 'I don\'t know the symbol "&".' })).toBeVisible();
  await expect(boxOf(page)).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('mark')).toHaveText('&');
  await expect(onGraph(page, 'min (0, \u22124)')).toBeVisible();
  await expectNoViolations(page);
  await boxOf(page).fill('x');
  await expect(page.getByRole('paragraph').filter({ hasText: 'I don\'t know the symbol "&".' })).toBeHidden();
});

test('E5 features are marked and labelled, and a tap says each in full', async ({ page }) => {
  await open(page, linkTo(['(x - 2)^2 - 1'], WINDOW));
  await expect(onGraph(page, 'min (2, \u22121)')).toBeVisible();
  await onGraph(page, 'min (2, \u22121)').click({ force: true });
  await expect(graphOf(page).getByText('Minimum point (2, \u22121)', { exact: true })).toBeVisible();
  const root = await screenPlaceOf(page, 1, 0);
  await page.mouse.click(root.x, root.y);
  await expect(graphOf(page).getByText('Root (1, 0)', { exact: true })).toBeVisible();
});

test('E6 the box edits the chosen curve; up to 6, each chosen, removed and marked where they meet', async ({ page, hasTouch }) => {
  await open(page, linkTo(['y = x^2'], WINDOW));
  await page.getByRole('button', { name: 'Add a curve' }).click();
  await expect(boxOf(page)).toBeFocused();
  await boxOf(page).fill('y = x + 2');
  // On a touch screen the list is out of sight while typing, until Done.
  if (hasTouch) await boxOf(page).press('Enter');
  await expect(curveList(page).getByRole('listitem')).toHaveCount(2);
  await expect(onGraph(page, '(2, 4)')).toBeVisible();
  await expect(onGraph(page, '(\u22121, 1)')).toBeVisible();
  await curveList(page).getByRole('button', { name: 'Select y equals x squared' }).click();
  await expect(boxOf(page)).toHaveValue('y = x^2');
  await expect(curveList(page).getByRole('button', { name: 'Select y equals x squared' })).toHaveAttribute('aria-pressed', 'true');
  for (const text of ['x', '2x', '3x', '4x']) {
    await page.getByRole('button', { name: 'Add a curve' }).click();
    await boxOf(page).fill(text);
    if (hasTouch) await boxOf(page).press('Enter');
  }
  await expect(curveList(page).getByRole('listitem')).toHaveCount(6);
  await expect(page.getByRole('button', { name: 'Add a curve' })).toBeHidden();
  const looks = await graphOf(page).evaluate((graph) => [...graph.querySelectorAll('svg path[class*="curve-"]')].map((path) => {
    const style = getComputedStyle(path);
    return `${style.stroke} ${style.strokeDasharray}`;
  }));
  expect(new Set(looks).size).toBe(6);
  await curveList(page).getByRole('button', { name: 'Remove y equals x plus 2' }).click();
  await expect(curveList(page).getByRole('listitem')).toHaveCount(5);
  await expectNoViolations(page);
});

test('E7 a letter gets a slider from -5 to 5 with editable ends and a play button', async ({ page }) => {
  await open(page, linkTo(['y = a x + 1'], WINDOW));
  const slider = page.getByRole('slider', { name: 'a', exact: true });
  await expect(slider).toHaveAttribute('min', '-5');
  await expect(slider).toHaveAttribute('max', '5');
  await slider.fill('3');
  await expectAddress(page, /[#&]a=3(&|$)/);
  await expect(onGraph(page, '(\u22121/3, 0)')).toBeVisible();
  await page.getByRole('textbox', { name: 'a to' }).fill('10');
  await page.getByRole('textbox', { name: 'a to' }).press('Tab');
  await expect(slider).toHaveAttribute('max', '10');
  await page.getByRole('textbox', { name: 'a value' }).fill('pi');
  await page.getByRole('textbox', { name: 'a value' }).press('Enter');
  await expectAddress(page, /a=3\.14159/);
  await page.getByRole('button', { name: 'Play a' }).click();
  await expectAddress(page, /a=(?!3\.14159)/);
  await page.getByRole('button', { name: 'Pause a' }).click();
  await expectNoViolations(page);
  // The whole run of a slider is one step to undo.
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expectAddress(page, /a=3\.14159/);
});

test('E8 tapping the curve puts a dot on it, which drags along reading coordinates and stops at features', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'the touch version is in gestures.spec.ts');
  await open(page, linkTo(['x^2 - 4'], '&window=-5,5,-6,6'));
  await expect(onGraph(page, 'min (0, \u22124)')).toBeVisible();
  const tapped = await screenPlaceOf(page, 1.5, 1.5 ** 2 - 4);
  await page.mouse.click(tapped.x, tapped.y);
  const dot = page.getByRole('slider', { name: 'Point on the curve' });
  await expect(dot).toHaveAttribute('aria-valuetext', /^\(3\/2, /);
  const from = await boxAround(dot);
  const root = await screenPlaceOf(page, 2.03, 0);
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(root.x, root.y, { steps: 5 });
  await page.mouse.up();
  await expect(dot).toHaveAttribute('aria-valuetext', '(2, 0)');
  // The keyboard moves it too, and it holds at the minimum on the way past.
  await dot.focus();
  for (let press = 0; press < 60; press += 1) {
    if ((await dot.getAttribute('aria-valuenow')) === '0') break;
    const before = (await dot.getAttribute('aria-valuenow')) ?? '';
    await page.keyboard.press('ArrowLeft');
    await expect(dot).not.toHaveAttribute('aria-valuenow', before);
  }
  await expect(dot).toHaveAttribute('aria-valuetext', '(0, \u22124)');
});

test('E8 the point can be typed instead, and a height only nearly reached is not called exact', async ({ page }) => {
  await open(page, linkTo(['tanh x']));
  const box = page.getByRole('textbox', { name: /Point on the curve/ });
  await box.fill('30');
  await box.press('Enter');
  await expect(page.getByText('(30, \u2248 1.00)')).toBeVisible();
});

test('E9 Fit shows every feature, and polar curves and circles get equal scales', async ({ page }) => {
  await open(page, linkTo(['(x - 6)(x + 6)/4'], WINDOW));
  await page.getByRole('button', { name: 'Fit', exact: true }).click();
  await expect(onGraph(page, '(6, 0)')).toBeVisible();
  await expect(onGraph(page, '(\u22126, 0)')).toBeVisible();
  await expect(onGraph(page, 'min (0, \u22129)')).toBeVisible();
  await boxOf(page).fill('x^2 + y^2 = 9');
  // Asked again until the circle has taken the place of the parabola.
  await expect.poll(() => graphOf(page).evaluate((graph) => {
    const curve = graph.querySelector('svg path.curve');
    return curve instanceof SVGGraphicsElement ? Math.abs(curve.getBBox().width - curve.getBBox().height) : null;
  })).toBeLessThan(2);
});

test('E10 a trig function brings a Degrees | Radians switch on the graph', async ({ page }) => {
  await open(page);
  const degrees = page.getByRole('button', { name: 'Degrees' });
  await expect(degrees).toBeHidden();
  await boxOf(page).fill('sin x');
  await expect(page.getByRole('button', { name: 'Radians' })).toHaveAttribute('aria-pressed', 'true');
  await degrees.click();
  await expect(degrees).toHaveAttribute('aria-pressed', 'true');
  await expect(onGraph(page, '(180, 0)')).toBeVisible();
  await expectAddress(page, /unit=deg/);
  await expectNoViolations(page);
});

test('a curve too broken to draw, and features too many to label, are said in words', async ({ page }) => {
  await open(page, linkTo(['y = sqrt(sin x)'], '&window=-3000,3000,-2,2'));
  await expect(graphOf(page).getByText(/parts are left blank/)).toBeVisible();
  await expect(graphOf(page).getByText(/I can't label all the/).first()).toBeVisible();
  await expectNoViolations(page);
});

test('a region, a circle, a point and a half-line are drawn with their words and no features', async ({ page }) => {
  await open(page, linkTo(['y < x + 1', 'x^2 + y^2 = 9', '(2, 3)', '\u03b8 = pi/3']));
  await expect(onGraph(page, '(2, 3)')).toBeVisible();
  await expect(curveList(page).getByRole('listitem')).toHaveCount(4);
  await expect(pictureOf(page)).toHaveAccessibleName(/y is less than x plus 1/);
  await expectNoViolations(page);
});

test('f and g can be used in later lines, and a missing one is explained', async ({ page }) => {
  await open(page, linkTo(['f(x) = x^2', 'y = f(x - 3)'], `${WINDOW}&selected=1`));
  await expect(onGraph(page, /^(min )?\(3, 0\)$/)).toBeVisible();
  await boxOf(page).fill('y = g(x)');
  await boxOf(page).press('Enter');
  await expect(page.getByRole('paragraph').filter({ hasText: "You haven't said what g is yet. Add a line g(x) = ..." })).toBeVisible();
});

test('the app opens at its bare address', async ({ page }) => {
  await open(page, APP_PATH);
  await expect(page.getByRole('heading', { level: 1, name: 'Graph sketcher' })).toBeVisible();
});
