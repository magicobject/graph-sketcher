// The graph: draws the scene, and turns gestures and keys on it into changes of state (spec 3, section 1, and 4.5).
import { zoomAbout } from '../core/view.ts';
import type { Viewport } from '../core/types.ts';
import { element, svgElement } from '../draw/element.ts';
import type { Place, Rect } from '../draw/labels.ts';
import { isInView, whyNothingDrawn } from '../draw/nothing.ts';
import type { PreparedLine } from '../draw/prepare.ts';
import { sceneElements } from '../draw/render.ts';
import { buildScene, mappingOf, type Scene } from '../draw/scene.ts';
import { nearestValue, pointAt, snapToStep, traceLetter, traceMove, traceRange, traceReading, traceStep, traceStepped, traceStops } from '../draw/trace.ts';
import { briefWords, textVersion } from '../draw/words.ts';
import { button, setHidden, setText } from './dom.ts';
import { HANDLE_REACH_PX, watchGestures, watchWheel } from './gestures.ts';
import type { Model, Snapshot } from './model.ts';
import type { Session } from './session.ts';

const CURVE_REACH_PX = 12;
const DOT_REACH_PX = 14;
/** A dragged dot holds at a feature within this. */
const STICK_PX = 9;
const KEY_PAN_SHARE = 0.1;
const ZOOM_STEP = 1.25;
const WHEEL_REST_MS = 350;
/** A key press moves the dot by about this much. */
const KEY_STEP_PX = 6;
/** A picture slower than this to draw is moved about as it is while a finger drags it, and drawn afresh afterwards. */
const SLOW_PICTURE_MS = 200;
const OUT_OF_VIEW = 'The curve is out of view.';
const FIT_CANNOT_HELP = 'This curve is too far away for Fit to find. Drag or zoom to look for it.';

export interface GraphView {
  readonly root: HTMLElement;
  /** Where the buttons on the graph go, and in what order. */
  readonly topLeft: HTMLElement;
  readonly topRight: HTMLElement;
  readonly bottomRight: HTMLElement;
  render(snapshot: Snapshot): void;
  fit(): void;
  zoom(factor: number): void;
  /** Whether some points had no room for their labels. */
  hasUnlabelledPoints(): boolean;
  /** What is on the graph now, in a few words, to be announced. The picture's own name says it in full. */
  words(): string;
}

export function measurer(fontPx: number, family: string): (text: string) => number {
  const context = document.createElement('canvas').getContext('2d');
  if (context === null) return (text) => text.length * fontPx * 0.52 + 6;
  context.font = `600 ${fontPx}px ${family}`;
  const widths = new Map<string, number>();
  return (text) => {
    const known = widths.get(text) ?? context.measureText(text).width + 6;
    widths.set(text, known);
    return known;
  };
}

