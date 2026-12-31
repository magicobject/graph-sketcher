// What a mouse or a finger on the graph means (spec 4.5). This file only tells the gestures apart; the graph view
// decides what each does.
import type { Place } from '../draw/labels.ts';

/** How far a finger may wander and still be tapping. */
const TAP_SLOP_PX = 8;
const DOUBLE_TAP_MS = 350;
const DOUBLE_TAP_PX = 30;
/** How close to the trace dot counts as touching it (spec 4.5, rule 2). */
export const HANDLE_REACH_PX = 22;

export interface Gestures {
  /** Whether a press here takes hold of the trace dot. */
  isOnHandle(at: Place): boolean;
  dragHandle(at: Place): void;
  /** Two fingers arrived while the dot was being dragged: put it back. */
  cancelHandle(): void;
  startView(): void;
  moveView(acrossPx: number, downPx: number): void;
  /** Two fingers arrived while the view was being dragged: put it back. */
  cancelView(): void;
  startPinch(centre: Place): void;
  pinch(centre: Place, scale: number): void;
  end(): void;
  tap(at: Place): void;
  doubleTap(at: Place): void;
}

type Mode = 'nothing' | 'pressed' | 'handle' | 'view' | 'pinch' | 'spent';

export function watchGestures(surface: Element, gestures: Gestures): void {
  const fingers = new Map<number, Place>();
  let mode: Mode = 'nothing';
  let start: Place = { x: 0, y: 0 };
  let startSpreadPx = 1;
  let lastTap: { readonly at: Place; readonly timeMs: number } | null = null;

  const placeOf = (event: PointerEvent | WheelEvent): Place => {
    const box = surface.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  };
  const two = (): readonly [Place, Place] => {
    const [first = start, second = start] = [...fingers.values()];
    return [first, second];
  };
  const centreOf = ([a, b]: readonly [Place, Place]): Place => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const spreadOf = ([a, b]: readonly [Place, Place]): number => Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));

  surface.addEventListener('pointerdown', (event) => {
    if (!(event instanceof PointerEvent) || (event.pointerType === 'mouse' && event.button !== 0)) return;
    const at = placeOf(event);
    fingers.set(event.pointerId, at);
    surface.setPointerCapture(event.pointerId);
    if (fingers.size === 2) {
      // Two fingers are always a pinch (rule 1).
      if (mode === 'handle') gestures.cancelHandle();
      if (mode === 'view') gestures.cancelView();
      if (mode === 'handle' || mode === 'view') gestures.end();
      mode = 'pinch';
      startSpreadPx = spreadOf(two());
      gestures.startPinch(centreOf(two()));
    } else if (fingers.size === 1) {
      start = at;
      mode = gestures.isOnHandle(at) ? 'handle' : 'pressed';
    }
  });

  surface.addEventListener('pointermove', (event) => {
    if (!(event instanceof PointerEvent) || !fingers.has(event.pointerId)) return;
    const at = placeOf(event);
    fingers.set(event.pointerId, at);
    if (mode === 'pinch') {
      if (fingers.size >= 2) gestures.pinch(centreOf(two()), spreadOf(two()) / startSpreadPx);
      return;
    }
    if (mode === 'handle') return gestures.dragHandle(at);
    if (mode === 'pressed' && Math.hypot(at.x - start.x, at.y - start.y) > TAP_SLOP_PX) {
      mode = 'view';
      gestures.startView();
    }
    if (mode === 'view') gestures.moveView(at.x - start.x, at.y - start.y);
  });

  const finish = (event: Event): void => {
    if (!(event instanceof PointerEvent) || !fingers.delete(event.pointerId)) return;
    if (mode === 'pinch') {
      // The finger left on the glass after a pinch does nothing until it is lifted too.
      if (fingers.size < 2) {
        gestures.end();
        mode = 'spent';
      }
    } else if (mode === 'view' || mode === 'handle') {
      gestures.end();
    } else if (mode === 'pressed' && event.type === 'pointerup') {
      const isSecond = lastTap !== null && event.timeStamp - lastTap.timeMs < DOUBLE_TAP_MS && Math.hypot(start.x - lastTap.at.x, start.y - lastTap.at.y) < DOUBLE_TAP_PX;
      lastTap = isSecond ? null : { at: start, timeMs: event.timeStamp };
      if (isSecond) gestures.doubleTap(start);
      else gestures.tap(start);
    }
    if (fingers.size === 0) mode = 'nothing';
  };
  surface.addEventListener('pointerup', finish);
  surface.addEventListener('pointercancel', finish);
  // Some browsers take a finger away with no more than this. After an ordinary end there is nothing left for it to do.
  surface.addEventListener('lostpointercapture', finish);
}

export function watchWheel(surface: Element, zoom: (at: Place, factor: number) => void): void {
  surface.addEventListener('wheel', (event) => {
    if (!(event instanceof WheelEvent)) return;
    // The page never scrolls when the graph is being moved (spec 4.5).
    event.preventDefault();
    const box = surface.getBoundingClientRect();
    const lines = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : 1;
    zoom({ x: event.clientX - box.left, y: event.clientY - box.top }, Math.exp(-event.deltaY * lines * 0.0015));
  }, { passive: false });
}
