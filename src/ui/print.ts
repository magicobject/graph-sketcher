// One clean page to print (spec 3, K4): the sketch and its equations, or blank axes to sketch on.
import { element, svgElement } from '../draw/element.ts';
import { resized } from '../draw/fit.ts';
import { mathOfEquation } from '../draw/math.ts';
import { sceneElements } from '../draw/render.ts';
import { buildScene } from '../draw/scene.ts';
import { equationOf } from '../draw/words.ts';
import { NO_FEATURES } from '../draw/features.ts';
import type { Snapshot } from './model.ts';

/** The shape of the printed picture; it is scaled to the paper. */
const PAGE = { widthPx: 800, heightPx: 640 } as const;
const PRINT_FONT_PX = 18;
const BLANK_SPAN = 10;

export interface Printing {
  readonly root: HTMLElement;
  print(kind: 'graph' | 'blank'): void;
}

function pictureOf(snapshot: Snapshot, kind: 'graph' | 'blank'): SVGSVGElement {
  const isBlank = kind === 'blank';
  // The same part of the plane as on the screen, in the shape of the page.
  const { view } = snapshot;
  const across = view.right - view.left;
  const up = view.top - view.bottom;
  const scale = Math.max(across / PAGE.widthPx, up / PAGE.heightPx);
  const whole = resized({ ...view, widthPx: across / scale, heightPx: up / scale }, PAGE);
  const onPage = isBlank ? { left: -BLANK_SPAN / 2, right: BLANK_SPAN / 2, bottom: -BLANK_SPAN * 0.4, top: BLANK_SPAN * 0.4, ...PAGE } : whole;
  const { state } = snapshot;
  const scene = buildScene({
    lines: isBlank ? [] : snapshot.drawn, selectedLine: state.selectedLine, parameters: state.parameters, view: onPage,
    features: isBlank ? NO_FEATURES : snapshot.features, angleUnit: state.angleUnit, isSketch: true, hidesNegativeR: state.hidesNegativeR,
    traceAt: null, playAngle: null, fontPx: PRINT_FONT_PX, textWidth: (text) => text.length * PRINT_FONT_PX * 0.52 + 6, reserved: [],
  });
  const picture = svgElement('svg', { class: 'graph sketch', viewBox: `0 0 ${PAGE.widthPx} ${PAGE.heightPx}`, role: 'img', 'aria-label': isBlank ? 'Blank axes' : 'Sketch' });
  picture.append(...sceneElements(scene, { fadesLabels: false }));
  return picture;
}

export function createPrinting(current: () => Snapshot): Printing {
  const root = element('div', { class: 'print-page' });
  let kind: 'graph' | 'blank' = 'graph';

  const fill = (): void => {
    const snapshot = current();
    const equations = kind === 'blank' ? [] : snapshot.drawn.flatMap((line) => {
      if (line.status !== 'ready') return [];
      const { math, spoken } = equationOf(line.statement);
      return [element('p', {}, [mathOfEquation(math, spoken)])];
    });
    root.replaceChildren(element('div', { class: 'print-equations' }, equations), pictureOf(snapshot, kind));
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
