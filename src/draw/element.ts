// The one way the app makes elements (spec 5.1 and 5.3). Strings become text nodes or attribute values, never HTML
// or code, so anything a student or a link typed is safe to pass in.

export type Attributes = Readonly<Record<string, string | number>>;
export type Children = readonly (Node | string)[];

/** Tags that run or fetch something, or (the SVG animations) rewrite another element's attributes. */
const UNSAFE_TAGS = ['script', 'style', 'iframe', 'object', 'embed', 'set', 'animate', 'animateMotion', 'animateTransform'] as const;
type UnsafeTag = (typeof UNSAFE_TAGS)[number];
const UNSAFE_TAG_NAMES: ReadonlySet<string> = new Set(UNSAFE_TAGS.map((tag) => tag.toLowerCase()));

/** Attributes whose value the browser would run: event handlers, and a frame's page. */
const CODE_ATTRIBUTE = /^(on|srcdoc$)/i;
/** Attributes whose value the browser follows or fetches. */
const ADDRESS_ATTRIBUTES: ReadonlySet<string> = new Set(['href', 'xlink:href', 'action', 'formaction', 'src']);
/** Two stand-ins for wherever the app is. A relative address takes its host from whichever it is read against. */
const PLACEHOLDER_HOSTS = ['one.invalid', 'two.invalid'] as const;

/**
 * Only "#...", relative and https: addresses. The URL parser reads the address as the browser will, dropping the tabs,
 * newlines and leading spaces that would hide "javascript:" from a plain text check.
 */
function isSafeAddress(address: string): boolean {
  const staysOnTheSameHost = PLACEHOLDER_HOSTS.every((host) => {
    const base = `https://${host}/`;
    if (!URL.canParse(address, base)) return false;
    const resolved = new URL(address, base);
    return resolved.protocol === 'https:' && resolved.host === host;
  });
  // Otherwise it must say https: itself. "//computer/share" does not, and from a file: page would open that computer.
  return staysOnTheSameHost || (URL.canParse(address) && new URL(address).protocol === 'https:');
}

function refuseUnsafeTag(tag: string): void {
  // A colon would hide the name behind a prefix: "x:script" in the SVG namespace is still a script.
  if (tag.includes(':') || UNSAFE_TAG_NAMES.has(tag.toLowerCase())) throw new Error(`The app never makes a "${tag}" element.`);
}

function fill<Made extends Element>(made: Made, attributes: Attributes, children: Children): Made {
  for (const [name, value] of Object.entries(attributes)) {
    if (CODE_ATTRIBUTE.test(name)) throw new Error(`The attribute "${name}" would run text as code. Use addEventListener.`);
    if (ADDRESS_ATTRIBUTES.has(name.toLowerCase()) && !isSafeAddress(String(value))) {
      throw new Error(`The attribute "${name}" may only hold a "#...", relative or https: address.`);
    }
    made.setAttribute(name, String(value));
  }
  made.append(...children);
  return made;
}

export function element<Tag extends Exclude<keyof HTMLElementTagNameMap, UnsafeTag>>(tag: Tag, attributes: Attributes = {}, children: Children = []): HTMLElementTagNameMap[Tag] {
  refuseUnsafeTag(tag);
  return fill(document.createElement(tag), attributes, children);
}

export function svgElement<Tag extends Exclude<keyof SVGElementTagNameMap, UnsafeTag>>(tag: Tag, attributes: Attributes = {}, children: Children = []): SVGElementTagNameMap[Tag] {
  refuseUnsafeTag(tag);
  return fill(document.createElementNS('http://www.w3.org/2000/svg', tag), attributes, children);
}

export function mathElement<Tag extends keyof MathMLElementTagNameMap>(tag: Tag, attributes: Attributes = {}, children: Children = []): MathMLElementTagNameMap[Tag] {
  refuseUnsafeTag(tag);
  return fill(document.createElementNS('http://www.w3.org/1998/Math/MathML', tag), attributes, children);
}
