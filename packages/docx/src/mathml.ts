// MathML (Core, which every current browser draws) from an equation's tree (#132's DocxMath, shaped after OMML), for
// static HTML: the equation's text stays text, for crawlers and screen readers, and needs no picture. Every element
// is one of a fixed set and every text escaped.

import type { DocxMath } from "./model";

const esc = (s: string): string =>
  s.replace(/[&<>"]/g, (c) => (c === "&" ? "&amp;" : c === "<" ? "&lt;" : c === ">" ? "&gt;" : "&quot;"));

/** Word's alphabets as MathML's `mathvariant` (Firefox draws them; MathML Core keeps the text). */
const VARIANT: Record<string, string> = {
  script: "script",
  fraktur: "fraktur",
  "double-struck": "double-struck",
  "sans-serif": "sans-serif",
  monospace: "monospace",
};

/** Combining accents (what Typst's accents are in the model) as the spacing characters MathML puts over a base. */
const SPACING: Record<string, string> = {
  "\u0300": "`",
  "\u0301": "´",
  "\u0302": "ˆ",
  "\u0303": "˜",
  "\u0304": "¯",
  "\u0305": "¯",
  "\u0306": "˘",
  "\u0307": "˙",
  "\u0308": "¨",
  "\u030a": "˚",
  "\u030c": "ˇ",
  "\u20d6": "←",
  "\u20d7": "→",
  "\u20e1": "↔",
};

/** A math run's text as tokens: numbers, letters (one each, a name with an upright style whole), operators. */
const tokens = (n: Extract<DocxMath, { t: "r" }>): string => {
  if (n.nor) return `<mtext>${esc(n.text)}</mtext>`;
  const variant =
    n.scr && VARIANT[n.scr]
      ? ` mathvariant="${VARIANT[n.scr]}"`
      : n.sty === "b"
        ? ' mathvariant="bold"'
        : n.sty === "bi"
          ? ' mathvariant="bold-italic"'
          : "";
  const upright = n.sty === "p" || n.sty === "b";
  let out = "";
  for (const [token] of n.text.matchAll(/\d+(?:[.,]\d+)*|\p{L}+|\s+|./gsu)) {
    if (/^\s+$/.test(token)) continue;
    if (/^\d/.test(token)) out += `<mn${variant}>${esc(token)}</mn>`;
    else if (/^\p{L}/u.test(token)) {
      // An upright name (`sin`, a unit) is one identifier; italic letters are each a variable.
      if (upright) out += `<mi mathvariant="${n.sty === "b" ? "bold" : "normal"}">${esc(token)}</mi>`;
      else for (const c of token) out += `<mi${variant}>${esc(c)}</mi>`;
    } else out += `<mo>${esc(token)}</mo>`;
  }
  return out;
};

/** An argument: one element, as MathML's layout elements count their children. */
const row = (nodes: DocxMath[] | undefined): string => `<mrow>${mathml(nodes ?? [])}</mrow>`;

/** An equation's pieces as MathML. */
export function mathml(nodes: DocxMath[]): string {
  return nodes.map(node).join("");
}

function node(n: DocxMath): string {
  switch (n.t) {
    case "r":
      return tokens(n);
    case "f":
      return `<mfrac${n.type === "noBar" ? ' linethickness="0"' : ""}>${row(n.num)}${row(n.den)}</mfrac>`;
    case "s": {
      const e = row(n.e);
      if (n.pre) return `<mmultiscripts>${e}<mprescripts></mprescripts>${row(n.sub)}${row(n.sup)}</mmultiscripts>`;
      if (n.sub && n.sup) return `<msubsup>${e}${row(n.sub)}${row(n.sup)}</msubsup>`;
      if (n.sub) return `<msub>${e}${row(n.sub)}</msub>`;
      return `<msup>${e}${row(n.sup)}</msup>`;
    }
    case "nary": {
      const op = `<mo largeop="true" movablelimits="false">${esc(n.chr)}</mo>`;
      const [both, under, over] = n.limits ? ["munderover", "munder", "mover"] : ["msubsup", "msub", "msup"];
      const base =
        n.sub && n.sup
          ? `<${both}>${op}${row(n.sub)}${row(n.sup)}</${both}>`
          : n.sub
            ? `<${under}>${op}${row(n.sub)}</${under}>`
            : n.sup
              ? `<${over}>${op}${row(n.sup)}</${over}>`
              : op;
      return `<mrow>${base}${row(n.e)}</mrow>`;
    }
    case "func":
      // U+2061 FUNCTION APPLICATION: `sin x` is sin applied to x.
      return `<mrow>${row(n.name)}<mo>\u2061</mo>${row(n.e)}</mrow>`;
    case "lim":
      return n.below ? `<munder>${row(n.e)}${row(n.lim)}</munder>` : `<mover>${row(n.e)}${row(n.lim)}</mover>`;
    case "rad":
      return n.deg ? `<mroot>${row(n.e)}${row(n.deg)}</mroot>` : `<msqrt>${mathml(n.e)}</msqrt>`;
    case "d": {
      const open = n.open ? `<mo fence="true">${esc(n.open)}</mo>` : "";
      const close = n.close ? `<mo fence="true">${esc(n.close)}</mo>` : "";
      return `<mrow>${open}${mathml(n.e)}${close}</mrow>`;
    }
    case "m": {
      const rows = n.rows.map(
        (r) =>
          `<mtr>${r
            .map((c, i) => {
              const align = n.align[i];
              const style = align === "left" || align === "right" ? ` style="text-align:${align}"` : "";
              return `<mtd${style}>${mathml(c)}</mtd>`;
            })
            .join("")}</mtr>`,
      );
      return `<mtable>${rows.join("")}</mtable>`;
    }
    case "acc":
      return `<mover accent="true">${row(n.e)}<mo>${esc(SPACING[n.chr] ?? n.chr)}</mo></mover>`;
    case "bar":
      return n.top
        ? `<mover accent="true">${row(n.e)}<mo>¯</mo></mover>`
        : `<munder accentunder="true">${row(n.e)}<mo>_</mo></munder>`;
    case "groupChr":
      return n.top
        ? `<mover>${row(n.e)}<mo>${esc(n.chr)}</mo></mover>`
        : `<munder>${row(n.e)}<mo>${esc(n.chr)}</mo></munder>`;
    case "box": {
      // MathML Core has no `menclose`; browsers that don't draw it keep the content.
      const notation =
        n.strike === "both"
          ? "updiagonalstrike downdiagonalstrike"
          : n.strike === "bltr"
            ? "updiagonalstrike"
            : "downdiagonalstrike";
      return `<menclose notation="${notation}">${mathml(n.e)}</menclose>`;
    }
    default:
      return "";
  }
}
