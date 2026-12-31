// Polite announcements for a screen reader (spec 4.6, X4).
import { element } from '../draw/element.ts';

export interface Announcer {
  readonly root: HTMLElement;
  say(words: string): void;
  /** Says it once the changes have stopped for half a second. */
  saySettled(words: string): void;
}

const SETTLE_MS = 500;

export function createAnnouncer(): Announcer {
  const root = element('p', { class: 'visually-hidden', role: 'status' });
  let timer: ReturnType<typeof setTimeout> | null = null;
  let lastSettled = '';
  const say = (words: string): void => {
    // The same words twice running would not be read again.
    root.textContent = root.textContent === words ? `${words}\u00a0` : words;
  };
  return {
    root, say,
    saySettled(words) {
      if (timer !== null) clearTimeout(timer);
      timer = null;
      if (words === lastSettled) return;
      timer = setTimeout(() => {
        lastSettled = words;
        say(words);
      }, SETTLE_MS);
    },
  };
}
