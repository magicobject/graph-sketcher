// Tells words on the way to being a command from a curve being typed, however slowly either is typed (spec 3,
// section 8): nobody can know yet whether "a" is the line y = a or the start of "area 0 to 3".
import { parseCommand } from '../core/command.ts';

/** The words that begin a command. A test checks that the core reads each of them as one. */
export const COMMAND_WORDS = ['area', 'gradient', 'translate', 'window', 'fit', 'clear', 'inverse'] as const;

export const isCommand = (text: string): boolean => parseCommand(text).kind !== 'draw';

function isStartOfCommand(text: string): boolean {
  const typed = text.trimStart().toLowerCase();
  return COMMAND_WORDS.some((word) => word.startsWith(typed));
}

/** Whether something was only taken out, in one place: often to make room for what comes next. */
function isOnlyShorter(text: string, before: string): boolean {
  if (text.length >= before.length) return false;
  let sameAtStart = 0;
  while (sameAtStart < text.length && text[sameAtStart] === before[sameAtStart]) sameAtStart += 1;
  return before.endsWith(text.slice(sameAtStart));
}

/** True while the text is drawn but not yet kept, because the next key may make it a command. */
export function mayBecomeCommand(text: string, before: string): boolean {
  return isStartOfCommand(text) || isOnlyShorter(text, before);
}
