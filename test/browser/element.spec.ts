// The element helper (spec 5.1 and 5.3): text is only ever text. Run in a real page, on the real DOM.
import { expect, test } from '@playwright/test';
import { build } from 'esbuild';
import { join } from 'node:path';
import { APP_PATH } from '../../scripts/test-server.ts';
import type * as ElementModule from '../../src/draw/element.ts';

declare global {
  // The bundle below puts the helper here, for the test only.
  var elementModule: typeof ElementModule;
}

let helperScript = '';
test.beforeAll(async () => {
  const bundle = await build({ entryPoints: [join(import.meta.dirname, '..', '..', 'src', 'draw', 'element.ts')], bundle: true, format: 'iife', globalName: 'elementModule', write: false });
  helperScript = bundle.outputFiles[0]?.text ?? '';
});

test.beforeEach(async ({ page }) => {
  await page.goto(APP_PATH);
  // evaluate() is not held back by the page's security header, as an inline <script> would be.
  await page.evaluate(`${helperScript}; globalThis.elementModule = elementModule;`);
});

test('text that looks like HTML stays text, in children and in attributes', async ({ page }) => {
  const made = await page.evaluate(() => {
    const hostile = '<img src=x onerror=alert(1)>';
    const paragraph = globalThis.elementModule.element('p', { title: hostile, 'data-line': 2 }, [hostile, globalThis.elementModule.element('b', {}, [' then'])]);
    return { text: paragraph.textContent, images: paragraph.querySelectorAll('img').length, title: paragraph.getAttribute('title'), line: paragraph.getAttribute('data-line') };
  });
  expect(made).toEqual({ text: '<img src=x onerror=alert(1)> then', images: 0, title: '<img src=x onerror=alert(1)>', line: '2' });
});

test('makes SVG and MathML elements in their own namespaces', async ({ page }) => {
  const namespaces = await page.evaluate(() => {
    const picture = globalThis.elementModule.svgElement('svg', { viewBox: '0 0 10 10' }, [globalThis.elementModule.svgElement('text', {}, ['\u03c0'])]);
    const equation = globalThis.elementModule.mathElement('math', {}, [globalThis.elementModule.mathElement('mi', {}, ['x'])]);
    return [picture, picture.firstElementChild, equation, equation.firstElementChild].map((made) => `${made?.namespaceURI} ${made?.localName}`);
  });
  expect(namespaces).toEqual([
    'http://www.w3.org/2000/svg svg', 'http://www.w3.org/2000/svg text',
    'http://www.w3.org/1998/Math/MathML math', 'http://www.w3.org/1998/Math/MathML mi',
  ]);
});

test('refuses an attribute that would run text as code', async ({ page }) => {
  for (const name of ['onclick', 'ONLOAD', 'srcdoc']) {
    const refused = await page.evaluate((attribute) => {
      try {
        globalThis.elementModule.element('button', { [attribute]: 'alert(1)' });
        return false;
      } catch {
        return true;
      }
    }, name);
    expect(refused, name).toBe(true);
  }
});
