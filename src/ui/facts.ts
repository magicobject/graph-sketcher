// The facts about the graph in a table anyone can open (spec 4.6, X3).
import { element } from '../draw/element.ts';
import { factRows } from '../draw/words.ts';
import { setHidden } from './dom.ts';
import type { Snapshot } from './model.ts';

export interface Facts {
  readonly root: HTMLElement;
  update(snapshot: Snapshot): void;
}

export function createFacts(): Facts {
  const body = element('tbody');
  const table = element('table', { class: 'facts' }, [
    element('caption', { class: 'visually-hidden' }, ['Key features']),
    element('thead', {}, [element('tr', {}, [element('th', { scope: 'col' }, ['Curve']), element('th', { scope: 'col' }, ['Feature'])])]),
    body,
  ]);
  const none = element('p', { class: 'quiet' }, ['No key features to list for this graph.']);
  const root = element('details', { class: 'card key-features' }, [element('summary', {}, ['Key features']), none, table]);

  function update({ drawn, features }: Snapshot): void {
    const rows = factRows(drawn, features);
    const signature = JSON.stringify(rows);
    if (body.getAttribute('data-shown') === signature) return;
    body.setAttribute('data-shown', signature);
    setHidden(table, rows.length === 0);
    setHidden(none, rows.length > 0);
    body.replaceChildren(...rows.map(({ curve, fact }) => element('tr', {}, [element('td', {}, [curve]), element('td', {}, [fact])])));
  }

  return { root, update };
}
