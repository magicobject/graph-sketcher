// The element helper (spec 5.1 and 5.3): text is only ever text. Run in a real page, on the real DOM.
import { expect, test, type Page } from '@playwright/test';
import { build } from 'esbuild';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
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

async function openWithHelper(page: Page, address: string): Promise<void> {
  await page.goto(address);
  // evaluate() is not held back by the page's security header, as an inline <script> would be.
  await page.evaluate(`${helperScript}; globalThis.elementModule = elementModule;`);
}

test.beforeEach(async ({ page }) => openWithHelper(page, APP_PATH));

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

// Served, the security header stops a javascript: address. Opened from the disk there is no header, so the helper must.
const PLACES = [
  ['the server', APP_PATH],
  ['a file: address', pathToFileURL(join(import.meta.dirname, '..', '..', 'dist', 'index.html')).href],
] as const;

const ATTACKS = ['HTML link', 'SVG link', 'form action', 'button formaction', 'SVG set'] as const;

for (const [place, address] of PLACES) {
  for (const attack of ATTACKS) {
    test('from ' + place + ', a javascript: address does not run: ' + attack, async ({ page }) => {
      await openWithHelper(page, address);
      const outcome = await page.evaluate(async (chosen) => {
        const { element, svgElement } = globalThis.elementModule;
        const code = 'javascript:void(document.body.dataset.ran = "yes")';
        const linkText = (): SVGTextElement => svgElement('text', { x: 0, y: 15 }, ['go']);
        // Reached only if the helper let the address through. Waits for the code to run, not for a fixed time, so that a
        // slow machine cannot make it look as though nothing happened.
        const nextFrame = (): Promise<unknown> => new Promise((done) => requestAnimationFrame(done));
        const press = async (made: Element, target: Element): Promise<void> => {
          document.body.append(made);
          // Two frames, so that an animation such as <set> has taken effect before the click.
          await nextFrame();
          await nextFrame();
          target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
          const giveUpAtMs = performance.now() + 5000;
          while (document.body.dataset['ran'] === undefined && performance.now() < giveUpAtMs) await nextFrame();
        };
        let refused = false;
        try {
          switch (chosen) {
            case 'HTML link': {
              const link = element('a', { href: code }, ['go']);
              await press(link, link);
              break;
            }
            case 'SVG link': {
              const link = svgElement('a', { href: code }, [linkText()]);
              await press(svgElement('svg', {}, [link]), link);
              break;
            }
            case 'form action': {
              const button = element('button', {}, ['go']);
              await press(element('form', { action: code }, [button]), button);
              break;
            }
            case 'button formaction': {
              const button = element('button', { formaction: code }, ['go']);
              await press(element('form', {}, [button]), button);
              break;
            }
            case 'SVG set': {
              // @ts-expect-error 'set' can rewrite another element's address, so the types refuse it too.
              const rewrite: SVGElement = svgElement('set', { attributeName: 'href', to: code });
              const link = svgElement('a', { href: '#here' }, [rewrite, linkText()]);
              await press(svgElement('svg', {}, [link]), link);
              break;
            }
            default: {
              const unknown: never = chosen;
              throw new Error(unknown);
            }
          }
        } catch {
          refused = true;
        }
        return { refused, ran: document.body.dataset['ran'] ?? 'no' };
      }, attack);
      expect(outcome).toEqual({ refused: true, ran: 'no' });
    });
  }
}

/** Whether the helper refuses to make this when asked by name at run time, as code that got past the types would. */
async function isRefused(page: Page, maker: 'element' | 'svgElement' | 'mathElement', tag: string, attributes: Record<string, string>): Promise<boolean> {
  return page.evaluate(([chosenMaker, chosenTag, chosenAttributes]) => {
    const make: unknown = globalThis.elementModule[chosenMaker];
    if (typeof make !== 'function') throw new Error(chosenMaker);
    try {
      make(chosenTag, chosenAttributes);
      return false;
    } catch {
      return true;
    }
  }, [maker, tag, attributes] as const);
}

test('refuses an address that is not #..., relative or https:, however it is written', async ({ page }) => {
  const bad = [
    'javascript:alert(1)', 'JavaScript:alert(1)', '  javascript:alert(1)', '\u0001javascript:alert(1)', 'java\tscript:alert(1)',
    'java\nscript:alert(1)', 'data:text/html,x', 'vbscript:x', 'http://example.org/', 'file:///C:/x', 'C:\\x',
    '//192.0.2.1/x', '\\\\192.0.2.1\\x', '/\t/192.0.2.1/x',
    // The names the helper itself stands relative addresses on, now (one and two) and before.
    '//one.invalid/', '//two.invalid/', '//relative.invalid/', '/\\relative.invalid',
  ];
  for (const address of bad) expect(await isRefused(page, 'element', 'a', { href: address }), JSON.stringify(address)).toBe(true);
  for (const name of ['HREF', 'xlink:href', 'Xlink:Href', 'action', 'FormAction', 'src']) {
    expect(await isRefused(page, 'svgElement', 'a', { [name]: 'javascript:alert(1)' }), name).toBe(true);
  }
});

test('allows #..., relative and https: addresses', async ({ page }) => {
  for (const address of ['#line=x^2', '', './fonts/LICENSE.txt', 'help.html?page=2', '/graph-sketcher/', 'https://example.org/a']) {
    expect(await isRefused(page, 'element', 'a', { href: address }), JSON.stringify(address)).toBe(false);
  }
});

test('refuses the tags that run or fetch things, or rewrite attributes, at run time too', async ({ page }) => {
  for (const tag of ['script', 'SCRIPT', 'style', 'iframe', 'object', 'embed']) expect(await isRefused(page, 'element', tag, {}), tag).toBe(true);
  for (const tag of ['script', 'style', 'set', 'animate', 'animateMotion', 'animateTransform']) expect(await isRefused(page, 'svgElement', tag, {}), tag).toBe(true);
  expect(await isRefused(page, 'mathElement', 'script', {})).toBe(true);
  // A prefix hides the name from the list, but "x:script" in the SVG namespace is still a script.
  for (const tag of ['x:script', 'x:set']) expect(await isRefused(page, 'svgElement', tag, {}), tag).toBe(true);
  expect(await isRefused(page, 'element', 'x:script', {})).toBe(true);
  expect(await isRefused(page, 'mathElement', 'x:script', {})).toBe(true);
});
