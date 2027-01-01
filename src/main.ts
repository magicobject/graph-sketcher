// Puts the page together. The panel comes first in the page so that focus runs from the controls to the graph
// (spec 4.6, X10): box (and its keys), curves, then (from WP13) the tool tabs and the tool, the graph and its view buttons.
import { element } from './draw/element.ts';
import { createAnnouncer } from './ui/announce.ts';
import { coursesLink } from './ui/courses.ts';
import { createCurves } from './ui/curves.ts';
import { button, setHidden } from './ui/dom.ts';
import { createEntry, MOST_CHARACTERS } from './ui/entry.ts';
import { createFacts } from './ui/facts.ts';
import { createGraphView } from './ui/graph-view.ts';
import { createHelp } from './ui/help.ts';
import { createKeypad } from './ui/keypad.ts';
import { createLevels, isChoosingLevel } from './ui/levels.ts';
import { addressOf, createLinkWriter, openAddress } from './ui/link.ts';
import { createMenu } from './ui/menu.ts';
import { Model, type Snapshot } from './ui/model.ts';
import { createPointBox } from './ui/point.ts';
import { createPolarControls } from './ui/polar.ts';
import { createPrinting } from './ui/print.ts';
import { Session } from './ui/session.ts';
import { createSheet, isTouchScreen, type Sheet } from './ui/sheet.ts';
import { createSliders } from './ui/sliders.ts';

const ZOOM_STEP = 1.25;

const opened = openAddress(location.hash);
const session = new Session(opened.state);
if (opened.unreadableLines.size > 0) session.load(opened.state, opened.unreadableLines);
const linkWriter = createLinkWriter(session);
const announcer = createAnnouncer();

let isRenderWaiting = false;
const redraw = (): void => {
  if (isRenderWaiting) return;
  isRenderWaiting = true;
  requestAnimationFrame(() => {
    isRenderWaiting = false;
    render();
  });
};

const model = new Model(session, redraw);
const graph = createGraphView(session, model, redraw, (words) => announcer.say(words));
const help = createHelp();
const printing = createPrinting(() => model.snapshot());
const context = { session, model, fit: () => graph.fit() };
const entry = createEntry(context, (words) => announcer.say(words));
// The sheet is made last, when the page it arranges is there.
let sheet: Sheet | null = null;
const curves = createCurves(session, () => sheet?.focusBox(), () => sheet?.typeInBox());
const levels = createLevels(session, () => {
  // An example has been tapped: show its graph.
  sheet?.showGraph();
  // On a touch screen the box is left alone: the graph is what was asked for.
  if (!isTouchScreen()) sheet?.focusBox();
});
const keypad = createKeypad({
  box: entry.box, boxRow: entry.boxRow, isOwnEquation: () => entry.isOwnEquation(), onDone: () => sheet?.done(),
  mostCharacters: MOST_CHARACTERS, onTooLong: () => entry.sayTooLong(),
  onSwap: () => {
    sheet?.arrange();
    // Focused afresh, so that the phone shows or hides its own keyboard.
    entry.box.blur();
    entry.box.focus();
  },
});
const sliders = createSliders(session);
const point = createPointBox(session);
const polar = createPolarControls(session);
const facts = createFacts();

// ---------- The buttons on the graph ----------

const angleButtons = (['degrees', 'radians'] as const).map((unit) => button(unit === 'degrees' ? 'Degrees' : 'Radians', () => {
  session.closeGroup();
  session.dispatch({ kind: 'set-angle-unit', unit });
}, { 'data-unit': unit }));
const angleSwitch = element('div', { class: 'segmented angle-switch', role: 'group', 'aria-label': 'Angle unit' }, angleButtons);

const undoButton = button('Undo', () => session.undo());
const redoButton = button('Redo', () => session.redo(), { class: 'wide-only' });