export function createGraphView(session: Session, model: Model, redraw: () => void, announce: (words: string) => void): GraphView {
  const picture = svgElement('svg', { class: 'graph', role: 'img', 'aria-label': 'Empty graph.' });
  const handle = element('div', { class: 'trace-handle', role: 'slider', tabindex: 0, 'aria-label': 'Point on the curve' });
  const popup = element('p', { class: 'popup card' });
  const notes = element('div', { class: 'graph-notes' });
  const keys = element('p', { id: 'graph-keys', class: 'visually-hidden' }, ['Arrow keys move, plus and minus zoom, 0 fits.']);
  const topLeft = element('div', { class: 'graph-buttons top-left' });
  const topRight = element('div', { class: 'graph-buttons top-right' });
  const bottomRight = element('div', { class: 'graph-buttons bottom-right' });
  handle.hidden = true;
  popup.hidden = true;
  const root = element('div', { class: 'graph-area', role: 'group', 'aria-label': 'Graph', tabindex: 0, 'aria-describedby': 'graph-keys' }, [picture, handle, notes, popup, topLeft, topRight, bottomRight, keys]);

  let latest: Snapshot | null = null;
  let scene: Scene | null = null;
  let brief = 'Empty graph.';
  /** What was last found out about lines that draw nothing, kept because looking takes a moment. */
  let nothingFound: { readonly key: string; readonly why: ReadonlyMap<number, string | null> } = { key: '', why: new Map() };
  let textWidth: ((text: string) => number) | null = null;
  let measuredFontPx = 0;
  let gestureCount = 0;
  /** The last picture really drawn: for what part of the plane, and how long it took. */
  let picturedView: Viewport | null = null;
  let pictureMs = 0;

  document.fonts.addEventListener('loadingdone', () => {
    textWidth = null;
    redraw();
  });

  const closePopup = (): void => setHidden(popup, true);

  const reservedRects = (): readonly Rect[] => {
    const origin = root.getBoundingClientRect();
    return [topLeft, topRight, bottomRight, notes].flatMap((group) => [...group.children]).flatMap((group): readonly Rect[] => {
      const box = group.getBoundingClientRect();
      return box.width === 0 ? [] : [{ left: box.left - origin.left, top: box.top - origin.top, width: box.width, height: box.height }];
    });
  };

  const selectedPrepared = (): PreparedLine | undefined => latest?.drawn[latest.state.selectedLine];

  function render(snapshot: Snapshot): void {
    const viewChanged = latest !== null && (latest.view.left !== snapshot.view.left || latest.view.bottom !== snapshot.view.bottom || latest.view.right !== snapshot.view.right);
    if (viewChanged) closePopup();
    latest = snapshot;
    const { state, screen, view } = snapshot;
    if ((screen.dragging === 'view' || screen.dragging === 'pinch') && pictureMs > SLOW_PICTURE_MS && picturedView !== null) return movePicture(picturedView, view);
    const style = getComputedStyle(picture);
    const fontPx = parseFloat(style.fontSize) || 16;
    if (textWidth === null || fontPx !== measuredFontPx) {
      textWidth = measurer(fontPx, style.fontFamily);
      measuredFontPx = fontPx;
    }
    const measure = textWidth;
    const selected = selectedPrepared();
    const lineNotes = snapshot.features.byLine.flatMap((found) => found?.notes ?? []);
    const draw = (): Scene => buildScene({
      lines: snapshot.drawn, selectedLine: state.selectedLine, parameters: state.parameters, view,
      features: snapshot.features, angleUnit: state.angleUnit, isSketch: state.sketchStyle, hidesNegativeR: state.hidesNegativeR,
      traceAt: screen.traceAt, playAngle: screen.playAngle, fontPx, textWidth: measure, reserved: reservedRects(),
    });
    const beganMs = performance.now();
    scene = draw();
    // Drawn again with nothing moved, it is quick, and that says nothing about the next drag.
    if (picturedView !== view) pictureMs = performance.now() - beganMs;
    picturedView = view;
    // The notes stand on the graph, so labels are placed once more when they change.
    if (showNotes([...lineNotes, ...snapshot.features.notes, ...notesAboutNothing(snapshot, scene)])) scene = draw();
    picture.setAttribute('viewBox', `0 0 ${view.widthPx} ${view.heightPx}`);
    picture.classList.toggle('sketch', state.sketchStyle);
    picture.replaceChildren(...sceneElements(scene, { fadesLabels: snapshot.areFeaturesNew && screen.dragging === 'nothing' }));
    const trace = scene.trace;
    picture.setAttribute('aria-label', textVersion(snapshot.drawn, snapshot.features, trace?.words ?? null, state.parameters));
    brief = briefWords(snapshot.drawn, state.selectedLine, snapshot.features, trace?.words ?? null);

    const letter = selected === undefined ? null : traceLetter(selected);
    setHidden(handle, trace === null);
    if (trace !== null && letter !== null) {
      handle.style.left = `${trace.x}px`;
      handle.style.top = `${trace.y}px`;
      const range = selected === undefined ? null : traceRange(selected);
      const [inViewFrom, inViewTo] = letter === 'y' ? [view.bottom, view.top] : [view.left, view.right];
      const least = range !== null && Number.isFinite(range.from) ? range.from : inViewFrom;
      const most = range !== null && Number.isFinite(range.to) ? range.to : inViewTo;
      handle.setAttribute('aria-valuemin', String(Math.min(least, trace.at)));
      handle.setAttribute('aria-valuemax', String(Math.max(most, trace.at)));
      handle.setAttribute('aria-valuenow', String(trace.at));
      handle.setAttribute('aria-valuetext', trace.words);
    }
  }

  /** Shows another part of the plane by moving the picture there is. */
  function movePicture(from: Viewport, to: Viewport): void {
    const place = mappingOf(from);
    picture.setAttribute('viewBox', `${place.x(to.left)} ${place.y(to.top)} ${place.x(to.right) - place.x(to.left)} ${place.y(to.bottom) - place.y(to.top)}`);
  }

  /** Puts these notes on the graph, and says whether they are different from the ones there. */
  function showNotes(messages: readonly string[]): boolean {
    const wanted = [...new Set(messages)];
    const words = wanted.join(' ');
    if (notes.getAttribute('data-shown') === words) return false;
    notes.setAttribute('data-shown', words);
    const hadFocus = notes.contains(document.activeElement);
    notes.replaceChildren(...wanted.map((message) => element('p', { class: 'note' }, message === OUT_OF_VIEW
      ? [`${message} `, button('Fit', fit, { 'aria-label': 'Fit the curve in view' })] : [message])));
    // The Fit button goes with its note, and the keyboard would be left nowhere.
    if (hadFocus) root.focus();
    if (words !== '') announce(words);
    return true;
  }

  /** What to say when curves cannot be seen, and whether fitting would help (spec 3, E9). */
  function notesAboutNothing({ state, drawn, screen }: Snapshot, shown: Scene): readonly string[] {
    const ready = drawn.flatMap((prepared, line) => (prepared.status === 'ready' ? [{ prepared, line }] : []));
    const unseen = ready.filter(({ line }) => !isInView(shown, line));
    if (unseen.length === 0 || screen.dragging !== 'nothing') return [];
    const key = JSON.stringify([state.lines, state.parameters, state.angleUnit, unseen.map(({ line }) => line)]);
    if (nothingFound.key !== key) nothingFound = { key, why: new Map(unseen.map(({ prepared, line }) => [line, whyNothingDrawn(prepared, state.parameters)])) };
    const { why } = nothingFound;
    const isSomewhere = ({ line }: { readonly line: number }): boolean => (why.get(line) ?? null) === null;
    // Not while the line has a mistake in it: what is drawn then is not what is being typed.
    const isTypedUnseen = unseen.some((curve) => curve.line === session.typedLine && isSomewhere(curve)) && latest?.typed[state.selectedLine]?.status === 'ready';
    if (state.window !== null && isTypedUnseen) {
      session.refitWhileTyping();
      return [];
    }
    const reasons = [...why.values()].filter((reason) => reason !== null);
    if (unseen.length < ready.length || !unseen.some(isSomewhere)) return reasons;
    return [state.window === null ? FIT_CANNOT_HELP : OUT_OF_VIEW, ...reasons];
  }

  const unitsPerPx = (view: Viewport, letter: ReturnType<typeof traceLetter>): number =>
    (letter === 'y' ? (view.top - view.bottom) / view.heightPx : (view.right - view.left) / view.widthPx);

  const isTurn = (prepared: PreparedLine): boolean => {
    const range = traceRange(prepared);
    return range !== null && Number.isInteger((range.to - range.from) / Math.PI);
  };
  /** The step for a letter: whole degrees for an angle, whether it is called \u03b8 or t. */
  const roundStep = (prepared: PreparedLine, unitsAPx: number): number => {
    const letter = traceLetter(prepared);
    return letter === null ? unitsAPx : traceStep(unitsAPx, letter === 't' && isTurn(prepared) ? '\u03b8' : letter);
  };

  /** The value of the dot's letter for the point of its curve nearest a place on the screen, however steep it is there. */
  function valueNearest(prepared: PreparedLine, at: Place): number | null {
    if (latest === null) return null;
    const { view, state } = latest;
    const to = mappingOf(view);
    const letter = traceLetter(prepared);
    if (letter === null) return null;
    const search = letter === 'x' ? { from: to.plotX(at.x - CURVE_REACH_PX), to: to.plotX(at.x + CURVE_REACH_PX) }
      : letter === 'y' ? { from: to.plotY(at.y + CURVE_REACH_PX), to: to.plotY(at.y - CURVE_REACH_PX) } : { from: -Infinity, to: Infinity };
    return nearestValue(prepared, state.parameters, at, (point) => ({ x: to.x(point.x), y: to.y(point.y) }), search, roundStep(prepared, unitsPerPx(view, letter)));
  }

  /** The value a drag to this place means: straight above or beside it for a graph, and the nearest point for the rest. */
  function valueDraggedTo(prepared: PreparedLine, at: Place, before: number): number | null {
    if (latest === null) return null;
    const { view, state } = latest;
    const to = mappingOf(view);
    const letter = traceLetter(prepared);
    if (letter === null) return null;
    if (letter !== 'x' && letter !== 'y') return valueNearest(prepared, at);
    const unitsAPx = unitsPerPx(view, letter);
    const wanted = snapToStep(letter === 'x' ? to.plotX(at.x) : to.plotY(at.y), traceStep(unitsAPx, letter));
    const value = traceMove(before, wanted, stopsOf(prepared, state.selectedLine), STICK_PX * unitsAPx);
    return pointAt(prepared, state.parameters, value) === null ? null : value;
  }

  const stopsOf = (prepared: PreparedLine, line: number): readonly number[] =>
    (latest === null ? [] : traceStops(prepared, latest.state.parameters, latest.features.byLine[line] ?? null));

  const curveNear = (at: Place): number | null => {
    if (scene === null || latest === null) return null;
    let best: { readonly line: number; readonly distancePx: number } | null = null;
    for (const { line, points } of scene.outlines) {
      for (let index = 1; index < points.length; index += 1) {
        const from = points[index - 1];
        const end = points[index];
        if (from === undefined || end === undefined) continue;
        const across = end.x - from.x;
        const down = end.y - from.y;
        const lengthSquared = across * across + down * down;
        const share = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, ((at.x - from.x) * across + (at.y - from.y) * down) / lengthSquared));
        const distancePx = Math.hypot(at.x - from.x - share * across, at.y - from.y - share * down);
        // The chosen curve wins a tie.
        const isBetter = best === null || distancePx < best.distancePx - 0.5 || (distancePx <= best.distancePx + 0.5 && line === latest.state.selectedLine);
        if (distancePx <= CURVE_REACH_PX && isBetter) best = { line, distancePx };
      }
    }
    return best?.line ?? null;
  };

  /** The label or dot under a place, and what it is in full. */
  const detailAt = (at: Place): string | null => {
    if (scene === null) return null;
    const label = scene.labels.find(({ rect }) => at.x >= rect.left - 4 && at.x <= rect.left + rect.width + 4 && at.y >= rect.top - 4 && at.y <= rect.top + rect.height + 4);
    const id = label !== undefined && scene.details.has(label.id) ? label.id
      : scene.dots.map((dot) => ({ id: dot.id, distancePx: Math.hypot(dot.x - at.x, dot.y - at.y) }))
        .filter((dot) => dot.distancePx <= DOT_REACH_PX).sort((a, b) => a.distancePx - b.distancePx)[0]?.id;
    return id === undefined ? null : (scene.details.get(id) ?? null);
  };

  const showDetail = (words: string, at: Place): void => {
    setText(popup, words);
    setHidden(popup, false);
    const widthPx = root.clientWidth;
    popup.style.left = `${Math.max(8, Math.min(at.x - popup.offsetWidth / 2, widthPx - popup.offsetWidth - 8))}px`;
    popup.style.top = `${at.y > popup.offsetHeight + 24 ? at.y - popup.offsetHeight - 16 : at.y + 18}px`;
    announce(words);
  };

  const setWindow = ({ left, right, bottom, top }: Viewport, group: string): void => {
    session.dispatch({ kind: 'set-window', window: { left, right, bottom, top } }, group);
  };

  const shifted = (view: Viewport, acrossPx: number, downPx: number): Viewport => {
    const across = (acrossPx * (view.right - view.left)) / view.widthPx;
    const down = (downPx * (view.top - view.bottom)) / view.heightPx;
    return { ...view, left: view.left - across, right: view.right - across, bottom: view.bottom + down, top: view.top + down };
  };

  let startView: Viewport | null = null;
  let pinchStart: { readonly view: Viewport; readonly centre: Place } | null = null;
  let traceBeforeDrag: number | null = null;
  /** From the finger to the dot it took hold of, so that the dot does not jump. */
  let grip: Place = { x: 0, y: 0 };

  watchGestures(picture, {
    isOnHandle(at) {
      const trace = scene?.trace;
      if (trace === undefined || trace === null || Math.hypot(trace.x - at.x, trace.y - at.y) > HANDLE_REACH_PX) return false;
      traceBeforeDrag = session.screen.traceAt;
      grip = { x: trace.x - at.x, y: trace.y - at.y };
      closePopup();
      return true;
    },
    dragHandle(at) {
      const prepared = selectedPrepared();
      const before = session.screen.traceAt;
      if (prepared === undefined || before === null) return;
      const value = valueDraggedTo(prepared, { x: at.x + grip.x, y: at.y + grip.y }, before);
      // Over a place with no curve the dot waits where it is.
      session.setScreen(value === null ? { dragging: 'handle' } : { traceAt: value, dragging: 'handle' });
    },
    cancelHandle() {
      session.setScreen({ traceAt: traceBeforeDrag });
    },
    startView() {
      startView = latest?.view ?? null;
      gestureCount += 1;
      closePopup();
      session.setScreen({ dragging: 'view' });
    },
    moveView(acrossPx, downPx) {
      if (startView !== null) setWindow(shifted(startView, acrossPx, downPx), `drag-${gestureCount}`);
    },
    cancelView() {
      session.abandonGroup(`drag-${gestureCount}`);
    },
    startPinch(centre) {
      // The view as it is now, which may be newer than the one on the screen.
      pinchStart = latest === null ? null : { view: model.snapshot().view, centre };
      gestureCount += 1;
      closePopup();
      session.setScreen({ dragging: 'pinch' });
    },
    pinch(centre, scale) {
      if (pinchStart === null) return;
      const { view } = pinchStart;
      const to = mappingOf(view);
      const fixed = { x: to.plotX(pinchStart.centre.x), y: to.plotY(pinchStart.centre.y) };
      const zoomed = zoomAbout(view, scale, fixed);
      setWindow(shifted(zoomed, centre.x - pinchStart.centre.x, centre.y - pinchStart.centre.y), `pinch-${gestureCount}`);
    },
    end() {
      startView = null;
      pinchStart = null;
      session.closeGroup();
      session.setScreen({ dragging: 'nothing' });
    },
    tap(at) {
      const detail = detailAt(at);
      if (detail !== null) return showDetail(detail, at);
      closePopup();
      const line = curveNear(at);
      if (line === null || latest === null) return;
      session.dispatch({ kind: 'select-line', line });
      const prepared = latest.drawn[line];
      if (prepared === undefined) return;
      const { view, state: { parameters } } = latest;
      const to = mappingOf(view);
      const stops = stopsOf(prepared, line).map((stop) => {
        const point = pointAt(prepared, parameters, stop);
        return { stop, distancePx: point === null ? Infinity : Math.hypot(to.x(point.x) - at.x, to.y(point.y) - at.y) };
      }).sort((first, second) => first.distancePx - second.distancePx);
      const value = stops[0] !== undefined && stops[0].distancePx <= CURVE_REACH_PX ? stops[0].stop : valueNearest(prepared, at);
      session.setScreen({ traceAt: value });
      const reading = value === null || prepared.status !== 'ready' ? null : traceReading(prepared, parameters, value, latest.features.byLine[line]?.asymptotes);
      if (reading !== null) announce(`Point on the curve ${reading.words}`);
    },
    doubleTap(at) {
      // Double-tap fits only on empty graph (spec 4.5, rule 6).
      if (detailAt(at) === null && curveNear(at) === null) fit();
    },
  });

  let wheelRest: ReturnType<typeof setTimeout> | null = null;
  watchWheel(picture, (at, factor) => {
    if (latest === null) return;
    const { view } = model.snapshot();
    const to = mappingOf(view);
    closePopup();
    setWindow(zoomAbout(view, factor, { x: to.plotX(at.x), y: to.plotY(at.y) }), `wheel-${gestureCount}`);
    if (wheelRest !== null) clearTimeout(wheelRest);
    wheelRest = setTimeout(() => {
      gestureCount += 1;
      session.closeGroup();
    }, WHEEL_REST_MS);
  });

  function fit(): void {
    closePopup();
    model.forgetFit();
    if (session.state.window === null) redraw();
    else session.dispatch({ kind: 'set-window', window: null });
  }

  function zoom(factor: number): void {
    if (latest === null) return;
    // The view as it is now: presses come faster than the screen is redrawn, and each must count.
    const { view } = model.snapshot();
    setWindow(zoomAbout(view, factor, { x: (view.left + view.right) / 2, y: (view.bottom + view.top) / 2 }), `zoom-${(gestureCount += 1)}`);
  }

  root.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') return closePopup();
    if (event.target !== root || latest === null || event.ctrlKey || event.metaKey || event.altKey) return;
    const { view } = model.snapshot();
    const across = view.widthPx * KEY_PAN_SHARE;
    const down = view.heightPx * KEY_PAN_SHARE;
    const moves: Readonly<Record<string, readonly [number, number]>> = { ArrowLeft: [across, 0], ArrowRight: [-across, 0], ArrowUp: [0, down], ArrowDown: [0, -down] };
    const move = moves[event.key];
    if (move !== undefined) setWindow(shifted(view, ...move), `keys-${gestureCount}`);
    else if (event.key === '+' || event.key === '=') zoom(ZOOM_STEP);
    else if (event.key === '-') zoom(1 / ZOOM_STEP);
    else if (event.key === '0') fit();
    else return;
    event.preventDefault();
  });

  handle.addEventListener('keydown', (event) => {
    const prepared = selectedPrepared();
    const at = session.screen.traceAt;
    if (latest === null || prepared === undefined || at === null) return;
    const letter = traceLetter(prepared);
    if (letter === null) return;
    if (event.key === 'Escape' || event.key === 'Delete') {
      session.setScreen({ traceAt: null });
      root.focus();
      return;
    }
    const direction = event.key === 'ArrowRight' || event.key === 'ArrowUp' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowDown' ? -1 : 0;
    if (direction === 0) return;
    event.preventDefault();
    const { view } = latest;
    // Coarser than a pixel: a key press should be seen to do something.
    const roundTo = roundStep(prepared, unitsPerPx(view, letter) * KEY_STEP_PX);
    session.setScreen({ traceAt: traceStepped(prepared, latest.state.parameters, at, direction, roundTo * (event.shiftKey ? 10 : 1), roundTo, stopsOf(prepared, latest.state.selectedLine)) });
  });

  document.addEventListener('pointerdown', (event) => {
    if (event.target !== picture && !picture.contains(event.target instanceof Node ? event.target : null)) closePopup();
  });

  return { root, topLeft, topRight, bottomRight, render, fit, zoom, hasUnlabelledPoints: () => scene?.hasUnlabelledPoints ?? false, words: () => brief };
}

