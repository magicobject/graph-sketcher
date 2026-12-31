// The address always holds the whole state (spec 3, S1 to S3, and spec 5.2). It is replaced, never added to the
// history, at most twice a second.
import { firstVisitState } from '../app/state.ts';
import { FIRST_GRAPH } from '../app/levels.ts';
import { decodeState, encodeState } from '../core/link.ts';
import { parseStatement } from '../core/parse.ts';
import type { AppState } from '../core/types.ts';
import type { Session } from './session.ts';

const WRITE_EVERY_MS = 500;

export interface Opened {
  readonly state: AppState;
  readonly unreadableLines: ReadonlySet<number>;
}

/** What an address asks for. Its words are untrusted: a line that cannot be read is dropped, not shown. */
export function openAddress(hash: string): Opened {
  if (hash === '' || hash === '#') return { state: firstVisitState(), unreadableLines: new Set() };
  const decoded = decodeState(hash);
  if (decoded.lines.length === 0) return { state: { ...decoded, lines: [FIRST_GRAPH[decoded.level]] }, unreadableLines: new Set() };
  const unreadable = decoded.lines.flatMap((line, index) => (line.trim() !== '' && !parseStatement(line).ok ? [index] : []));
  return { state: { ...decoded, lines: decoded.lines.map((line, index) => (unreadable.includes(index) ? '' : line)) }, unreadableLines: new Set(unreadable) };
}

/** The whole address of this state, for sharing. */
export function addressOf(state: AppState): string {
  return `${location.href.split('#')[0] ?? ''}#${encodeState(state)}`;
}

export interface LinkWriter {
  write(state: AppState): void;
  /** Writes now what is still waiting, for sharing. */
  flush(): void;
  /** The state just read from the address needs no writing back until it changes. */
  forget(state: AppState): void;
}

export function createLinkWriter(session: Session): LinkWriter {
  let written = encodeState(session.state);
  /** The address as this page last knew it. */
  let knownHash = location.hash;
  let waiting: string | null = null;
  let lastMs = -WRITE_EVERY_MS;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const flush = (): void => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    if (waiting === null) return;
    // A link has just been opened, and the page is about to hear of it: writing now would put the old graph back.
    if (location.hash !== knownHash) {
      waiting = null;
      return;
    }
    written = waiting;
    waiting = null;
    lastMs = performance.now();
    try {
      history.replaceState(null, '', `#${written}`);
      knownHash = location.hash;
    } catch {
      // Some browsers limit how often an address may change. The next change writes it.
    }
  };

  return {
    flush,
    write(state) {
      const next = encodeState(state);
      if (next === (waiting ?? written)) return;
      waiting = next;
      timer ??= setTimeout(flush, Math.max(0, lastMs + WRITE_EVERY_MS - performance.now()));
    },
    forget(state) {
      if (timer !== null) clearTimeout(timer);
      timer = null;
      waiting = null;
      written = encodeState(state);
      knownHash = location.hash;
    },
  };
}
