// What the screen shows, worked out from the state: the curves ready to draw, the window, and the features. Each is
// kept until something it depends on changes, and the features, which can be slow, follow a moment later.
import { compile } from '../core/evaluate.ts';
import { fitWindow } from '../core/view.ts';
import type { AppState, Point, Viewport } from '../core/types.ts';
import { NO_FEATURES, searchForFeatures, type FeatureSearch, type FeatureSet } from '../draw/features.ts';
import { fittedView, resized, viewOfWindow, type Size } from '../draw/fit.ts';
import { prepareLines, type PreparedLine } from '../draw/prepare.ts';
import { scan } from '../draw/scan.ts';
import { fittedClearOfButtons } from '../draw/strips.ts';
import type { ScreenState, Session } from './session.ts';

/** Features may follow the curve by up to 100 milliseconds (spec 4.8). */
const FEATURE_DELAY_MS = 60;
/** Work that would be felt waits until the student has really stopped, and work that would freeze the page is not begun. */
const FELT_MS = 50;
const REAL_PAUSE_MS = 400;
const LONGEST_JOB_MS = 250;
/** After this long in all, what has not been found is said to be missing. */
const TIME_BUDGET_MS = 1500;
/** Marks for the last value of a slider may stay this long before they would look wrong. */
const STALE_MS = 150;

export interface Snapshot {
  readonly state: AppState;
  readonly screen: ScreenState;
  /** Each line as it is typed now, mistakes included. */
  readonly typed: readonly PreparedLine[];
  /** What is drawn: a line with a mistake keeps its last good graph. */
  readonly drawn: readonly PreparedLine[];
  readonly view: Viewport;
  readonly features: FeatureSet;
  /** True the first time new features are shown. */
  readonly areFeaturesNew: boolean;
  /** True while they are still being looked for. */
  readonly areFeaturesPending: boolean;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
}

interface Found { readonly key: string; readonly curvesKey: string; readonly parametersKey: string; readonly features: FeatureSet }

/** A search for features, done one job at a time so that nothing else waits for it. */
interface Search extends Omit<Found, 'features'> {
  readonly begin: () => FeatureSearch;
  readonly askedMs: number;
  startedMs: number | null;
  underWay: FeatureSearch | null;
  nextJob: number;
  spentMs: number;
}

export class Model {
  readonly #session: Session;
  readonly #redraw: () => void;
  #size: Size = { widthPx: 600, heightPx: 400 };
  /** The size curves are fitted to: the graph's, or what it will be at Half. */
  #fitSize: Size = this.#size;
  /**
   * The size a window in the address is meant for: a phone's graph at Half, whatever height it has just now. Null on a
   * wide screen, where a window is read and written at the graph's own size.
   */
  #linkSize: Size | null = null;
  #isMeasured = false;
  /** The address whose window is `#linkWindow`. */
  #windowLoadCount = 0;
  /** The window that came with the address, if it did. */
  #linkWindow: AppState['window'];
  #typedTexts: readonly string[] = [];
  #drawnTexts: readonly string[] = [];
  #loadCount = 0;
  /** The size of the graph when each chosen window was first shown. */
  readonly #sizeOfWindow = new WeakMap<object, Size>();
  #prepared: { key: string; typed: readonly PreparedLine[]; drawn: readonly PreparedLine[] } | null = null;
  #fit: { key: string; view: Viewport } | null = null;
  #found: Found | null = null;
  #timer: ReturnType<typeof setTimeout> | null = null;
  #search: Search | null = null;
  #staleSinceMs: number | null = null;
  #areFeaturesNew = false;
  #view: Viewport | null = null;

  constructor(session: Session, redraw: () => void) {
    this.#session = session;
    this.#redraw = redraw;
    this.#linkWindow = session.state.window;
  }

  get view(): Viewport {
    return this.#view ?? { left: -10, right: 10, bottom: -10, top: 10, ...this.#size };
  }

  /**
   * On a phone the graph is taller than usual while the panel is at Peek. A fit made for that height would be cut off
   * when the panel is raised, so it is made for the height at Half, and Peek shows more round it.
   */
  setSize(size: Size, fitHeightPx: number = size.heightPx, linkHeightPx: number | null = null): void {
    this.#isMeasured = true;
    this.#linkSize = linkHeightPx === null ? null : { widthPx: size.widthPx, heightPx: linkHeightPx };
    this.#size = size;
    this.#fitSize = { widthPx: size.widthPx, heightPx: Math.min(size.heightPx, fitHeightPx) };
  }