const share = async (): Promise<void> => {
  linkWriter.flush();
  const address = addressOf(model.forLink(session.state));
  try {
    if (matchMedia('(pointer: coarse)').matches && typeof navigator.share === 'function') {
      await navigator.share({ title: 'Graph sketcher', url: address });
      return;
    }
    await navigator.clipboard.writeText(address);
    announcer.say('Link copied.');
    showToast('Link copied. Anyone who opens it sees this graph.');
  } catch (error) {
    // Closing the share sheet is not a failure.
    if (error instanceof DOMException && error.name === 'AbortError') return;
    showToast('Copy the address of this page to share this graph.');
  }
};

const toast = element('p', { class: 'toast card', 'aria-hidden': 'true' });
toast.hidden = true;
let toastTimer: ReturnType<typeof setTimeout> | null = null;
function showToast(words: string): void {
  toast.textContent = words;
  toast.hidden = false;
  announcer.say(words);
  if (toastTimer !== null) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (toast.hidden = true), 4000);
}

const menu = createMenu([
  { name: 'Redo', run: () => session.redo(), isNarrowOnly: true },
  { name: 'Zoom in', run: () => graph.zoom(ZOOM_STEP), isNarrowOnly: true },
  { name: 'Zoom out', run: () => graph.zoom(1 / ZOOM_STEP), isNarrowOnly: true },
  {
    name: 'Level',
    run: () => {
      sheet?.raise();
      levels.open();
    },
    isNarrowOnly: true,
  },
  { name: 'Share', run: () => void share() },
  { name: 'Print', run: () => printing.print('graph') },
  { name: 'Print blank axes', run: () => printing.print('blank') },
  { name: 'Help', run: () => help.open() },
  { link: coursesLink() },
]);

const zoomOutButton = button('\u2212', () => graph.zoom(1 / ZOOM_STEP), { class: 'wide-only', 'aria-label': 'Zoom out' });
const zoomInButton = button('+', () => graph.zoom(ZOOM_STEP), { class: 'wide-only', 'aria-label': 'Zoom in' });
const fitButton = button('Fit', () => graph.fit());
const sketchSwitch = button('Sketch style', () => {
  session.closeGroup();
  session.dispatch({ kind: 'set-sketch-style', isOn: !session.state.sketchStyle });
}, { role: 'switch', 'aria-checked': 'false' });

// Beside the buttons where there is room, and just above Key features on a narrow screen, where it would hide the curve.
const unlabelledNote = (className: string): HTMLElement => element('p', { class: `unlabelled ${className}` }, ['Some points are not labelled. Tap a dot to see what it is, or zoom in.']);
const unlabelledNotes = [unlabelledNote('card wide-only'), unlabelledNote('narrow-only')] as const;

// One row that wraps, so that no button ever covers another (spec 4.6, X8).
graph.topRight.append(angleSwitch, undoButton, redoButton, menu.root);
graph.bottomRight.append(unlabelledNotes[0], zoomOutButton, zoomInButton, fitButton, sketchSwitch);
graph.root.append(toast);

// ---------- The page ----------

const panel = element('div', { class: 'panel' }, [
  element('header', { class: 'panel-header' }, [element('h1', { class: 'app-name' }, ['Graph sketcher']), levels.toggle]),
  entry.root,
  keypad.root,
  curves.root,
  // WP13: the "Tools" tabs go here, straight under "Add a curve", and the panel of the tool in use after the level
  // choice. In release 1 only Explore exists, so no tabs.
  levels.root,
  sliders.root,
  point.root,
  polar.root,
  unlabelledNotes[1],
  facts.root,
]);

const app = element('main', { class: 'app' }, [panel, graph.root]);
document.body.append(app, announcer.root, help.root, printing.root);
sheet = createSheet({
  session, app, panel, entry, keypad, topButtons: graph.topRight, announce: (words) => announcer.say(words), redraw,
  forgetFit: () => model.forgetFit(),
});

// ---------- Drawing ----------

