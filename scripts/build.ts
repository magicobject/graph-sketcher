// `npm run build`: the app into dist/ (spec 5.1), and the terminal command into dist-cli/ once it exists.
import { build } from 'esbuild';
import { copyFileSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { COURSES_ATTRIBUTES, COURSES_WORDS } from '../src/ui/courses.ts';

const ROOT = join(import.meta.dirname, '..');
const DIST = join(ROOT, 'dist');
const DIST_CLI = join(ROOT, 'dist-cli');
const STYLES = join(ROOT, 'src', 'styles');
const FONT_PACKAGE = join(ROOT, 'node_modules', '@fontsource', 'source-sans-3');
const BROWSERS = ['es2022', 'chrome120', 'edge120', 'firefox120', 'safari17'];

/** base.css first and phone.css last, so that each can override what came before; the rest by name. */
function stylesheetsInOrder(): readonly string[] {
  const rank = (name: string): number => (name === 'base.css' ? 0 : name === 'phone.css' ? 2 : 1);
  return readdirSync(STYLES).filter((name) => name.endsWith('.css')).sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}

/** The name of the one file in the build result that ends like this. */
function outputName(outputs: Readonly<Record<string, unknown>>, ending: string): string {
  const [found, ...others] = Object.keys(outputs).filter((path) => path.endsWith(ending));
  if (found === undefined || others.length > 0) throw new Error(`Expected exactly one ${ending} file from the build.`);
  return basename(found);
}

rmSync(DIST, { recursive: true, force: true });
rmSync(DIST_CLI, { recursive: true, force: true });

const shared = { bundle: true, minify: true, target: BROWSERS, outdir: DIST, metafile: true, absWorkingDir: ROOT, legalComments: 'none' } as const;

// A classic script (iife), because Chromium will not load a module script from a file: address.
const script = await build({ ...shared, entryPoints: ['src/main.ts'], format: 'iife', entryNames: 'app-[hash]' });

const stylesheet = await build({
  ...shared,
  stdin: { contents: stylesheetsInOrder().map((name) => `@import "./${name}";`).join('\n'), resolveDir: STYLES, loader: 'css' },
  entryNames: 'app-[hash]',
  assetNames: 'fonts/[name]-[hash]',
  loader: { '.woff2': 'file' },
});

copyFileSync(join(FONT_PACKAGE, 'LICENSE'), join(DIST, 'fonts', 'LICENSE.txt'));

// The page shown without JavaScript gets the same link as the app. Both parts are fixed words of the app's own.
const coursesAttributes = Object.entries(COURSES_ATTRIBUTES).map(([name, value]) => `${name}="${value}"`).join(' ');

const page = readFileSync(join(ROOT, 'src', 'index.html'), 'utf8')
  .replace('{{stylesheet}}', outputName(stylesheet.metafile.outputs, '.css'))
  .replace('{{script}}', outputName(script.metafile.outputs, '.js'))
  .replace('{{coursesLink}}', `<a ${coursesAttributes}>${COURSES_WORDS}</a>`);
writeFileSync(join(DIST, 'index.html'), page);

const commandSource = join(ROOT, 'cli', 'sketch.ts');
if (existsSync(commandSource)) {
  const hasHashbang = readFileSync(commandSource, 'utf8').startsWith('#!');
  await build({
    entryPoints: [commandSource],
    outfile: join(DIST_CLI, 'sketch.js'),
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node24',
    banner: hasHashbang ? {} : { js: '#!/usr/bin/env node' },
  });
}
