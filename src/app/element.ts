// The one way the app makes elements (spec 5.1 and 5.3). Strings become text nodes or attribute values, never HTML
// or code, so anything a student or a link typed is safe to pass in.

export type Attributes = Readonly<Record<string, string | number>>;
export type Children = readonly (Node | string)[];

/** Tags whose contents are run or fetched, which the app never makes. */
type UnsafeTag = 'script' | 'style' | 'iframe' | 'object' | 'embed';

/** Attributes whose value the browser would run: event handlers, and a frame's page. */
const CODE_ATTRIBUTE = /^(on|srcdoc$)/i;

function fill<Made extends Element>(made: Made, attributes: Attributes, children: Children): Made {
  for (const [name, value] of Object.entries(attributes)) {
    if (CODE_ATTRIBUTE.test(name)) throw new Error(`The attribute "${name}" would run text as code. Use addEventListener.`);
    made.setAttribute(name, String(value));
  }
  made.append(...children);
  return made;
}

export function element<Tag extends Exclude<keyof HTMLElementTagNameMap, UnsafeTag>>(tag: Tag, attributes: Attributes = {}, children: Children = []): HTMLElementTagNameMap[Tag] {
  return fill(document.createElement(tag), attributes, children);
}

export function svgElement<Tag extends Exclude<keyof SVGElementTagNameMap, UnsafeTag>>(tag: Tag, attributes: Attributes = {}, children: Children = []): SVGElementTagNameMap[Tag] {
  return fill(document.createElementNS('http://www.w3.org/2000/svg', tag), attributes, children);
}

export function mathElement<Tag extends keyof MathMLElementTagNameMap>(tag: Tag, attributes: Attributes = {}, children: Children = []): MathMLElementTagNameMap[Tag] {
  return fill(document.createElementNS('http://www.w3.org/1998/Math/MathML', tag), attributes, children);
}
