// Checks static HTML (@typstream/node's renderStaticHtml, @typstream/docx's writeStaticHtml) as a browser reads it:
// parsed by parse5, the HTML standard's parser, then every element, attribute, URL and style held to what typstream
// writes. A document is untrusted (model-written), so anything else it got into the HTML is a hole: a script, an
// event handler, a frame, a form, a stylesheet, a `javascript:` link, a style that loads a URL. The tests of every
// package that writes static HTML run their documents through it, hostile ones included.

import { type DefaultTreeAdapterMap, parseFragment, serialize } from "parse5";

type Node = DefaultTreeAdapterMap["childNode"];
type Element = DefaultTreeAdapterMap["element"];

const HTML_NS = "http://www.w3.org/1999/xhtml";
const MATHML_NS = "http://www.w3.org/1998/Math/MathML";

/** HTML elements static HTML is written with. */
const HTML_ELEMENTS = new Set(
  "div p h1 h2 h3 h4 h5 h6 span a br img ul ol li table colgroup col tbody tr td hr sub sup".split(" "),
);
/** MathML elements its equations are written with. */
const MATHML_ELEMENTS = new Set([
  ..."math mi mn mo mtext mrow mfrac msub msup msubsup mmultiscripts mprescripts".split(" "),
  ..."munder mover munderover msqrt mroot mtable mtr mtd menclose".split(" "),
]);
/** Attributes by element (`*`: any of them); every value is checked below too. */
const ATTRIBUTES: Record<string, string[]> = {
  "*": ["style", "lang", "dir"],
  a: ["href"],
  img: ["src", "alt", "width", "height"],
  td: ["width", "colspan", "rowspan"],
  col: ["width"],
  table: ["width", "cellspacing", "cellpadding"],
  ol: ["start", "type"],
  math: ["display", "aria-label"],
  mi: ["mathvariant"],
  mn: ["mathvariant"],
  mo: ["largeop", "movablelimits", "fence"],
  mfrac: ["linethickness"],
  mover: ["accent"],
  munder: ["accentunder"],
  menclose: ["notation"],
};
/** Links static HTML may have. */
const LINK = /^(https?:|mailto:|tel:)/i;
/** What a style must not contain: anything that loads a URL, runs script (old IE) or escapes into new syntax. */
const UNSAFE_STYLE = /url\s*\(|image-set|expression\s*\(|javascript:|@import|behavior\s*:|-moz-binding|\\|<|\/\*/i;

/** Options of {@link staticHtmlProblems}. */
export interface SafeHtmlOptions {
  /** Which `<img src>` values are allowed. Default: PNGs as `data:` URLs, what static HTML writes by default. */
  src?: (src: string) => boolean;
}

const pngData = (src: string) => /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(src);

/**
 * Every way `html` differs from what static HTML may hold, or `[]`: elements, attributes, link and image URLs and
 * styles outside the allowlist above, comments (an Office conditional comment, or a parser's bogus one), and markup
 * that reads differently once serialized and parsed again (mutation XSS).
 */
export const staticHtmlProblems = (html: string, options: SafeHtmlOptions = {}): string[] => {
  const problems: string[] = [];
  const src = options.src ?? pngData;
  const fragment = parseFragment(html);
  const visit = (node: Node, path: string) => {
    if (node.nodeName === "#text") return;
    if (node.nodeName === "#comment") {
      problems.push(`${path}: a comment`);
      return;
    }
    if (!("tagName" in node)) {
      problems.push(`${path}: a ${node.nodeName} node`);
      return;
    }
    const element = node as Element;
    const name = element.tagName;
    const here = `${path} > ${name}`;
    const known =
      element.namespaceURI === HTML_NS ? HTML_ELEMENTS : element.namespaceURI === MATHML_NS ? MATHML_ELEMENTS : null;
    if (!known?.has(name)) problems.push(`${here}: element not allowed (${element.namespaceURI})`);
    const allowed = new Set([...(ATTRIBUTES["*"] ?? []), ...(ATTRIBUTES[name] ?? [])]);
    for (const { name: attribute, value } of element.attrs) {
      if (!allowed.has(attribute)) problems.push(`${here}: attribute ${attribute}="${value.slice(0, 60)}"`);
      else if (attribute === "href" && !LINK.test(value)) problems.push(`${here}: link to ${value.slice(0, 60)}`);
      else if (attribute === "src" && !src(value)) problems.push(`${here}: image from ${value.slice(0, 60)}`);
      else if (attribute === "style" && UNSAFE_STYLE.test(value))
        problems.push(`${here}: style ${value.slice(0, 120)}`);
    }
    for (const child of element.childNodes) visit(child, here);
  };
  for (const child of fragment.childNodes) visit(child, "");
  // Markup a browser would read differently after a round trip (innerHTML, a copy) could turn into something else.
  const once = serialize(fragment);
  const twice = serialize(parseFragment(once));
  if (once !== twice) problems.push("the HTML reads differently after it is serialized and parsed again");
  return problems;
};
