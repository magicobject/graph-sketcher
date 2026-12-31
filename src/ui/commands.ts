// The words the entry box understands (spec 3, section 8). In release 1 the tools they name are not here yet.
import type { Command } from '../core/command.ts';
import type { Tool } from '../core/types.ts';
import type { Model } from './model.ts';
import type { Session } from './session.ts';

export interface CommandContext {
  readonly session: Session;
  readonly model: Model;
  fit(): void;
}

const TOOL_NAMES: Readonly<Record<Tool['kind'], string>> = { explore: 'Explore', transform: 'Transform', inverse: 'Inverse', gradient: 'Gradient', area: 'Area' };

function toolMessage({ session }: CommandContext, tool: Tool['kind']): string {
  const selected = session.state.lines[session.state.selectedLine] ?? '';
  // A polar curve has only two tools (spec 3, P6). Say which, rather than promise one it will never have.
  if (/^\s*r\s*=|\u03b8|theta/i.test(selected) && (tool === 'transform' || tool === 'inverse' || tool === 'gradient')) {
    return `${TOOL_NAMES[tool]} is not offered for polar curves. Explore is, and Area is coming soon.`;
  }
  return `This is coming soon: the ${TOOL_NAMES[tool]} tool.`;
}

/** What a command said. Only a mistake goes in the red box: the rest is a plain note. */
export interface Said { readonly text: string; readonly isMistake: boolean }
export const NOTHING_SAID: Said = { text: '', isMistake: false };
const note = (text: string): Said => ({ text, isMistake: false });

/** Carries out a command, and says what happened or why it could not. */
export function runCommand(command: Exclude<Command, { kind: 'draw' }>, context: CommandContext): Said {
  const { session, model } = context;
  switch (command.kind) {
    case 'use-tool': return note(toolMessage(context, command.tool.kind));
    case 'fit':
      context.fit();
      return note('Fitted to the curves.');
    case 'clear':
      session.dispatch({ kind: 'clear' });
      return note('Everything is cleared. Undo brings it back.');
    case 'set-window':
      session.dispatch({ kind: 'set-window', window: model.windowFor(command.left, command.right) });
      return NOTHING_SAID;
    case 'not-understood': return { text: command.message, isMistake: true };
    default: {
      const unreachable: never = command;
      return unreachable;
    }
  }
}
