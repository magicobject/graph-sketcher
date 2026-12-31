// What the screen shows, worked out from the state: the curves ready to draw, the window, and the features. Each is
// kept until something it depends on changes, and the features, which can be slow, follow a moment later.
import { findFeatures } from '../core/analyse.ts';
import { fitWindow } from '../core/view.ts';
import type { AppState, Point, Viewport } from '../core/types.ts';
import { findAllFeatures, NO_FEATURES, type FeatureSet } from '../draw/features.ts';
import { fittedView, resized, viewOfWindow, type Size } from '../draw/fit.ts';
import { prepareLines, type PreparedLine } from '../draw/prepare.ts';
import { fittedClearOfButtons } from '../draw/strips.ts';
import type { ScreenState, Session } from './session.ts';

/** Features may follow the curve by up to 100 milliseconds (spec 4.8). */
const FEATURE_DELAY_MS = 60;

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
  readonly canUndo: boolean;
  readonly canRedo: boolean;
}

interface Found { readonly key: string; readonly curvesKey: string; readonly features: FeatureSet }

export class Model {
  readonly #session: Session;
  readonly #redraw: () => void;
  #size: Size = { widthPx: 600, heightPx: 400 };
  #drawnTexts: readonly string[] = [];
  #prepared: { key: string; typed: readonly PreparedLine[]; drawn: readonly PreparedLine[] } | null = null;
  #fit: { key: string; view: Viewport } | null = null;
  #found: Found | null = null;
  #timer: ReturnType<typeof setTimeout> | null = null;
  #wanted: { key: string; curvesKey: string; find: () => FeatureSet } | null = null;
  #areFeaturesNew = false;
  #view: Viewport | null = null;

  constructor(session: Session, redraw: () => void) {
    this.#session = session;
    this.#redraw = redraw;
  }

  get view(): Viewport {
    return this.#view ?? { left: -10, right: 10, bottom: -10, top: 10, ...this.#size };
  }

  setSize(size: Size): void {
    this.#size = size;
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
    const previous = this.#drawnTexts.length === lines.length ? this.#drawnTexts : [];
    this.#drawnTexts = lines.map((line, index) => (typed[index]?.status === 'problem' ? (previous[index] ?? '') : line));
    const isSame = this.#drawnTexts.every((text, index) => text === lines[index]);
    const drawn = isSame ? typed : prepareLines(this.#drawnTexts, angleUnit, parameters);
    this.#prepared = { key, typed, drawn };
    return this.#prepared;
  }

  /** The window the student chose, or the one that fits the curves. A slider does not move it: that would hide what it does. */
  #viewFor(drawn: readonly PreparedLine[], curvesKey: string): Viewport {
    const { window: chosen, parameters, angleUnit } = this.#session.state;
    if (chosen !== null) return viewOfWindow(chosen, drawn, this.#size);
    if (this.#fit?.key !== curvesKey) this.#fit = { key: curvesKey, view: fittedClearOfButtons(this.#size, (clear) => fittedView(drawn, parameters, angleUnit, clear)) };
    const { view } = this.#fit;
    if (view.widthPx === this.#size.widthPx && view.heightPx === this.#size.heightPx) return view;
    this.#fit = { key: curvesKey, view: resized(view, this.#size) };
    return this.#fit.view;
  }

  #featuresFor(drawn: readonly PreparedLine[], curvesKey: string, view: Viewport): FeatureSet {
    const { parameters } = this.#session.state;
    const key = JSON.stringify([curvesKey, parameters, view.left, view.right]);
    if (this.#found?.key === key) return this.#found.features;
    const find = (): FeatureSet => findAllFeatures(drawn, parameters, view);
    if (this.#found === null) {
      this.#found = { key, curvesKey, features: find() };
      this.#areFeaturesNew = true;
      return this.#found.features;
    }
    const isDragging = ['view', 'pinch'].includes(this.#session.screen.dragging);
    // They are not worked out again during a drag of the view, only when it ends (spec 4.8).
    if (!isDragging && this.#wanted?.key !== key) {
      // Typing waits for a pause; a moving slider is followed as it goes.
      if (this.#timer !== null && this.#wanted?.curvesKey !== curvesKey) {
        clearTimeout(this.#timer);
        this.#timer = null;
      }
      this.#wanted = { key, curvesKey, find };
      this.#timer ??= setTimeout(() => {
        this.#timer = null;
        const wanted = this.#wanted;
        if (wanted === null) return;
        this.#found = { key: wanted.key, curvesKey: wanted.curvesKey, features: wanted.find() };
        this.#areFeaturesNew = true;
        this.#redraw();
      }, FEATURE_DELAY_MS);
    }
    return this.#found.curvesKey === curvesKey ? this.#found.features : NO_FEATURES;
  }

  snapshot(): Snapshot {
    const { typed, drawn } = this.#prepare();
    const curvesKey = JSON.stringify([this.#drawnTexts, this.#session.state.angleUnit]);
    const view = this.#viewFor(drawn, curvesKey);
    this.#view = view;
    const features = this.#featuresFor(drawn, curvesKey, view);
    const areFeaturesNew = this.#areFeaturesNew;
    this.#areFeaturesNew = false;
    return {
      state: this.#session.state, screen: this.#session.screen, typed, drawn, view, features, areFeaturesNew,
      canUndo: this.#session.canUndo, canRedo: this.#session.canRedo,
    };
  }

  /** "window -5 to 5": that x range, with y fitted to what happens inside it (spec 2.10). */
  windowFor(left: number, right: number): NonNullable<AppState['window']> {
    const { parameters } = this.#session.state;
    const range = { from: left, to: right, includesFrom: true, includesTo: true };
    const points = this.#prepare().drawn.flatMap((line): readonly Point[] => {
      if (line.status !== 'ready' || line.drawable.kind !== 'cartesian') return [];
      return findFeatures(line.drawable.expr, parameters, range).features.flatMap((feature): readonly Point[] => {
        if (feature.kind === 'root') return [{ x: feature.x, y: 0 }];
        if (feature.kind === 'y-intercept') return [{ x: 0, y: feature.y }];
        return feature.kind === 'turning-point' || feature.kind === 'inflection' || feature.kind === 'corner' || feature.kind === 'hole' ? [{ x: feature.x, y: feature.y }] : [];
      });
    });
    const { bottom, top } = fitWindow(points, 10, this.#size.widthPx, this.#size.heightPx, false);
    return { left, right, bottom, top };
  }
}
