const NS = 'http://www.w3.org/2000/svg';

type Attrs = Record<string, string | number>;
type SvgChild = SVGElement | string | null | undefined | false;

/** Creates an SVG element. Text only ever enters through text nodes. */
export function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: SvgChild[]): SVGElementTagNameMap[K] {
  const node = document.createElementNS(NS, tag);
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, String(value));
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    node.append(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return node;
}

/** Hover and screen reader description for a shape. */
export function titled(title: string): SVGTitleElement {
  return svg('title', {}, title);
}
