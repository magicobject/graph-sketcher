// One clean page to print (spec 3, K4): the sketch and its equations, or blank axes to sketch on.
import { element, svgElement } from '../draw/element.ts';
import { findAllFeatures, NO_FEATURES } from '../draw/features.ts';
import { viewOfWindow } from '../draw/fit.ts';
import { mathOfEquation } from '../draw/math.ts';
import { sceneElements } from '../draw/render.ts';
import { buildScene } from '../draw/scene.ts';
import { equationOf } from '../draw/words.ts';
import { swatch } from './curves.ts';
import { measurer } from './graph-view.ts';
import type { Snapshot } from './model.ts';

/** The shape of the printed picture: most of a page of A4 held upright. It is scaled to the paper. */
const PAGE = { widthPx: 800, heightPx: 1090 } as const;
/** In the picture's own pixels, 4.3 to the millimetre. The stylesheet has the same size. */
const PRINT_FONT_PX = 21;
const BLANK_SPAN = 10;

export interface Printing {
  readonly root: HTMLElement;
  print(kind: 'graph' | 'blank'): void;
}

function pictureOf({ state, drawn, view }: Snapshot, kind: 'graph' | 'blank', textWidth: (text: string) => number): SVGSVGElement {
  const isBlank = kind === 'blank';
  const blankTop = (BLANK_SPAN / 2) * (PAGE.heightPx / PAGE.widthPx);
  // The x and y ranges of the screen, each stretched to the page. Where the screen has equal scales, so has the page.
  const onPage = isBlank ? { left: -BLANK_SPAN / 2, right: BLANK_SPAN / 2, bottom: -blankTop, top: blankTop, ...PAGE }
    : viewOfWindow({ left: view.left, right: view.right, bottom: view.bottom, top: view.top }, drawn, PAGE);
  const scene = buildScene({
    lines: isBlank ? [] : drawn, selectedLine: state.selectedLine, parameters: state.parameters, view: onPage,
    // Equal scales can show more of the plane than the screen did, so the features are found again for the page.
    features: isBlank ? NO_FEATURES : findAllFeatures(drawn, state.parameters, onPage), angleUnit: state.angleUnit, isSketch: true, hidesNegativeR: state.hidesNegativeR,
    traceAt: null, playAngle: null, fontPx: PRINT_FONT_PX, textWidth, reserved: [],
  });
  const picture = svgElement('svg', { class: 'graph sketch', width: PAGE.widthPx, height: PAGE.heightPx, viewBox: `0 0 ${PAGE.widthPx} ${PAGE.heightPx}`, role: 'img', 'aria-label': isBlank ? 'Blank axes' : 'Sketch' });
  picture.append(...sceneElements(scene, { fadesLabels: false }));
  return picture;
}

/** Each curve's line style and equation, then the value of each slider in them. */
function equationsOf({ state, drawn }: Snapshot): readonly HTMLElement[] {
  const equations = drawn.flatMap((line, index) => {
    if (line.status !== 'ready') return [];
    const { math, spoken } = equationOf(line.statement);
    return [element('p', {}, [swatch(index, line), mathOfEquation(math, spoken)])];
  });
  const letters = [...new Set(drawn.flatMap((line) => (line.status === 'ready' ? line.parameters : [])))].sort();
  const values = letters.map((letter) => `${letter} = ${String(state.parameters[letter] ?? 1).replace('-', '\u2212')}`);
  return values.length === 0 ? equations : [...equations, element('p', {}, [values.join(', ')])];
}

export function createPrinting(current: () => Snapshot): Printing {
  const root = element('div', { class: 'print-page' });
  let kind: 'graph' | 'blank' = 'graph';

  const fill = (): void => {
    const snapshot = current();
    const equations = kind === 'blank' ? [] : equationsOf(snapshot);
    const textWidth = measurer(PRINT_FONT_PX, getComputedStyle(document.body).fontFamily);
    root.replaceChildren(element('div', { class: 'print-equations' }, equations), element('div', { class: 'print-picture' }, [pictureOf(snapshot, kind, textWidth)]));
  };

  // Ctrl+P and the browser's own menu print the sketch too.
  addEventListener('beforeprint', fill);
  addEventListener('afterprint', () => {
    kind = 'graph';
    root.replaceChildren();
  });

  return {
    root,
    print(chosen) {
      kind = chosen;
      fill();
      window.print();
    },
  };
}
