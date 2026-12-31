// A small seeded random generator (no packages). The same seed always gives the same numbers.

const DEFAULT_SEED = 20261231;

function seedFromEnvironment(): number {
  const given = process.env['PROPERTY_SEED'];
  if (given === undefined || given === '') return DEFAULT_SEED;
  const seed = Number(given);
  if (!Number.isSafeInteger(seed) || seed < 0) throw new Error(`PROPERTY_SEED must be a whole number from 0, not "${given}"`);
  return seed;
}

/** Fixed by default, so every run tests the same things. PROPERTY_SEED gives another. */
export const SEED = seedFromEnvironment();

export interface Random {
  /** At least 0 and below 1. */
  readonly next: () => number;
  /** A whole number from 0 to count - 1. */
  readonly below: (count: number) => number;
  readonly chance: (probability: number) => boolean;
  readonly between: (from: number, to: number) => number;
  readonly pick: <Item>(items: readonly Item[]) => Item;
}

/** mulberry32: 32 bits of state, good enough for making test inputs. */
function generatorFrom(initialState: number): Random {
  let state = initialState >>> 0;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = state;
    mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
  const below = (count: number): number => Math.floor(next() * count);
  return {
    next,
    below,
    chance: (probability) => next() < probability,
    between: (from, to) => from + next() * (to - from),
    pick: <Item>(items: readonly Item[]): Item => {
      const item = items[below(items.length)];
      if (item === undefined) throw new Error('nothing to pick from');
      return item;
    },
  };
}

/** Its own stream for each case of each kind, so that one case can be made again without making the ones before it. */
export function randomFor(stream: string, index: number): Random {
  let hash = 2166136261;
  for (const character of `${SEED}/${stream}/${index}`) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619);
  return generatorFrom(hash);
}
