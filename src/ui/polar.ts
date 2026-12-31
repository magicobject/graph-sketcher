// The controls for a polar curve (spec 3, P2 and P3): play it with a turning ray, and show or hide where r < 0.
import { compile } from '../core/evaluate.ts';
import type { Expr, Interval, ParameterValues } from '../core/types.ts';
import { element } from '../draw/element.ts';
import { button, prefersLessMotion, setHidden, setText } from './dom.ts';
import type { Snapshot } from './model.ts';
import type { Session } from './session.ts';

const PLAY_MS = 6000;
const STILL_STEP = Math.PI / 6;
const STILL_EVERY_MS = 700;

export interface PolarControls {
  readonly root: HTMLElement;
  update(snapshot: Snapshot): void;
}

/** Whether r is below 0 anywhere on the curve, looked at every degree or so. */
function hasNegativeR({ expr, range }: { readonly expr: Expr; readonly range: Interval }, parameters: ParameterValues): boolean {
  const radius = compile(expr, 'theta', parameters);
  const places = 720;
  return Array.from({ length: places + 1 }, (_, index) => range.from + ((range.to - range.from) * index) / places).some((angle) => radius(angle) < -1e-9);
}

export function createPolarControls(session: Session): PolarControls {
  let range: { readonly from: number; readonly to: number } | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const stop = (): void => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };

  const step = (angle: number, startedMs: number): void => {
    if (range === null) return;
    const isStill = prefersLessMotion();
    const { from, to } = range;
    const next = isStill ? angle + STILL_STEP : from + ((performance.now() - startedMs) / PLAY_MS) * (to - from);
    const shown = Math.min(next, to);
    session.setScreen({ playAngle: shown, traceAt: shown });
    if (next >= to) {
      // The whole curve is left on the screen, with the dot at its end.
      timer = null;
      session.setScreen({ playAngle: null });
      return;
    }
    timer = setTimeout(() => step(next, startedMs), isStill ? STILL_EVERY_MS : 30);
  };

  const play = button('Play the curve', () => {
    if (session.screen.playAngle !== null) {
      stop();
      session.setScreen({ playAngle: null });
    } else if (range !== null) {
      stop();
      step(range.from, performance.now());
    }
  });
  const negative = element('input', { type: 'checkbox', id: 'shows-negative' });
  negative.addEventListener('change', () => session.dispatch({ kind: 'set-hides-negative-r', isOn: !negative.checked }));
  const negativeLabel = element('label', {}, [negative, 'Show where r is negative']);
  const note = element('p', { class: 'note' });
  const root = element('div', { class: 'polar' }, [play, negativeLabel, note]);

  function update({ state, screen, drawn }: Snapshot): void {
    const line = drawn[state.selectedLine];
    const curve = line?.status === 'ready' && line.drawable.kind === 'polar' ? line.drawable : null;
    setHidden(root, curve === null);
    range = curve?.range ?? null;
    if (curve === null) return stop();
    if (screen.playAngle === null) stop();
    setText(play, screen.playAngle === null ? 'Play the curve' : 'Stop');
    negative.checked = !state.hidesNegativeR;
    // Said here as well as on the graph, where there is not always room.
    const words = 'The dashed part is where r is negative: the point is plotted on the opposite side of the pole.';
    const hasNegative = hasNegativeR(curve, state.parameters);
    setHidden(negativeLabel, !hasNegative);
    setHidden(note, !hasNegative || state.hidesNegativeR);
    setText(note, words);
  }

  return { root, update };
}
