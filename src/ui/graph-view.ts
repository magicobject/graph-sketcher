// The graph: draws the scene, and turns gestures and keys on it into changes of state (spec 3, section 1, and 4.5).
import { zoomAbout } from '../core/view.ts';
import type { Viewport } from '../core/types.ts';
import { element, svgElement } from '../draw/element.ts';
import type { Place, Rect } from '../draw/labels.ts';
import type { PreparedLine } from '../draw/prepare.ts';
import { sceneElements } from '../draw/render.ts';
import { buildScene, mappingOf, type Scene } from '../draw/scene.ts';
import { pointAt, snapToStep, traceLetter, traceMove, traceReading, traceStep, traceStops } from '../draw/trace.ts';
import { textVersion } from '../draw/words.ts';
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
/** Places tried when looking for the point of a polar or parametric curve nearest the finger. */
const NEAREST_SEARCH_STEPS = 720;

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
  /** The text version of what is on the graph now. */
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
  const topLeft = element('div', { class: 'graph-buttons top-left' });
  const topRight = element('div', { class: 'graph-buttons top-right' });
  const bottomRight = element('div', { class: 'graph-buttons bottom-right' });
  handle.hidden = true;
  popup.hidden = true;
  const root = element('div', { class: 'graph-area', role: 'group', 'aria-label': 'Graph', tabindex: 0 }, [picture, handle, notes, popup, topLeft, topRight, bottomRight]);

  let latest: Snapshot | null = null;
  let scene: Scene | null = null;
  let description = 'Empty graph.';
  let textWidth: ((text: string) => number) | null = null;
  let measuredFontPx = 0;
  let gestureCount = 0;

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
    const style = getComputedStyle(picture);
    const fontPx = parseFloat(style.fontSize) || 16;
    if (textWidth === null || fontPx !== measuredFontPx) {
      textWidth = measurer(fontPx, style.fontFamily);
      measuredFontPx = fontPx;
    }
    const selected = selectedPrepared();
    const lineNotes = snapshot.features.byLine.flatMap((found) => found?.notes ?? []);
    const messages = [...new Set([...lineNotes, ...snapshot.features.notes])];
    const noteWords = messages.join(' ');
    if (notes.textContent !== noteWords) {
      notes.replaceChildren(...messages.map((message) => element('p', { class: 'note' }, [message])));
      if (noteWords !== '') announce(noteWords);
    }
    scene = buildScene({
      lines: snapshot.drawn, selectedLine: state.selectedLine, parameters: state.parameters, view,
      features: snapshot.features, angleUnit: state.angleUnit, isSketch: state.sketchStyle, hidesNegativeR: state.hidesNegativeR,
      traceAt: screen.traceAt, playAngle: screen.playAngle, fontPx, textWidth, reserved: reservedRects(),
    });
    picture.setAttribute('viewBox', `0 0 ${view.widthPx} ${view.heightPx}`);
    picture.classList.toggle('sketch', state.sketchStyle);
    picture.replaceChildren(...sceneElements(scene, { fadesLabels: snapshot.areFeaturesNew && screen.dragging === 'nothing' }));
    const trace = scene.trace;
    description = textVersion(snapshot.drawn, snapshot.features, trace?.words ?? null);
    picture.setAttribute('aria-label', description);

    const letter = selected === undefined ? null : traceLetter(selected);
    setHidden(handle, trace === null);
    if (trace !== null && letter !== null) {
      handle.style.left = `${trace.x}px`;
      handle.style.top = `${trace.y}px`;
      const [least, most] = letter === 'x' ? [view.left, view.right] : letter === 'y' ? [view.bottom, view.top]
        : selected?.status === 'ready' && (selected.drawable.kind === 'polar' || selected.drawable.kind === 'parametric') ? [selected.drawable.range.from, selected.drawable.range.to] : [view.left, view.right];
      handle.setAttribute('aria-valuemin', String(Math.min(least, trace.at)));
      handle.setAttribute('aria-valuemax', String(Math.max(most, trace.at)));
      handle.setAttribute('aria-valuenow', String(trace.at));
      handle.setAttribute('aria-valuetext', trace.words);
    }
  }

  /** The value of the dot's letter for a place on the screen. */
  function traceValueAt(prepared: PreparedLine, at: Place): number | null {
    if (latest === null || prepared.status !== 'ready') return null;
    const { view, state } = latest;
    const to = mappingOf(view);
    const letter = traceLetter(prepared);
    if (letter === null) return null;
    if (letter === 'x') return snapToStep(to.plotX(at.x), traceStep((view.right - view.left) / view.widthPx, letter));
    if (letter === 'y') return snapToStep(to.plotY(at.y), traceStep((view.top - view.bottom) / view.heightPx, letter));
    const { drawable } = prepared;
    if (drawable.kind !== 'polar' && drawable.kind !== 'parametric') return null;
    const { from, to: end } = drawable.range;
    let best: { readonly value: number; readonly distancePx: number } | null = null;
    for (let index = 0; index <= NEAREST_SEARCH_STEPS; index += 1) {
      const value = from + ((end - from) * index) / NEAREST_SEARCH_STEPS;
      const point = pointAt(prepared, state.parameters, value);
      if (point === null) continue;
      const distancePx = Math.hypot(to.x(point.x) - at.x, to.y(point.y) - at.y);
      if (best === null || distancePx < best.distancePx) best = { value, distancePx };
    }
    return best?.value ?? null;
  }

  function stopsNow(): readonly number[] {
    if (latest === null) return [];
    const prepared = selectedPrepared();
    return prepared === undefined ? [] : traceStops(prepared, latest.features.byLine[latest.state.selectedLine] ?? null);
  }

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

  watchGestures(picture, {
    isOnHandle(at) {
      const trace = scene?.trace;
      if (trace === undefined || trace === null || Math.hypot(trace.x - at.x, trace.y - at.y) > HANDLE_REACH_PX) return false;
      traceBeforeDrag = session.screen.traceAt;
      closePopup();
      return true;
    },
    dragHandle(at) {
      const prepared = selectedPrepared();
      if (prepared === undefined || latest === null) return;
      let value = traceValueAt(prepared, at);
      const before = session.screen.traceAt;
      if (value === null) return;
      if (traceLetter(prepared) === 'x' && before !== null) {
        value = traceMove(before, value, stopsNow(), (STICK_PX * (latest.view.right - latest.view.left)) / latest.view.widthPx);
      }
      session.setScreen({ traceAt: value, dragging: 'handle' });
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
    startPinch(centre) {
      pinchStart = latest === null ? null : { view: latest.view, centre };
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
      let value = traceValueAt(prepared, at);
      if (value !== null && traceLetter(prepared) === 'x') {
        const reach = (CURVE_REACH_PX * (latest.view.right - latest.view.left)) / latest.view.widthPx;
        const target = value;
        value = traceStops(prepared, latest.features.byLine[line] ?? null).find((stop) => Math.abs(stop - target) <= reach) ?? value;
      }
      session.setScreen({ traceAt: value });
      const reading = value === null || prepared.status !== 'ready' ? null : traceReading(prepared, session.state.parameters, value);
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
    const step = traceStep(((view.right - view.left) / view.widthPx) * 6, letter) * (event.shiftKey ? 10 : 1);
    const next = traceMove(at, snapToStep(at + direction * step, traceStep(((view.right - view.left) / view.widthPx) * 6, letter)), stopsNow(), 0);
    session.setScreen({ traceAt: next === at ? at + direction * step : next });
  });

  document.addEventListener('pointerdown', (event) => {
    if (event.target !== picture && !picture.contains(event.target instanceof Node ? event.target : null)) closePopup();
  });

  return { root, topLeft, topRight, bottomRight, render, fit, zoom, hasUnlabelledPoints: () => scene?.hasUnlabelledPoints ?? false, words: () => description };
}

