// A document as static HTML for the web: what a page puts in its server-rendered HTML so crawlers, link previews and
// readers without JavaScript get the document's text and formatting, and what a visitor sees before the engine has
// drawn it. Written from the DOCX model (the laid-out pages, as Typst set them) by flow.ts, the clipboard's writer, so
// nothing a document writes reaches the page as markup: Typst's own HTML export passes `html.elem` through as written
// (scripts, handlers), and a document is model-written, untrusted text. Equations are MathML, pictures `<img>`s.

import { base64, createFlow, css, esc, type FlowWeb, linear, plainText, pt, runText } from "./flow";
import { mathml } from "./mathml";
import type { DocxBlock, DocxMathRun, DocxModel, DocxPictureData } from "./model";

/** A picture of a document, for {@link StaticHtmlOptions.picture} to give a URL. @beta */
export interface StaticHtmlPicture {
  /** Its index among the document's pictures. */
  index: number;
  /** The picture as PNG. */
  png: Uint8Array;
  /** The picture as SVG. */
  svg: string;
  /** Its width, in points. */
  width: number;
  /** Its height, in points. */
  height: number;
  /** Its description (an image's `alt`), else the text drawn in it, or `""`. */
  alt: string;
}

/** How {@link writeStaticHtml} writes a document. @beta */
export interface StaticHtmlOptions {
  /**
   * A picture's URL (an image, a CeTZ drawing, a box Typst drew with rounded corners), or `null` to leave it out.
   * Default: the PNG as a `data:` URL, in the HTML itself. Give your own to keep large pictures out of the page: store
   * the PNG (or SVG) and return where it is served. The URL is escaped, not checked: it is yours.
   */
  picture?: (picture: StaticHtmlPicture) => string | null;
}

/** A document as {@link writeStaticHtml} writes it: its HTML, text, title and summary. @beta */
export interface StaticHtmlDocument {
  /**
   * The document as HTML: a `<div>` for each page size (a white page of the document's width, its margins as padding),
   * holding headings, paragraphs, lists, tables, MathML equations and pictures, styled inline. No scripts, no event
   * handlers, no stylesheets, no classes; links only to `http:`, `https:`, `mailto:` and `tel:` URLs.
   */
  html: string;
  /** The document's text: paragraphs on lines, a table's cells apart by tabs, equations as linear text (`x^2`). */
  text: string;
  /**
   * Its title, for a `<title>`: its first top-level heading's text, unless text set larger than its first heading (or,
   * without headings, than its body) comes before it; `null` without either.
   */
  title: string | null;
  /**
   * The start of its text after the title, about 160 characters cut at a word, for a `<meta name="description">`;
   * `""` when it has none.
   */
  description: string;
}

/** A picture's alternative: its description, else the text drawn in it (a flash card's words, a diagram's labels). */
const pictureAlt = (model: DocxModel, index: number): string =>
  model.pictures?.[index]?.alt || model.pictures?.[index]?.text || "";

/** A language tag, as BCP 47 writes it: nothing else goes into a `lang` attribute. */
const LANG = /^[a-z]{2,3}(-[a-z0-9]{1,8})*$/i;

/** What a browser reads and a paste would drop or misread, for {@link writeStaticHtml}'s flow. */
const webFlow = (model: DocxModel): FlowWeb => ({
  // A picture without a description reads as the text drawn in it, for a crawler or a screen reader.
  alt: (index) => pictureAlt(model, index),
  // A picture wider than the screen shrinks to fit, its height following.
  size: (width) => `width:${pt(width)};max-width:100%;height:auto`,
  // Where Typst put a block (a centred table, a figure), but never so far right that it leaves a screen narrower than
  // the page; and no wider than the screen.
  shift: (x, width) => `${x > 0 ? `max(0px,min(${pt(x)},calc(100% - ${pt(width)})))` : "0pt"};max-width:100%`,
  attrs: ({ lang, rtl }) => (lang && LANG.test(lang) ? ` lang="${lang}"` : "") + (rtl ? ' dir="rtl"' : ""),
});

/** About how long a search result's snippet is. */
const DESCRIPTION = 160;

/** What a title or description is read from: a paragraph, or a picture's alternative, in reading order. */
interface Line {
  text: string;
  /** Its largest text size in points; 0 for a picture. */
  size: number;
  heading?: number;
}

