// The phone layout (spec 4.1): a sheet under the graph with three heights, the sheet on the left when the phone is on
// its side, and the typing arrangement with the keypad. From 900 px up the page is as it always was.
import type { UiState } from '../app/actions.ts';
import { element } from '../draw/element.ts';
import { mathOfEquation } from '../draw/math.ts';
import { equationOf } from '../draw/words.ts';
import { fitMaths, swatch } from './curves.ts';
import { button, setHidden, setText } from './dom.ts';
import type { Entry } from './entry.ts';
import type { Keypad } from './keypad.ts';
import { isChoosingLevel } from './levels.ts';
import type { Snapshot } from './model.ts';
import type { Session } from './session.ts';

// ---------- The arithmetic ----------

export type SheetHeight = UiState['sheet'];
/** Panel beside the graph; sheet under it; sheet on the left; or one page that scrolls, where three heights cannot work. */
export type Layout = 'wide' | 'sheet' | 'side' | 'page';
export type Heights = Readonly<Record<SheetHeight, number>>;

const WIDE_FROM_PX = 900;
const SIDE_BELOW_HEIGHT_PX = 500;
const SIDE_FROM_WIDTH_PX = 600;
/** In units of the text size, so that large text and a zoomed screen fall back to scrolling. */
const SHEET_LEAST_HEIGHT = 30;
const SHEET_LEAST_WIDTH = 18;
const SIDE_LEAST_HEIGHT = 18;
const HALF_SHARE = 0.46;
/** The choice of level and its examples need more room (spec 4.2). */
const CHOOSING_SHARE = 0.55;
/** A drag that leaves the grab bar faster than this is a flick. */
const FLICK_PX_PER_MS = 0.5;

export function layoutFor({ widthPx, heightPx, textPx }: { readonly widthPx: number; readonly heightPx: number; readonly textPx: number }): Layout {
  if (widthPx >= WIDE_FROM_PX) return 'wide';
  const isOnItsSide = heightPx < SIDE_BELOW_HEIGHT_PX && widthPx > heightPx && widthPx >= SIDE_FROM_WIDTH_PX;
  if (isOnItsSide) return heightPx >= SIDE_LEAST_HEIGHT * textPx ? 'side' : 'page';
  return heightPx >= SHEET_LEAST_HEIGHT * textPx && widthPx >= SHEET_LEAST_WIDTH * textPx ? 'sheet' : 'page';
}

/** `stripPx` is the graph left showing at Full, for the buttons at its top. */
export function sheetHeights({ appPx, peekPx, stripPx, isChoosing }: { readonly appPx: number; readonly peekPx: number; readonly stripPx: number; readonly isChoosing: boolean }): Heights {
  const half = Math.max(peekPx, Math.round(appPx * (isChoosing ? CHOOSING_SHARE : HALF_SHARE)));
  return { peek: peekPx, half, full: Math.max(half, appPx - stripPx) };
}

const IN_ORDER = ['peek', 'half', 'full'] as const satisfies readonly SheetHeight[];
export const nextHeight = (height: SheetHeight): SheetHeight => IN_ORDER[(IN_ORDER.indexOf(height) + 1) % IN_ORDER.length] ?? 'peek';

/** Where a drag ends: the nearest height, or for a flick the next one the way it was going. Upwards is positive. */
export function heightAfterDrag(heights: Heights, releasedPx: number, velocityPxPerMs: number): SheetHeight {
  if (Math.abs(velocityPxPerMs) > FLICK_PX_PER_MS) {
    const isUp = velocityPxPerMs > 0;
    const onwards = isUp ? IN_ORDER.find((name) => heights[name] > releasedPx) : [...IN_ORDER].reverse().find((name) => heights[name] < releasedPx);
    return onwards ?? (isUp ? 'full' : 'peek');
  }
  return IN_ORDER.reduce<SheetHeight>((best, name) => (Math.abs(heights[name] - releasedPx) < Math.abs(heights[best] - releasedPx) ? name : best), 'peek');
}

// ---------- On the page ----------

/** A finger that has moved this far on the grab bar is dragging, not tapping. */
const DRAG_SLOP_PX = 8;
/** The speed of a flick is taken over about this long before the finger lifts. */
const SPEED_OVER_MS = 100;
/** Below the graph's buttons at Full. */
const STRIP_GAP_PX = 8;

const HEIGHT_NAMES: Readonly<Record<SheetHeight, string>> = { peek: 'small', half: 'half', full: 'full' };
/** What a student most wants to know first. */
const FACT_ORDER = ['turning-point', 'root', 'y-intercept'] as const;

