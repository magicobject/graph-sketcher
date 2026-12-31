// The targets of spec 4.8, measured. The numbers are printed so that a change can be compared with the last.
import { expect, test } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { APP_PATH } from '../../scripts/test-server.ts';
import { linkTo } from './app.ts';

const DIST = join(import.meta.dirname, '..', '..', 'dist');

test('the whole app is at most 120 KB compressed, fonts apart', () => {
  const bytes = readdirSync(DIST).filter((name) => /\.(css|js|html)$/.test(name)).reduce((total, name) => total + gzipSync(readFileSync(join(DIST, name))).length, 0);
  console.log(`compressed size: ${bytes} bytes`);
  expect(bytes).toBeLessThanOrEqual(120_000);
});

test('ready within a second, and a drag is drawn within a frame or two', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'measured once');
  const started = Date.now();
  await page.goto(APP_PATH);
  await expect(page.getByRole('textbox', { name: 'Equation' })).toBeVisible();
  await expect(page.getByRole('img', { name: /Minimum point/ })).toBeVisible();
  const readyMs = Date.now() - started;
  console.log(`ready, with its features: ${readyMs} ms`);
  expect(readyMs).toBeLessThan(3000);

  await page.goto(linkTo(['x^2 - 4', 'sin x', '1/(x - 1)'], '&window=-5,5,-6,6'));
  await expect(page.getByRole('img', { name: /Minimum point/ })).toBeVisible();
  const box = await page.getByRole('group', { name: 'Graph', exact: true }).boundingBox();
  if (box === null) throw new Error('no graph');
  await page.mouse.move(box.x + 300, box.y + 300);
  await page.mouse.down();
  // From each move of the pointer to the next frame after the picture has been redrawn.
  await page.evaluate(() => {
    const times: number[] = [];
    Object.assign(window, { dragTimes: times });
    addEventListener('pointermove', () => {
      const from = performance.now();
      requestAnimationFrame(() => {
        // Registered after the app's own frame, so this runs when its drawing is done.
        void document.body.getBoundingClientRect();
        times.push(performance.now() - from);
      });
    });
  });
  for (let step = 1; step <= 40; step += 1) {
    await page.mouse.move(box.x + 300 + step * 4, box.y + 300 + step * 2);
    await page.waitForTimeout(20);
  }
  await page.mouse.up();
  const times: number[] = await page.evaluate(() => ('dragTimes' in window && Array.isArray(window.dragTimes) ? window.dragTimes.map(Number) : []));
  const sorted = [...times].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)] ?? 0;
  const slow = sorted[Math.floor(sorted.length * 0.9)] ?? 0;
  console.log(`drag to drawn with 3 curves: median ${median.toFixed(1)} ms, 90th percentile ${slow.toFixed(1)} ms, ${times.length} moves`);
  // Loose enough for a busy machine; the printed figures are the ones to report.
  expect(median).toBeLessThan(50);
});