// The first drawing comes from the size observer below, once the graph's size is known.
let isFirstRender = true;
for (const note of unlabelledNotes) note.hidden = true;

/** False while the graph has no size yet. */
function measureGraph(): boolean {
  const widthPx = graph.root.clientWidth;
  const heightPx = graph.root.clientHeight;
  if (widthPx === 0 || heightPx === 0) return false;
  model.setSize({ widthPx, heightPx }, sheet?.graphHeightAtHalfPx() ?? heightPx, sheet === null ? null : sheet.linkHeightPx(heightPx));
  return true;
}

function render(): void {
  // While there are examples to choose from, a narrow screen gives them some of the graph's room. The arrangement
  // comes first, so that a new curve is fitted to the height the graph will have.
  app.classList.toggle('choosing-level', isChoosingLevel(session.state));
  sheet?.arrange();
  measureGraph();
  const snapshot: Snapshot = model.snapshot();
  const { state, drawn, screen } = snapshot;
  const hasTrig = drawn.some((line) => line.status === 'ready' && line.hasSettableTrig);
  setHidden(angleSwitch, !hasTrig);
  for (const choice of angleButtons) choice.setAttribute('aria-pressed', String(choice.getAttribute('data-unit') === state.angleUnit));
  undoButton.disabled = !snapshot.canUndo;
  redoButton.disabled = !snapshot.canRedo;
  sketchSwitch.setAttribute('aria-checked', String(state.sketchStyle));
  entry.update(snapshot);
  curves.update(snapshot);
  levels.update(snapshot);
  sliders.update(snapshot);
  point.update(snapshot);
  polar.update(snapshot);
  graph.render(snapshot);
  if (screen.dragging === 'nothing' && unlabelledNotes[0].hidden === graph.hasUnlabelledPoints()) {
    for (const note of unlabelledNotes) setHidden(note, !graph.hasUnlabelledPoints());
    // The note takes room on the graph, so the labels are placed again.
    redraw();
  }
  facts.update(snapshot);
  sheet?.update(snapshot);
  if (screen.dragging === 'nothing' && screen.playAngle === null) {
    // Nothing is announced about the graph that was there when the page opened.
    if (!isFirstRender) announcer.saySettled(graph.words());
    isFirstRender = false;
  }
}

const writeLink = (): void => linkWriter.write(model.forLink(session.state));

session.subscribe(() => {
  writeLink();
  redraw();
});

// The buttons too: they grow with the text, and the labels must then be measured and placed again.
const sizes = new ResizeObserver(() => {
  if (!measureGraph()) return;
  redraw();
  // A phone turned on its side shows a chosen window at another size, and the address follows.
  writeLink();
});
sizes.observe(graph.root);
sizes.observe(graph.topRight);
sizes.observe(graph.bottomRight);

addEventListener('hashchange', () => {
  const next = openAddress(location.hash);
  model.forgetFit();
  linkWriter.forget(next.state);
  session.load(next.state, next.unreadableLines);
  linkWriter.forget(next.state);
  sheet?.reset();
});

// ---------- Keys from anywhere (spec 3, C1 and C2) ----------

const isTypingIn = (target: EventTarget | null): boolean =>
  target instanceof HTMLTextAreaElement || (target instanceof HTMLInputElement && target.type !== 'checkbox' && target.type !== 'range');

document.addEventListener('keydown', (event) => {
  const key = event.key.toLowerCase();
  if ((event.ctrlKey || event.metaKey) && !event.altKey && (key === 'z' || key === 'y')) {
    event.preventDefault();
    session.closeGroup();
    if (key === 'y' || event.shiftKey) session.redo();
    else session.undo();
    return;
  }
  if (event.ctrlKey || event.metaKey || event.altKey || isTypingIn(event.target) || help.root.open || !help.usesSingleKeys) return;
  if (event.key === '/') {
    event.preventDefault();
    sheet?.typeInBox();
  } else if (event.key === '?') {
    event.preventDefault();
    help.open();
  }
});

