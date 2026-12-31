// The equation box (spec 3, E1 to E4 and E6): draws as you type, explains a mistake after a pause, offers "Did you
// mean", and runs commands on Enter.
import { EXAMPLES, FIRST_GRAPH } from '../app/levels.ts';
import { isFirstGraph } from '../app/state.ts';
import { parseCommand } from '../core/command.ts';
import { element } from '../draw/element.ts';
import { mathOfEquation } from '../draw/math.ts';
import type { LineProblem } from '../draw/prepare.ts';
import { equationOf } from '../draw/words.ts';
import { NOTHING_SAID, runCommand, type CommandContext, type Said } from './commands.ts';
import { fitMaths } from './curves.ts';
import { button, replaceKeepingFocus, setHidden, setText } from './dom.ts';
import type { Snapshot } from './model.ts';
import { isCommand, mayBecomeCommand } from './typing.ts';

/** A mistake is shown only after a pause in typing (spec 1.6). */
const MISTAKE_PAUSE_MS = 800;
/** A pause this long makes the next typing a new step to undo. */
const TYPING_STEP_MS = 1200;
/** The longest line there is room for (spec 5.2). */
export const MOST_CHARACTERS = 200;
const CUT_WORDS: Said = { text: `That is too long: I kept the first ${MOST_CHARACTERS} characters.`, isMistake: true };

/** The equations the app itself puts in the box. */
const OWN_EQUATIONS: ReadonlySet<string> = new Set([...Object.values(FIRST_GRAPH), ...Object.values(EXAMPLES).flat()]);

export interface Entry {
  readonly root: HTMLElement;
  readonly box: HTMLInputElement;
  /** The row the box is in, where the button that swaps keyboards goes. */
  readonly boxRow: HTMLElement;
  /** True while the box holds one of the app's own equations, which typing replaces (spec 4.2). */
  isOwnEquation(): boolean;
  /** Says that there is no room for more, for a key that typed nothing. */
  sayTooLong(): void;
  update(snapshot: Snapshot): void;
}

/** The line with the part at fault marked. */
function marked(line: string, { range }: LineProblem): readonly (Node | string)[] {
  if (range === null) return [];
  const atFault = line.slice(range.start, range.end);
  return [line.slice(0, range.start), element('mark', atFault === '' ? { class: 'gap' } : {}, [atFault === '' ? '\u00a0' : atFault]), line.slice(range.end)];
}

