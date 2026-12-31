// Puts the page together. The panel comes first in the page so that focus runs from the controls to the graph
// (spec 4.6, X10): box, curves, then (from WP13) the tool tabs and the tool, the graph and its view buttons.
import { element } from './draw/element.ts';
import { createAnnouncer } from './ui/announce.ts';
import { createCurves } from './ui/curves.ts';
import { button, setHidden } from './ui/dom.ts';
import { createEntry } from './ui/entry.ts';
import { createFacts } from './ui/facts.ts';
import { createGraphView } from './ui/graph-view.ts';
import { createHelp } from './ui/help.ts';
import { createLevels } from './ui/levels.ts';
import { addressOf, createLinkWriter, openAddress } from './ui/link.ts';
import { createMenu } from './ui/menu.ts';
import { Model, type Snapshot } from './ui/model.ts';
import { createPointBox } from './ui/point.ts';
import { createPolarControls } from './ui/polar.ts';
import { createPrinting } from './ui/print.ts';
import { Session } from './ui/session.ts';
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
const focusBox = (): void => entry.box.focus();
const curves = createCurves(session, focusBox);
const levels = createLevels(session, () => announcer.say(graph.words()));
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
  const address = addressOf(session.state);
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
  { name: 'Level', run: () => levels.open(), isNarrowOnly: true },
  { name: 'Share', run: () => void share() },
  { name: 'Print', run: () => printing.print('graph') },
  { name: 'Print blank axes', run: () => printing.print('blank') },
  { name: 'Keys and commands', run: () => help.open() },
]);

const zoomOutButton = button('\u2212', () => graph.zoom(1 / ZOOM_STEP), { class: 'wide-only', 'aria-label': 'Zoom out' });
const zoomInButton = button('+', () => graph.zoom(ZOOM_STEP), { class: 'wide-only', 'aria-label': 'Zoom in' });
const fitButton = button('Fit', () => graph.fit());
const sketchSwitch = button('Sketch style', () => {
  session.closeGroup();
  session.dispatch({ kind: 'set-sketch-style', isOn: !session.state.sketchStyle });
}, { role: 'switch', 'aria-checked': 'false' });

graph.topLeft.append(angleSwitch);
graph.topRight.append(undoButton, redoButton, menu.root);
graph.bottomRight.append(zoomOutButton, zoomInButton, fitButton, sketchSwitch);
graph.root.append(toast);

// ---------- The page ----------

const panel = element('div', { class: 'panel' }, [
  element('header', { class: 'panel-header' }, [element('h1', { class: 'app-name' }, ['Graph sketcher']), levels.toggle]),
  entry.root,
  curves.root,
  levels.root,
  sliders.root,
  point.root,
  polar.root,
  // WP13: the "Tools" tabs and the panel of the tool in use go here. In release 1 only Explore exists, so no tabs.
  facts.root,
]);

// WP14: on a narrow screen the sheet takes the panel's parts and the keypad opens with the box. Mount them here,
// from ui/sheet.ts and ui/keypad.ts; `entry.box` is the box the keypad types into.
document.body.append(element('main', { class: 'app' }, [panel, graph.root]), announcer.root, help.root, printing.root);

// ---------- Drawing ----------

// The first drawing comes from the size observer below, once the graph's size is known.
let isFirstRender = true;

function render(): void {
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
  facts.update(snapshot);
  if (screen.dragging === 'nothing' && screen.playAngle === null) {
    // Nothing is announced about the graph that was there when the page opened.
    if (!isFirstRender) announcer.saySettled(graph.words());
    isFirstRender = false;
  }
}

session.subscribe(() => {
  linkWriter.write(session.state);
  redraw();
});

new ResizeObserver(() => {
  const widthPx = graph.root.clientWidth;
  const heightPx = graph.root.clientHeight;
  if (widthPx === 0 || heightPx === 0) return;
  model.setSize({ widthPx, heightPx });
  redraw();
}).observe(graph.root);

addEventListener('hashchange', () => {
  const next = openAddress(location.hash);
  model.forgetFit();
  linkWriter.forget(next.state);
  session.load(next.state, next.unreadableLines);
  linkWriter.forget(next.state);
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
    focusBox();
  } else if (event.key === '?') {
    event.preventDefault();
    help.open();
  }
});

