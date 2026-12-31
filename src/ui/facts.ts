// The facts about the graph in a table anyone can open (spec 4.6, X3), under a heading for each curve.
import { element } from '../draw/element.ts';
import { mathOfEquation } from '../draw/math.ts';
import { factGroups } from '../draw/words.ts';
import { setHidden, setText } from './dom.ts';
import type { Snapshot } from './model.ts';

export interface Facts {
  readonly root: HTMLElement;
  update(snapshot: Snapshot): void;
}

export function createFacts(): Facts {
  const table = element('table', { class: 'facts' });
  const none = element('p', { class: 'quiet' });
  const root = element('details', { class: 'card key-features' }, [element('summary', {}, ['Key features']), none, table]);

  function update({ drawn, features, areFeaturesPending }: Snapshot): void {
    const groups = factGroups(drawn, features);
    const curves = drawn.flatMap((line) => (line.status === 'ready' ? [line.drawable.kind] : []));
    // A circle has features. It is this app that does not list them (spec 3, the table of tools).
    const isUnlisted = curves.some((kind) => kind !== 'cartesian');
    setText(none, areFeaturesPending ? 'Looking for the key features.'
      : isUnlisted ? 'This app lists key features for y = \u2026 curves only.' : 'No key features to list for this graph.');
    setHidden(none, groups.length > 0 && !isUnlisted);
    setHidden(table, groups.length === 0);
    const signature = JSON.stringify(groups.map(({ curves: named, facts }) => [named.map(({ plain }) => plain), facts]));
    if (table.getAttribute('data-shown') === signature) return;
    table.setAttribute('data-shown', signature);
    table.replaceChildren(
      element('caption', { class: 'visually-hidden' }, ['Key features']),
      ...groups.map(({ curves: named, facts }) => element('tbody', {}, [
        element('tr', {}, [element('th', { scope: 'rowgroup' }, named.flatMap((equation, index) => [...(index === 0 ? [] : [' and ']), mathOfEquation(equation.math, equation.spoken)]))]),
        ...facts.map((fact) => element('tr', {}, [element('td', {}, [fact])])),
      ])),
    );
  }

  return { root, update };
}