  /** The size of the graph when this window was first shown, which gives it its scale. */
  #sizeOf(chosen: NonNullable<AppState['window']>): Size {
    if (this.#windowLoadCount !== this.#session.loadCount) {
      this.#windowLoadCount = this.#session.loadCount;
      this.#linkWindow = this.#session.state.window;
    }
    const size = this.#sizeOfWindow.get(chosen) ?? (chosen === this.#linkWindow ? this.#linkSize ?? this.#size : this.#size);
    this.#sizeOfWindow.set(chosen, size);
    return size;
  }

  /**
   * The state as the address should hold it. A window chosen on a phone's graph at one height is written as the same
   * scale and centre at Half, which is how it will be read.
   */
  forLink(state: AppState): AppState {
    const linkSize = this.#linkSize;
    if (state.window === null || linkSize === null || !this.#isMeasured) return state;
    const size = this.#sizeOf(state.window);
    if (size.widthPx === linkSize.widthPx && size.heightPx === linkSize.heightPx) return state;
    const { left, right, bottom, top } = resized(viewOfWindow(state.window, this.#prepare().drawn, size), linkSize);
    return { ...state, window: { left, right, bottom, top } };
  }

  /** Forget the fitted window, so that the curves are fitted again. */
  forgetFit(): void {
    this.#fit = null;
  }

  #prepare(): { typed: readonly PreparedLine[]; drawn: readonly PreparedLine[] } {
    const { lines, angleUnit, parameters } = this.#session.state;
    const key = JSON.stringify([lines, angleUnit, parameters]);
    if (this.#prepared?.key === key) return this.#prepared;
    const typed = prepareLines(lines, angleUnit, parameters);
    // A new address has nothing to do with the curves that were here before.
    const isNewAddress = this.#loadCount !== this.#session.loadCount;
    this.#loadCount = this.#session.loadCount;
    const isSameList = this.#typedTexts.length === lines.length;
    const lastGood = (line: string, index: number): string => (isNewAddress ? '' : this.#drawnTexts[isSameList ? index : this.#typedTexts.indexOf(line)] ?? '');
    this.#drawnTexts = lines.map((line, index) => (typed[index]?.status === 'problem' ? lastGood(line, index) : line));
    this.#typedTexts = lines;
    const isSame = this.#drawnTexts.every((text, index) => text === lines[index]);
    const drawn = isSame ? typed : prepareLines(this.#drawnTexts, angleUnit, parameters);
    this.#prepared = { key, typed, drawn };
    return this.#prepared;
  }

  /** The window the student chose, or the one that fits the curves. A slider does not move it: that would hide what it does. */
  #viewFor(drawn: readonly PreparedLine[], curvesKey: string): Viewport {
    const { window: chosen, parameters, angleUnit } = this.#session.state;
    if (chosen !== null) {
      // At another size it keeps its scale and its centre too (spec 4.1).
      const size = this.#sizeOf(chosen);
      const view = viewOfWindow(chosen, drawn, size);
      return size.widthPx === this.#size.widthPx && size.heightPx === this.#size.heightPx ? view : resized(view, this.#size);
    }
    if (this.#fit?.key !== curvesKey) this.#fit = { key: curvesKey, view: fittedClearOfButtons(this.#fitSize, (clear) => fittedView(drawn, parameters, angleUnit, clear)) };
    // Always resized from the fit as it was made, so that changing height and back does not move it at all.
    const { view } = this.#fit;
    return view.widthPx === this.#size.widthPx && view.heightPx === this.#size.heightPx ? view : resized(view, this.#size);
  }

  #featuresFor(drawn: readonly PreparedLine[], curvesKey: string, view: Viewport): { readonly features: FeatureSet; readonly isPending: boolean } {
    const { parameters } = this.#session.state;
    const parametersKey = JSON.stringify(parameters);
    const key = JSON.stringify([curvesKey, parametersKey, view.left, view.right]);
    if (this.#found?.key === key) {
      this.#stopSearch();
      return { features: this.#found.features, isPending: false };
    }
    // They are not looked for during a drag of the view, only when it ends (spec 4.8).
    if (['view', 'pinch'].includes(this.#session.screen.dragging)) this.#stopSearch();
    else if (this.#search?.key !== key) this.#ask({ key, curvesKey, parametersKey, begin: () => searchForFeatures(drawn, parameters, view) });
    if (this.#found?.curvesKey !== curvesKey) return { features: NO_FEATURES, isPending: true };
    if (this.#found.parametersKey === parametersKey) return { features: this.#found.features, isPending: true };
    // The curve has moved from under its dots. They may follow it a moment late, but not stay behind.
    this.#staleSinceMs ??= performance.now();
    return { features: this.#isStale() ? NO_FEATURES : this.#found.features, isPending: true };
  }

  #isStale(): boolean {
    return this.#staleSinceMs !== null && performance.now() - this.#staleSinceMs > STALE_MS;
  }

  #stopSearch(): void {
    if (this.#timer !== null) clearTimeout(this.#timer);
    this.#timer = null;
    this.#search = null;
  }

  #ask(wanted: Pick<Search, 'key' | 'curvesKey' | 'parametersKey' | 'begin'>): void {
    const running = this.#search;
    const nowMs = performance.now();
    const search: Search = { ...wanted, askedMs: nowMs, startedMs: null, underWay: null, nextJob: 0, spentMs: 0 };
    if (running?.curvesKey === wanted.curvesKey) {
      // A moving slider is followed as it goes: a search just begun may finish, and one not begun keeps its place.
      if (running.startedMs !== null && nowMs - running.startedMs < STALE_MS) return;
      if (running.startedMs === null) {
        this.#search = search;
        return;
      }
    }
    this.#stopSearch();
    this.#search = search;
    this.#timer = setTimeout(() => this.#work(), this.#found === null ? 0 : FEATURE_DELAY_MS);
  }

  /** Does one job, and comes back for the next when everything else has had its turn. */
  #work(): void {
    this.#timer = null;
    const search = this.#search;
    if (search === null) return;
    search.startedMs ??= performance.now();
    search.underWay ??= search.begin();
    const { jobs } = search.underWay;
    const isLeftOut = (index: number): boolean => search.spentMs > TIME_BUDGET_MS || (jobs[index]?.expectedMs ?? 0) > LONGEST_JOB_MS;
    while (search.nextJob < jobs.length && isLeftOut(search.nextJob)) search.nextJob += 1;
    const job = jobs[search.nextJob];
    if (job === undefined) return this.#finish(search, search.underWay);
    const pauseMs = job.expectedMs > FELT_MS ? search.askedMs + REAL_PAUSE_MS - performance.now() : 0;
    if (pauseMs <= 0) {
      const beganMs = performance.now();
      job.run();
      search.spentMs += performance.now() - beganMs;
      search.nextJob += 1;
      if (search.nextJob >= jobs.length) return this.#finish(search, search.underWay);
    }
    if (this.#isStale()) this.#redraw();
    this.#timer = setTimeout(() => this.#work(), Math.max(0, pauseMs));
  }

  #finish({ key, curvesKey, parametersKey }: Search, done: FeatureSearch): void {
    this.#found = { key, curvesKey, parametersKey, features: done.result() };
    this.#search = null;
    this.#staleSinceMs = null;
    this.#areFeaturesNew = true;
    this.#redraw();
  }

  snapshot(): Snapshot {
    const { typed, drawn } = this.#prepare();
    const curvesKey = JSON.stringify([this.#drawnTexts, this.#session.state.angleUnit]);
    const view = this.#viewFor(drawn, curvesKey);
    this.#view = view;
    if (this.#session.state.window === null) this.#session.noteFittedWindow(view);
    const { features, isPending } = this.#featuresFor(drawn, curvesKey, view);
    const areFeaturesNew = this.#areFeaturesNew;
    this.#areFeaturesNew = false;
    return {
      state: this.#session.state, screen: this.#session.screen, typed, drawn, view, features, areFeaturesNew, areFeaturesPending: isPending,
      canUndo: this.#session.canUndo, canRedo: this.#session.canRedo,
    };
  }

  /** "window -5 to 5": that x range, with y fitted to what happens inside it (spec 2.10). */
  windowFor(left: number, right: number): NonNullable<AppState['window']> {
    const { parameters } = this.#session.state;
    const points = this.#prepare().drawn.flatMap((line): readonly Point[] => {
      if (line.status !== 'ready' || line.drawable.kind !== 'cartesian') return [];
      const height = compile(line.drawable.expr, 'x', parameters);
      const intercept = left <= 0 && right >= 0 && Number.isFinite(height(0)) ? [{ x: 0, y: height(0) }] : [];
      return [...scan(height, left, right).places, ...intercept];
    });
    const { bottom, top } = fitWindow(points, 10, this.#size.widthPx, this.#size.heightPx, false);
    return { left, right, bottom, top };
  }
}
