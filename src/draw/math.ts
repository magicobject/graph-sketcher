// MathML built from the core's plain description of it, one element at a time, so typed text never becomes markup.
import type { MathNode } from '../core/format.ts';
import { mathElement } from './element.ts';

function elementOf(node: MathNode): MathMLElement {
  return mathElement(node.tag, {}, node.children === undefined ? [node.text ?? ''] : node.children.map(elementOf));
}

/** A whole equation, named in words for a screen reader (spec 4.6, X9). */
export function mathOfEquation(math: MathNode, spoken: string): MathMLElement {
  return mathElement('math', { 'aria-label': spoken }, [elementOf(math)]);
}