export const isTouchScreen = (): boolean => matchMedia('(pointer: coarse)').matches;

export interface SheetOptions {
  readonly session: Session;
  readonly app: HTMLElement;
  readonly panel: HTMLElement;
  readonly entry: Entry;
  readonly keypad: Keypad;
  /** The buttons at the top of the graph, which stay in view at every height. */
  readonly topButtons: HTMLElement;
  readonly announce: (words: string) => void;
  /** Fits the curves again, if the window is not one the student chose. */
  readonly forgetFit: () => void;
  readonly redraw: () => void;
}

export interface Sheet {
  /** Sets the arrangement for the screen and the state as they are now. Call before measuring the graph. */
  arrange(): void;
  update(snapshot: Snapshot): void;
  /** How tall the graph is with the panel at Half, or null where the panel has no heights. */
  graphHeightAtHalfPx(): number | null;
  /** The height of graph a window in the address is meant for, or null where it is the graph's own, as on a wide screen. */
  linkHeightPx(graphHeightPx: number): number | null;
  /** Goes to the box to type, with the keypad on a touch screen. */
  typeInBox(): void;
  /** Puts the focus in the box without asking for keys. */
  focusBox(): void;
  /** Leaves Peek, so that the panel's controls can be seen. */
  raise(): void;
  /** Leaves Full, so that the graph can be seen. */
  showGraph(): void;
  /** Done: keeps what is in the box and puts the keys away. */
  done(): void;
  /** A new address has been opened. */
  reset(): void;
}

