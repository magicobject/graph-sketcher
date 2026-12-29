// Puts the page together. So far only the frame: the panel and the empty graph area. The panel comes first so that
// focus runs from the controls to the graph (spec 4.6, X10).
import { element } from './draw/element.ts';

const panel = element('div', { class: 'panel' }, [element('h1', { class: 'app-name' }, ['Graph sketcher'])]);
const graphArea = element('div', { class: 'graph-area', role: 'group', 'aria-label': 'Graph' });

document.body.append(element('main', { class: 'app' }, [panel, graphArea]));
