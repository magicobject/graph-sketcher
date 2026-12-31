// The equation box (spec 3, E1 to E4 and E6): draws as you type, explains a mistake after a pause, offers "Did you
// mean", and runs commands on Enter.
import { isFirstGraph } from '../app/state.ts';
import { parseCommand } from '../core/command.ts';
import { element } from '../draw/element.ts';
import type { LineProblem } from '../draw/prepare.ts';
import { runCommand, type CommandContext } from './commands.ts';
import { button, replaceKeepingFocus, setHidden, setText } from './dom.ts';
import type { Snapshot } from './model.ts';

/** A mistake is shown only after a pause in typing (spec 1.6). */
const MISTAKE_PAUSE_MS = 800;
/** A pause this long makes the next typing a new step to undo. */
const TYPING_STEP_MS = 1200;

export interface Entry {
  readonly root: HTMLElement;
  readonly box: HTMLInputElement;
  update(snapshot: Snapshot): void;
}

/** A line that begins a command is not drawn while it is typed. */
function isCommand(text: string): boolean {
  return parseCommand(text).kind !== 'draw';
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
    autocapitalize: 'off', spellcheck: 'false', enterkeyhint: 'done', maxlength: 200, 'aria-describedby': 'equation-problem equation-hint',
  });
  const hint = element('p', { class: 'entry-hint', id: 'equation-hint' });
  const markedLine = element('p', { class: 'marked-line', 'aria-hidden': 'true' });
  const message = element('p', { class: 'problem-words' });
  const problem = element('div', { class: 'problem', id: 'equation-problem' }, [markedLine, message]);
  const offers = element('div', { class: 'suggestions' });
  const root = element('div', { class: 'entry' }, [box, hint, problem, offers]);
  problem.hidden = true;

  let snapshot: Snapshot | null = null;
  let shownLine = -1;
  /** True while the box holds a command that has not been run, or what a command said. */
  let isCommandPending = false;
  let commandWords = '';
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
    const found = line?.status === 'problem' && !isWaiting && !isCommandPending ? line.problem : null;
    const words = isUnreadable ? 'A line in this link could not be read.' : commandWords !== '' ? commandWords : (found?.message ?? '');
    setHidden(problem, words === '');
    if (message.textContent !== words) {
      message.textContent = words;
      if (words !== '') announce(words);
    }
    const parts = found === null || commandWords !== '' ? [] : marked(selectedText(), found);
    setHidden(markedLine, parts.length === 0);
    markedLine.replaceChildren(...parts);
    box.setAttribute('aria-invalid', String(found !== null));
  }

  function showSuggestions(): void {
    if (snapshot === null) return;
    const line = snapshot.typed[snapshot.state.selectedLine];
    const suggestions = line?.status === 'ready' && !isCommandPending ? line.suggestions : [];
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

  function type(): void {
    const text = box.value;
    commandWords = '';
    isCommandPending = isCommand(text);
    if (pauseTimer !== null) clearTimeout(pauseTimer);
    isWaiting = true;
    pauseTimer = setTimeout(() => {
      isWaiting = false;
      showProblem();
    }, MISTAKE_PAUSE_MS);
    if (!isCommandPending) {
      const { selectedLine, lines } = session.state;
      const group = `typing-${selectedLine}`;
      if (lines.length === 0) session.dispatch({ kind: 'add-line', text }, 'typing-0');
      else session.dispatch({ kind: 'edit-line', line: selectedLine, text }, group);
      if (typingTimer !== null) clearTimeout(typingTimer);
      typingTimer = setTimeout(endTypingStep, TYPING_STEP_MS);
    }
    // Not update(): the last snapshot is from before this keystroke and would put the old words back in the box.
    showHint();
    showProblem();
    showSuggestions();
  }

  function showHint(): void {
    const firstHelp = isFirstGraph(session.state) ? 'Type an equation, or drag the graph to move it.' : '';
    const words = isCommandPending ? 'Press Enter to run this command.' : firstHelp;
    setText(hint, words);
    setHidden(hint, words === '');
  }

  function enter(): void {
    const command = parseCommand(box.value);
    isWaiting = false;
    if (command.kind === 'draw') {
      endTypingStep();
      // On a touch screen Enter also puts the keyboard away.
      if (matchMedia('(pointer: coarse)').matches) box.blur();
      showProblem();
      return;
    }
    // The words were a command, not a curve: the line goes back to what it was.
    if (command.kind !== 'not-understood') {
      if (typingTimer !== null) clearTimeout(typingTimer);
      typingTimer = null;
      session.abandonGroup();
      isCommandPending = false;
      box.value = selectedText();
    }
    commandWords = runCommand(command, context) ?? '';
    if (command.kind !== 'not-understood') box.value = selectedText();
    showProblem();
  }

  box.addEventListener('input', type);
  box.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || event.isComposing) return;
    event.preventDefault();
    enter();
  });
  box.addEventListener('blur', () => {
    isWaiting = false;
    endTypingStep();
    showProblem();
  });

  function update(next: Snapshot | null): void {
    if (next === null) return;
    snapshot = next;
    const { selectedLine } = next.state;
    const text = next.state.lines[selectedLine] ?? '';
    if (selectedLine !== shownLine) {
      shownLine = selectedLine;
      isCommandPending = false;
      commandWords = '';
      isWaiting = false;
      box.value = text;
    } else if (!isCommandPending && box.value !== text) {
      box.value = text;
      commandWords = '';
      isWaiting = false;
    }
    showHint();
    showProblem();
    showSuggestions();
  }

  return { root, box, update };
}