/** The document's paragraphs and pictures as lines, in reading order (a table's cells and columns included). */
const lines = (model: DocxModel): Line[] => {
  const pictureText = (index: number) => pictureAlt(model, index);
  const out: Line[] = [];
  const walk = (blocks: readonly DocxBlock[]) => {
    for (const b of blocks) {
      if (b.type === "p") {
        const text = b.runs
          .map((r) => runText(r, pictureText))
          .join("")
          .replace(/\s+/g, " ")
          .trim();
        const size = Math.max(0, ...b.runs.map((r) => ("size" in r && !("gap" in r) ? r.size : 0)));
        if (text) out.push({ text, size, ...(b.heading ? { heading: b.heading } : {}) });
      } else if (b.type === "table") for (const r of b.rows) for (const c of r.cells) walk(c.blocks);
      else if (b.type === "columns") for (const c of b.columns) walk(c);
      else if (b.type === "drawing" && b.picture && !b.behind && !b.placed) {
        const text = pictureText(b.picture.index).replace(/\s+/g, " ").trim();
        if (text) out.push({ text, size: 0 });
      }
    }
  };
  for (const s of model.sections) walk(s.blocks);
  return out;
};

/**
 * The title and description. The title is the first top-level heading, unless text set larger stands before the first
 * heading (a worksheet's title is often big bold text, its headings its sections); the description is the text after
 * the title, headings left out, up to {@link DESCRIPTION}.
 */
const summary = (model: DocxModel): { title: string | null; description: string } => {
  const all = lines(model);
  const headings = all.filter((l) => l.heading);
  const top = Math.min(...headings.map((l) => l.heading as number));
  let title = headings.find((l) => l.heading === top);
  const first = headings[0];
  const lead = all.slice(0, first ? all.indexOf(first) : Math.min(all.length, 10));
  const largest = lead.reduce<Line | undefined>((a, l) => (!a || l.size > a.size ? l : a), undefined);
  // What it must be larger than: the first heading, or without headings the body text (the paragraphs' median size).
  const sizes = all
    .map((l) => l.size)
    .filter((n) => n > 0)
    .sort((a, b) => a - b);
  const bar = first ? first.size : (sizes[Math.floor((sizes.length - 1) / 2)] ?? 0);
  if (largest && largest.size > bar && largest.text.length <= 200) title = largest;
  let description = "";
  for (const l of all.slice(title ? all.indexOf(title) + 1 : 0)) {
    if (l.heading) continue;
    description = description ? `${description} ${l.text}` : l.text;
    if (description.length >= DESCRIPTION) break;
  }
  if (description.length > DESCRIPTION) {
    const cut = description.slice(0, DESCRIPTION - 1);
    const space = cut.lastIndexOf(" ");
    description = `${(space > DESCRIPTION / 2 ? cut.slice(0, space) : cut).replace(/[\s,;:.–—-]+$/u, "")}…`;
  }
  return { title: title?.text ?? null, description };
};

/**
 * Writes a DOCX model (engine-wasm's `compile_docx_model`, the document as Typst laid it out) as static HTML for a
 * web page: for crawlers and link previews, which run no JavaScript, and for the page before the engine has drawn the
 * document. `@typstream/node`'s `renderStaticHtml` compiles a document and calls it. Headers, footers, page numbers
 * and what `place` put on a page aren't in it, as in a paste.
 * @beta
 */
export const writeStaticHtml = (
  model: DocxModel,
  pictures: readonly DocxPictureData[],
  options: StaticHtmlOptions = {},
): StaticHtmlDocument => {
  const src = (index: number): string | null => {
    const data = pictures[index];
    const meta = model.pictures?.[index];
    if (!data) return null;
    if (!options.picture) return `data:image/png;base64,${base64(data.png)}`;
    return options.picture({
      index,
      png: data.png,
      svg: data.svg,
      width: meta?.width ?? 0,
      height: meta?.height ?? 0,
      alt: pictureAlt(model, index),
    });
  };
  const flow = createFlow(model, {
    web: webFlow(model),
    src,
    math: (r: DocxMathRun) => {
      // The linear text (`x^2`) as its label: what a screen reader or a crawler that skips MathML reads. No
      // font-family: a visitor rarely has the document's math font, and browsers' `math` family draws MathML better
      // than a text font would.
      const style = `font-size:${pt(r.size)}${css("color", r.color)}`;
      const display = r.display ? ' display="block"' : "";
      return `<math${display} aria-label="${esc(linear(r.math))}" style="${style}">${mathml(r.math)}</math>`;
    },
  });
  const html = model.sections
    .map((s) => {
      const room = s.width - s.margin.left - s.margin.right;
      const { top, right, bottom, left } = s.margin;
      // The page as the paged view shows it, white with the document's margins, as wide as the document at most; on a
      // narrow screen its side margins shrink and a table too wide for it scrolls.
      const style = [
        "box-sizing:border-box",
        `max-width:${pt(s.width)}`,
        "margin:0 auto",
        `padding:${pt(top)} min(${pt(right)},5vw) ${pt(bottom)} min(${pt(left)},5vw)`,
        "background:#fff",
        "color:#000",
        "overflow-x:auto",
        "overflow-wrap:break-word",
      ];
      return `<div style="${style.join(";")}">${flow.blocks(s.blocks, room, false)}</div>`;
    })
    .join("");
  return { html, text: plainText(model, (index) => pictureAlt(model, index)), ...summary(model) };
};
