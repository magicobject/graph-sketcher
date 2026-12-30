// Adaptive Gauss-Kronrod (7, 15) quadrature with the error estimate of QUADPACK (spec 2.8).
import type { RealFunction } from './types.ts';

export interface Piece {
  readonly from: number;
  readonly to: number;
  readonly integral: number;
  /** The integral of the size of the function: what the errors are judged against. */
  readonly absoluteIntegral: number;
  readonly error: number;
}

/** Where on -1 to 1 the function is looked at (both signs), and the weight of each place. Every second one is a Gauss place. */
const NODES = [0.991455371120812639, 0.949107912342758525, 0.864864423359769073, 0.741531185599394440, 0.586087235467691130, 0.405845151377397167, 0.207784955007898468];
const KRONROD_WEIGHTS = [0.022935322010529225, 0.063092092629978553, 0.104790010322250184, 0.140653259715525919, 0.169004726639267903, 0.190350578064785410, 0.204432940075298892];
const KRONROD_CENTRE_WEIGHT = 0.209482141084727828;
const GAUSS_WEIGHTS = [0.129484966168869693, 0.279705391489276668, 0.381830050505118945];
const GAUSS_CENTRE_WEIGHT = 0.417959183673469388;

/** A piece where the function has no value somewhere has an integral of NaN. */
export function measure(f: RealFunction, from: number, to: number): Piece {
  const centre = (from + to) / 2;
  const half = (to - from) / 2;
  const centreValue = f(centre);
  const valuesBefore = NODES.map((node) => f(centre - half * node));
  const valuesAfter = NODES.map((node) => f(centre + half * node));
  let kronrod = KRONROD_CENTRE_WEIGHT * centreValue;
  let gauss = GAUSS_CENTRE_WEIGHT * centreValue;
  let absolute = KRONROD_CENTRE_WEIGHT * Math.abs(centreValue);
  for (let index = 0; index < NODES.length; index += 1) {
    const before = valuesBefore[index] ?? NaN;
    const after = valuesAfter[index] ?? NaN;
    const weight = KRONROD_WEIGHTS[index] ?? 0;
    kronrod += weight * (before + after);
    absolute += weight * (Math.abs(before) + Math.abs(after));
    if (index % 2 === 1) gauss += (GAUSS_WEIGHTS[(index - 1) / 2] ?? 0) * (before + after);
  }
  const mean = kronrod / 2;
  let spread = KRONROD_CENTRE_WEIGHT * Math.abs(centreValue - mean);
  for (let index = 0; index < NODES.length; index += 1) {
    spread += (KRONROD_WEIGHTS[index] ?? 0) * (Math.abs((valuesBefore[index] ?? NaN) - mean) + Math.abs((valuesAfter[index] ?? NaN) - mean));
  }
  const absoluteIntegral = absolute * half;
  const variation = spread * half;
  let error = Math.abs((kronrod - gauss) * half);
  if (variation !== 0 && error !== 0) error = variation * Math.min(1, ((200 * error) / variation) ** 1.5);
  error = Math.max(error, 50 * Number.EPSILON * absoluteIntegral);
  return { from, to, integral: kronrod * half, absoluteIntegral, error };
}

const TARGET_ERROR = 1e-12;
const MOST_SPLITS = 2_000;

export const sumOf = <Item>(items: readonly Item[], part: (item: Item) => number): number => items.reduce((total, item) => total + part(item), 0);

/** A piece this narrow has no computer number inside it to split at. */
const canSplit = ({ from, to }: Piece): boolean => to - from > 64 * Number.EPSILON * Math.max(Math.abs(from), Math.abs(to));

/**
 * Halves the pieces with the most error until the errors together are small enough, or there have been too many halvings.
 * The pieces come back left to right. null if the function turns out to have no value somewhere.
 */
export function refine(f: RealFunction, starting: readonly Piece[]): readonly Piece[] | null {
  let pieces = starting;
  let splitsLeft = MOST_SPLITS;
  for (;;) {
    const allowed = TARGET_ERROR * sumOf(pieces, (piece) => piece.absoluteIntegral);
    const error = sumOf(pieces, (piece) => piece.error);
    if (Number.isNaN(error)) return null;
    if (error <= allowed || splitsLeft === 0) return pieces;
    const share = allowed / pieces.length;
    const worst = pieces.filter((piece) => piece.error > share && canSplit(piece)).sort((first, second) => second.error - first.error).slice(0, splitsLeft);
    if (worst.length === 0) return pieces;
    splitsLeft -= worst.length;
    const toSplit = new Set(worst);
    pieces = pieces.flatMap((piece) => {
      if (!toSplit.has(piece)) return [piece];
      const middle = (piece.from + piece.to) / 2;
      return [measure(f, piece.from, middle), measure(f, middle, piece.to)];
    });
  }
}