export function createSheet({ session, app, panel, entry, keypad, topButtons, announce, forgetFit, redraw }: SheetOptions): Sheet {
  const box = entry.box;
  const heightNow = element('span', { class: 'visually-hidden', id: 'sheet-height' });
  const grab = button('', () => {
    if (isClickFromDrag) return;
    const height = nextHeight(session.screen.sheet);
    setHeight(height);
    announce(`Panel ${HEIGHT_NAMES[height]}.`);
  }, { class: 'grab', 'aria-label': 'Panel size', 'aria-describedby': 'sheet-height' });
  const grabRow = element('div', { class: 'sheet-grab' }, [grab, heightNow]);
  const peekBox = button('', () => {
    if (isTouchScreen()) typeInBox();
    else {
      raise();
      box.focus();
    }
  }, { class: 'peek-box' });
  const peekFacts = element('p', { class: 'peek-facts' });
  const peek = element('div', { class: 'sheet-peek' }, [peekBox, peekFacts]);
  /** As tall as Peek, so that its height follows the text size and the phone's bottom edge. */
  const probe = element('div', { class: 'sheet-probe', 'aria-hidden': 'true' });
  panel.prepend(grabRow, peek);
  panel.append(probe);
  if (isTouchScreen()) keypad.close();

  let heights: Heights = { peek: 0, half: 0, full: 0 };
  /** The graph's height with the sheet at Half. Kept while the phone's own keyboard makes the page short. */
  let halfGraphPx = 0;
  let drag: { readonly pointer: number; readonly startY: number; readonly startPx: number; moved: boolean; trail: { readonly y: number; readonly timeMs: number }[] } | null = null;
  let isClickFromDrag = false;
  let isChoosing = isChoosingLevel(session.state);
  let sliderNames: ReadonlySet<string> | null = null;
  /** True until the curves the page opened with have been seen. Another address opened later does not set it again. */
  let isOpening = true;
  /** What the screen was like when typing began, to go back to. */
  let beforeTyping: { readonly height: SheetHeight; readonly lines: readonly string[]; readonly sliders: ReadonlySet<string> } | null = null;

  const setHeight = (height: SheetHeight): void => {
    if (height === session.screen.sheet) return arrange();
    panel.style.removeProperty('--tail');
    session.setScreen({ sheet: height });
    arrange();
  };

  function arrange(): void {
    const layout = layoutFor({ widthPx: innerWidth, heightPx: innerHeight, textPx: parseFloat(getComputedStyle(document.documentElement).fontSize) || 16 });
    app.dataset['layout'] = layout;
    const { isTyping, sheet } = session.screen;
    if (!isTyping && beforeTyping !== null) {
      beforeTyping = null;
      keypad.close();
    }
    app.dataset['typing'] = !isTyping ? 'no' : keypad.usesPhoneKeyboard ? 'phone' : 'keys';
    // The phone's own keyboard covers the page without making it shorter.
    if (keypad.usesPhoneKeyboard && window.visualViewport !== null) app.style.setProperty('--visible-height', `${window.visualViewport.height}px`);
    else app.style.removeProperty('--visible-height');
    setText(heightNow, `Now ${HEIGHT_NAMES[sheet]}.`);
    if (drag?.moved === true) return;
    app.dataset['sheet'] = sheet;
    // Only a sheet at Small, and typing, show the top of the panel. Elsewhere it stays where it was scrolled to.
    if ((layout === 'sheet' && sheet === 'peek') || isTyping) panel.scrollTop = 0;
    if (layout !== 'sheet') return;
    heights = sheetHeights({ appPx: app.clientHeight, peekPx: probe.offsetHeight, stripPx: topButtons.offsetTop + topButtons.offsetHeight + STRIP_GAP_PX, isChoosing: isChoosingLevel(session.state) });
    app.style.setProperty('--sheet-px', `${heights[sheet]}px`);
    if (!keypad.usesPhoneKeyboard || halfGraphPx === 0) halfGraphPx = app.clientHeight - heights.half;
    // The graph gives way up to Half. Above that the sheet covers it.
    app.style.setProperty('--resting-px', `${Math.min(heights[sheet], heights.half)}px`);
  }

  // ---------- Dragging the grab bar ----------

  // The line of facts at Peek is part of the header too.
  for (const handle of [grab, peekFacts]) makeDraggable(handle);

  function makeDraggable(handle: HTMLElement): void {
    handle.addEventListener('pointerdown', (event) => {
      isClickFromDrag = false;
      if (!event.isPrimary || event.button !== 0) return;
      drag = { pointer: event.pointerId, startY: event.clientY, startPx: panel.offsetHeight, moved: false, trail: [{ y: event.clientY, timeMs: event.timeStamp }] };
      handle.setPointerCapture(event.pointerId);
    });
    handle.addEventListener('pointermove', (event) => {
      if (drag === null || event.pointerId !== drag.pointer) return;
      const upPx = drag.startY - event.clientY;
      if (!drag.moved && Math.abs(upPx) < DRAG_SLOP_PX) return;
      // Going down would leave a gap under the graph, so it is drawn once at its height for Peek.
      if (!drag.moved && upPx < 0) app.style.setProperty('--resting-px', `${heights.peek}px`);
      drag.moved = true;
      drag.trail = [...drag.trail.filter(({ timeMs }) => event.timeStamp - timeMs < SPEED_OVER_MS), { y: event.clientY, timeMs: event.timeStamp }];
      const heightPx = Math.max(heights.peek, Math.min(heights.full, drag.startPx + upPx));
      // Only the sheet moves. The graph is sized once, when the drag ends.
      app.style.setProperty('--sheet-px', `${heightPx}px`);
      app.dataset['sheet'] = heightPx > heights.peek + DRAG_SLOP_PX * 3 ? 'half' : 'peek';
    });
    handle.addEventListener('pointerup', (event) => {
      if (drag === null || event.pointerId !== drag.pointer) return;
      const { moved, trail, startY, startPx } = drag;
      drag = null;
      if (!moved) return;
      isClickFromDrag = true;
      const from = trail[0];
      const speed = from === undefined || event.timeStamp <= from.timeMs ? 0 : (from.y - event.clientY) / (event.timeStamp - from.timeMs);
      setHeight(heightAfterDrag(heights, startPx + startY - event.clientY, speed));
    });
    // A finger taken away leaves the sheet where it was.
    const abandon = (event: PointerEvent): void => {
      if (drag === null || event.pointerId !== drag.pointer) return;
      drag = null;
      arrange();
    };
    handle.addEventListener('pointercancel', abandon);
    handle.addEventListener('lostpointercapture', abandon);
  }

  // ---------- Typing ----------

  const raise = (): void => {
    // The panel's controls are out of sight while typing, so the keys are put away first.
    endTyping();
    if (session.screen.sheet === 'peek') setHeight('half');
    else arrange();
  };

  function typeInBox(): void {
    if (!isTouchScreen()) {
      raise();
      box.focus();
      return;
    }
    if (!session.screen.isTyping) {
      const { sheet } = session.screen;
      beforeTyping = { height: sheet, lines: session.state.lines, sliders: sliderNames ?? new Set() };
      panel.style.removeProperty('--tail');
      keypad.open(session.state.level);
      session.setScreen({ isTyping: true, sheet: sheet === 'peek' ? 'half' : sheet });
    }
    arrange();
    box.focus();
    if (entry.isOwnEquation()) box.select();
    // Where the page scrolls, the keys under the box may be off the screen.
    if (app.dataset['layout'] === 'page') entry.root.scrollIntoView({ block: 'start' });
  }

  function endTyping(): void {
    if (!session.screen.isTyping || beforeTyping === null) return;
    const { height, lines, sliders } = beforeTyping;
    beforeTyping = null;
    keypad.close();
    // A new slider, or a mistake to be read, must not be left out of sight.
    const newSliders = [...(sliderNames ?? [])].filter((name) => !sliders.has(name));
    const hasMoreToShow = newSliders.length > 0 || box.getAttribute('aria-invalid') === 'true';
    // The graph was small while typing, and what was typed is fitted to the graph there is now.
    if (lines !== session.state.lines) forgetFit();
    session.setScreen({ isTyping: false, sheet: height === 'peek' && hasMoreToShow ? 'half' : height });
    arrange();
    bringIntoSight(newSliders, 'at-top');
  }

  /**
   * Scrolls the panel to the first of these sliders: to its top, under the grab bar, or only as far as shows the whole
   * of it, so that as much as possible of what is above it stays to be read.
   */
  function bringIntoSight(names: readonly string[], place: 'at-top' | 'just-in-view'): void {
    const slider = [...panel.querySelectorAll('.slider')].find((found) => names.includes(found.querySelector('input[type="range"]')?.getAttribute('aria-label') ?? ''));
    if (slider === undefined) return;
    if (app.dataset['layout'] === 'page') return slider.scrollIntoView({ block: 'start' });
    const sliderBox = slider.getBoundingClientRect();
    const panelBox = panel.getBoundingClientRect();
    const toTopPx = panel.scrollTop + sliderBox.top - panelBox.top - grabRow.offsetHeight - 4;
    // Never so far that its top goes under the grab bar.
    const target = place === 'at-top' ? toTopPx : Math.max(0, Math.min(toTopPx, panel.scrollTop + sliderBox.bottom - panelBox.bottom + 4));
    // With little under the slider, room is added so that it can still come to the top.
    panel.style.setProperty('--tail', `${Math.max(0, target - (panel.scrollHeight - panel.clientHeight))}px`);
    panel.scrollTop = target;
  }

  /** A page opened with a slider shows it: a lesson that says "change k" must show k (spec 4.1). */
  function showOpeningSliders(names: ReadonlySet<string>): void {
    const layout = app.dataset['layout'];
    // From 900 px the panel is beside the graph, and a page that scrolls has no sheet.
    if (names.size === 0 || (layout !== 'sheet' && layout !== 'side')) return;
    // On its side the panel has no heights, but the state says Half all the same, for when the phone is turned.
    setHeight('half');
    // At Peek the list could not be measured, and a long equation makes it taller once it is fitted.
    fitMaths(panel);
    bringIntoSight([...names], 'just-in-view');
  }

  function done(): void {
    const hadKeyFocus = keypad.root.contains(document.activeElement);
    // The same as Enter on a keyboard.
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }));
    endTyping();
    if (document.activeElement === box) box.blur();
    // A keyboard or screen reader that pressed Done is not left nowhere.
    if (hadKeyFocus) (session.screen.sheet === 'peek' && app.dataset['layout'] === 'sheet' ? peekBox : box).focus();
  }

  box.addEventListener('click', () => {
    if (isTouchScreen() && !session.screen.isTyping) typeInBox();
  });
  // Shift and Tab from the box, with the sheet's other controls out of sight, would leave the focus nowhere.
  box.addEventListener('keydown', (event) => {
    if (event.key !== 'Tab' || !event.shiftKey || beforeTyping?.height !== 'peek' || app.dataset['layout'] !== 'sheet') return;
    event.preventDefault();
    box.blur();
    endTyping();
    (session.screen.sheet === 'peek' ? peekBox : grab).focus();
  });
  panel.addEventListener('focusout', () => {
    // Looked at once the focus has arrived: in between, as with Tab, nothing has it. A page of keys being redrawn
    // gives it to its new key.
    setTimeout(() => {
      const focused = document.activeElement;
      if (!entry.root.contains(focused) && !keypad.root.contains(focused)) endTyping();
    });
  });
  // Undo and the rest can be pressed without putting the keys away.
  topButtons.addEventListener('mousedown', (event) => {
    if (session.screen.isTyping) event.preventDefault();
  });

  const settle = (): void => {
    arrange();
    redraw();
  };
  addEventListener('resize', settle);
  window.visualViewport?.addEventListener('resize', settle);
  new ResizeObserver(settle).observe(probe);

  // ---------- What Peek says ----------

  /** The chosen equation, and as many of its facts as fit on two lines. */
  function showPeek({ state, typed, drawn, features, screen }: Snapshot): void {
    const line = state.selectedLine;
    const text = state.lines[line] ?? '';
    const read = typed[line];
    const prepared = drawn[line];
    const mistake = screen.unreadableLines.has(line) ? 'A line in this link could not be read.' : read?.status === 'problem' && text.trim() !== '' ? read.problem.message : null;
    const equation = mistake === null && prepared?.status === 'ready' ? equationOf(prepared.statement) : null;
    const signature = JSON.stringify([text, line, equation?.plain ?? null]);
    if (peekBox.getAttribute('data-shown') !== signature) {
      peekBox.setAttribute('data-shown', signature);
      if (equation !== null) {
        // Named by its own words, so what is seen is in the name.
        const typedOut = element('span', { class: 'typed-equation' }, [element('span', { class: 'visually-hidden' }, [equation.spoken]), element('span', { 'aria-hidden': 'true' }, [equation.plain.replaceAll('-', '\u2212')])]);
        typedOut.hidden = true;
        peekBox.replaceChildren(element('span', { class: 'visually-hidden' }, ['Change']), swatch(line, prepared), mathOfEquation(equation.math, equation.spoken), typedOut);
      } else {
        peekBox.replaceChildren(element('span', { class: text.trim() === '' ? 'quiet' : 'typed' }, [text.trim() === '' ? 'Type an equation' : text]));
      }
    }
    if (peek.offsetParent !== null) fitMaths(peek);
    const found = features.byLine[line];
    const rank = (kinds: readonly string[]): number => Math.min(...kinds.map((kind) => FACT_ORDER.findIndex((wanted) => wanted === kind)).filter((place) => place >= 0), FACT_ORDER.length);
    const facts = mistake !== null ? [mistake] : [...[...(found?.spots ?? [])].sort((a, b) => rank(a.kinds) - rank(b.kinds)).map((spot) => spot.full), ...(found?.asymptotes ?? []).map((asymptote) => asymptote.full)];
    const signed = facts.join(' \u00b7 ');
    if (peekFacts.getAttribute('data-shown') === signed) return;
    peekFacts.setAttribute('data-shown', signed);
    // Shown first: a hidden line has no height to measure.
    setHidden(peekFacts, facts.length === 0);
    // Each fact is kept together on a line, and none is cut off half way.
    peekFacts.replaceChildren(...facts.flatMap((fact, index) => [...(index === 0 ? [] : [' ']), element('span', { class: 'fact' }, [index < facts.length - 1 ? `${fact} \u00b7` : fact])]));
    while (peekFacts.childElementCount > 1 && peekFacts.scrollHeight > peekFacts.clientHeight + 1) {
      peekFacts.lastChild?.remove();
      peekFacts.lastChild?.remove();
      const last = peekFacts.lastElementChild;
      if (last !== null) setText(last, facts[peekFacts.childElementCount - 1] ?? '');
    }
  }

  function update(snapshot: Snapshot): void {
    keypad.setLevel(snapshot.state.level);
    const names = new Set(snapshot.drawn.flatMap((line) => (line.status === 'ready' ? line.parameters : [])));
    const hasNewSlider = sliderNames?.size === 0 && names.size > 0;
    sliderNames = names;
    const hasStartedChoosing = !isChoosing && isChoosingLevel(snapshot.state);
    isChoosing = isChoosingLevel(snapshot.state);
    if ((hasNewSlider || hasStartedChoosing) && !session.screen.isTyping) raise();
    if (isOpening) {
      isOpening = false;
      showOpeningSliders(names);
    }
    if (session.screen.sheet === 'peek' && app.dataset['layout'] === 'sheet') showPeek(snapshot);
  }

  function reset(): void {
    sliderNames = null;
    isChoosing = isChoosingLevel(session.state);
    setHeight(isChoosing ? 'half' : 'peek');
  }

  // Half at a first visit, where the choice of level is; a graph from a link is what was asked for, so Peek.
  reset();

  const graphHeightAtHalfPx = (): number | null => (app.dataset['layout'] === 'sheet' && app.dataset['typing'] === 'no' ? app.clientHeight - heights.half : null);

  const linkHeightPx = (graphHeightPx: number): number | null => {
    const layout = app.dataset['layout'];
    if (layout === 'wide') return null;
    return layout === 'sheet' && halfGraphPx > 0 ? halfGraphPx : graphHeightPx;
  };

  return { arrange, update, graphHeightAtHalfPx, linkHeightPx, typeInBox, focusBox: () => {
    raise();
    box.focus();
  }, raise, showGraph: () => {
    if (session.screen.sheet === 'full') setHeight('half');
  }, done, reset };
}