export function createEntry(context: CommandContext, announce: (words: string) => void): Entry {
  const { session } = context;
  const box = element('input', {
    type: 'text', id: 'equation', class: 'equation-box', 'aria-label': 'Equation', placeholder: 'Type an equation', autocomplete: 'off',
    autocapitalize: 'off', spellcheck: 'false', enterkeyhint: 'done', 'aria-describedby': 'equation-problem equation-hint',
  });
  const hint = element('p', { class: 'entry-hint', id: 'equation-hint' });
  const markedLine = element('p', { class: 'marked-line', 'aria-hidden': 'true' });
  const message = element('p', { class: 'problem-words' });
  const problem = element('div', { class: 'problem', id: 'equation-problem' }, [markedLine, message]);
  const offers = element('div', { class: 'suggestions' });
  const boxRow = element('div', { class: 'box-row' }, [box]);
  // The equation set out as maths, while the keys are up. It is for the eye: reading it out at every key would not do.
  const asRead = element('div', { class: 'as-read', 'aria-hidden': 'true' });
  const underBox = element('div', { class: 'under-box' }, [hint, asRead, problem, offers]);
  const root = element('div', { class: 'entry' }, [boxRow, underBox]);
  problem.hidden = true;

  let snapshot: Snapshot | null = null;
  let shownLine = -1;
  /** The curve's own text while the box holds a command that has not been run, otherwise null. */
  let textBehindCommand: string | null = null;
  /** What a command said, until something else happens. */
  let said: Said = NOTHING_SAID;
  let textBefore = '';
  let lastTyped: string | null = null;
  let isWaiting = false;
  let pauseTimer: ReturnType<typeof setTimeout> | null = null;
  let typingTimer: ReturnType<typeof setTimeout> | null = null;

  const selectedText = (): string => session.state.lines[session.state.selectedLine] ?? '';

  const endTypingStep = (): void => {
    if (typingTimer !== null) clearTimeout(typingTimer);
    typingTimer = null;
    session.closeGroup();
  };

  function showProblem(): void {
    if (snapshot === null) return;
    const line = snapshot.typed[snapshot.state.selectedLine];
    const isUnreadable = snapshot.screen.unreadableLines.has(snapshot.state.selectedLine);
    const found = line?.status === 'problem' && !isWaiting && textBehindCommand === null ? line.problem : null;
    const words = isUnreadable ? 'A line in this link could not be read.' : said.isMistake ? said.text : (found?.message ?? '');
    setHidden(problem, words === '');
    if (message.textContent !== words) {
      message.textContent = words;
      if (words !== '') announce(words);
    }
    const parts = found === null || said.isMistake ? [] : marked(selectedText(), found);
    setHidden(markedLine, parts.length === 0);
    markedLine.replaceChildren(...parts);
    box.setAttribute('aria-invalid', String(found !== null));
  }

  function showSuggestions(): void {
    if (snapshot === null) return;
    const line = snapshot.typed[snapshot.state.selectedLine];
    const suggestions = line?.status === 'ready' && textBehindCommand === null ? line.suggestions : [];
    const signature = JSON.stringify(suggestions);
    if (offers.getAttribute('data-shown') === signature) return;
    offers.setAttribute('data-shown', signature);
    replaceKeepingFocus(offers, suggestions.map((suggestion, index) => element('div', { class: 'suggestion' }, [
      element('p', {}, ['This reads as ', element('span', { class: 'typed' }, [suggestion.reads]), '. Did you mean:']),
      button(suggestion.replacement, () => {
        endTypingStep();
        session.dispatch({ kind: 'edit-line', line: session.state.selectedLine, text: suggestion.replacement });
        box.focus();
      }, { class: 'typed', 'data-key': `offer-${index}`, 'aria-label': `Use ${suggestion.replacement}` }),
    ])));
  }

  /** Puts text in the box that the student did not type. */
  function putInBox(text: string): void {
    if (box.value !== text) box.value = text;
    textBefore = text;
  }

  function cutToLength(): void {
    if (box.value.length <= MOST_CHARACTERS) return;
    const caret = Math.min(box.selectionStart ?? MOST_CHARACTERS, MOST_CHARACTERS);
    box.value = box.value.slice(0, MOST_CHARACTERS);
    box.setSelectionRange(caret, caret);
    said = CUT_WORDS;
  }

  function type(): void {
    said = NOTHING_SAID;
    cutToLength();
    const text = box.value;
    lastTyped = text;
    if (pauseTimer !== null) clearTimeout(pauseTimer);
    isWaiting = true;
    pauseTimer = setTimeout(() => {
      isWaiting = false;
      showProblem();
      showAsRead();
    }, MISTAKE_PAUSE_MS);
    if (isCommand(text)) {
      session.dropDraft();
      textBehindCommand = selectedText();
    } else {
      textBehindCommand = null;
      session.typeLine(text, mayBecomeCommand(text, textBefore));
      if (typingTimer !== null) clearTimeout(typingTimer);
      typingTimer = setTimeout(endTypingStep, TYPING_STEP_MS);
    }
    textBefore = text;
    // Not update(): the last snapshot is from before this keystroke and would put the old words back in the box.
    showHint();
    showProblem();
    showSuggestions();
    showAsRead();
  }

  /** Fills the line under the box. A mistake, a command's words or an offer take its place. */
  function showAsRead(): void {
    if (snapshot === null) return;
    const read = snapshot.typed[snapshot.state.selectedLine];
    setHidden(asRead, !problem.hidden || textBehindCommand !== null || said.text !== '' || offers.childElementCount > 0);
    // While a line is half typed, the last one that could be read stays.
    const equation = read?.status === 'ready' ? equationOf(read.statement) : null;
    if (box.value.trim() === '') {
      asRead.replaceChildren();
      asRead.removeAttribute('data-shown');
    } else if (equation !== null && asRead.getAttribute('data-shown') !== equation.plain) {
      asRead.setAttribute('data-shown', equation.plain);
      const typedOut = element('span', { class: 'typed-equation' }, [equation.plain.replaceAll('-', '\u2212')]);
      typedOut.hidden = true;
      asRead.replaceChildren(mathOfEquation(equation.math, equation.spoken), typedOut);
    }
    if (asRead.offsetParent !== null) fitMaths(underBox);
  }

  function showHint(): void {
    // The first words of help give up their place to the line as it was read.
    hint.classList.toggle('first-help', textBehindCommand === null && said.text === '');
    const firstHelp = isFirstGraph(session.state) ? 'Type an equation, or drag the graph to move it.' : '';
    const words = textBehindCommand !== null ? 'Press Enter to run this command.' : !said.isMistake && said.text !== '' ? said.text : firstHelp;
    setText(hint, words);
    setHidden(hint, words === '');
  }

  function enter(): void {
    const command = parseCommand(box.value);
    isWaiting = false;
    if (command.kind === 'draw') {
      session.keepDraft();
      endTypingStep();
      // On a touch screen Enter also puts the keyboard away.
      if (matchMedia('(pointer: coarse)').matches) box.blur();
      showProblem();
      return;
    }
    // Understood or not, the words were never a curve: the box goes back to the curve it belongs to.
    session.dropDraft();
    endTypingStep();
    textBehindCommand = null;
    said = runCommand(command, context);
    putInBox(selectedText());
    if (!said.isMistake && said.text !== '') announce(said.text);
    showHint();
    showProblem();
  }

  box.addEventListener('input', type);
  box.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || event.isComposing) return;
    event.preventDefault();
    enter();
  });
  box.addEventListener('blur', () => {
    // Going to another window or tab leaves the box as the place to type.
    if (document.activeElement === box) return;
    session.keepDraft();
    endTypingStep();
    // A mistake still waits for its pause. Shown now, it would push the button being pressed out from under the mouse.
  });

  // Going into a box that holds one of the app's own equations selects it, so that typing replaces it (spec 4.2).
  const isOwnEquation = (): boolean => OWN_EQUATIONS.has(box.value) && box.value !== lastTyped;
  let isFirstPress = false;
  box.addEventListener('pointerdown', () => (isFirstPress = document.activeElement !== box));
  box.addEventListener('focus', () => {
    if (isOwnEquation()) box.select();
  });
  box.addEventListener('click', () => {
    // The press itself put the cursor where it landed. A second press is left to do that.
    if (isFirstPress && isOwnEquation() && box.selectionStart === box.selectionEnd) box.select();
    isFirstPress = false;
  });

  function update(next: Snapshot | null): void {
    if (next === null) return;
    snapshot = next;
    const { selectedLine } = next.state;
    const text = next.state.lines[selectedLine] ?? '';
    // A command being typed stays in the box until its curve is changed by something else.
    const isOvertaken = (textBehindCommand ?? box.value) !== text;
    if (selectedLine !== shownLine || isOvertaken) {
      shownLine = selectedLine;
      textBehindCommand = null;
      said = NOTHING_SAID;
      isWaiting = false;
      putInBox(text);
      if (document.activeElement === box && isOwnEquation()) box.select();
    }
    showHint();
    showProblem();
    showSuggestions();
    showAsRead();
  }

  function sayTooLong(): void {
    said = CUT_WORDS;
    showHint();
    showProblem();
  }

  return { root, box, boxRow, isOwnEquation, sayTooLong, update };
}
