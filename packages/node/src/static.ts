// renderStaticHtml(): a finished document as static HTML for a web page's server render, so crawlers, link previews
// and readers without JavaScript get its text and formatting, and visitors see it before the engine has drawn it
// (`<Typstream staticHtml>`). The HTML is written from the DOCX model (the laid-out pages) by @typstream/docx's
// `writeStaticHtml`, never from Typst's HTML export, which passes `html.elem` through as written: a model-written
// document could put a script in a page that way.

import { type Diagnostic, hasErrors, normalizeDiagnostics } from "@typstream/core";
import { type StaticHtmlPicture, writeStaticHtml } from "@typstream/docx/static";
import { DOCX_MARGIN_PROBE } from "@typstream/engine/server";
import { heal } from "@typstream/heal";
import { compileOnce, type DocumentOptions } from "./engine";
import { pluginSetup } from "./plugins";

export type { StaticHtmlPicture };

/** How {@link renderStaticHtml} heals the document and where its pictures go. @beta */
export interface StaticHtmlRenderOptions extends DocumentOptions {
  /**
   * Heal the document in final mode first, as `<Typstream>` does before it compiles (the plugins' heal rules
   * included, lint fixes such as Markdown `**bold**` applied, a Markdown fence around it removed), so the HTML shows
   * what visitors see. Default true; `false` compiles the source as it is.
   */
  heal?: boolean;
  /**
   * Where pictures (images, CeTZ drawings, boxes Typst drew with rounded corners) go: `"inline"` (default) as `data:`
   * PNGs in the HTML, `"omit"` left out, or a function that stores one (its PNG or SVG) and returns its URL, or `null`
   * to leave it out. A picture's alternative text is its description, else the text drawn in it.
   */
  pictures?: "inline" | "omit" | ((picture: StaticHtmlPicture) => string | null | Promise<string | null>);
}

/**
 * What {@link renderStaticHtml} returns: with `ok`, the HTML, the document's text, title and description, and the
 * source it compiled; otherwise the errors that stopped the compile. `ms` is wall-clock milliseconds either way.
 * @beta
 */
export type StaticHtmlResult =
  | {
      ok: true;
      /**
       * The document as HTML: a `<div>` per page size (a white page of the document's width) with headings,
       * paragraphs, lists, tables, MathML equations and pictures, styled inline. No scripts, event handlers,
       * stylesheets or classes; links only to `http:`, `https:`, `mailto:` and `tel:` URLs. Pass it to
       * `<Typstream staticHtml>`, or put it in the element you mount on inside `<div data-typstream-static>`.
       */
      html: string;
      /** The document's text: paragraphs on lines, a table's cells apart by tabs, equations as linear text. */
      text: string;
      /** Its title (its first top-level heading, or larger text before the first heading), or `null`. */
      title: string | null;
      /** The start of its text after the title, about 160 characters, for a `<meta name="description">`. */
      description: string;
      /** The source it compiled: the document healed (unless `heal: false`). */
      source: string;
      /** Typst's warnings. */
      diagnostics: Diagnostic[];
      ms: number;
    }
  | { ok: false; diagnostics: Diagnostic[]; ms: number };

/**
 * Renders a finished document as static HTML for a web page's server render: headings, paragraphs, lists, tables,
 * equations (MathML) and pictures, as the document was laid out, for search engines, link previews and readers
 * without JavaScript, and for `<Typstream staticHtml>` to show until the engine has drawn the document. Written by
 * typstream tag by tag from the laid-out pages, so a document can't put markup (a script, an event handler) in the
 * page, whatever its Typst writes. Compiles with `inputs` (answers stay hidden unless you show them) and `plugins`, as
 * `render` does. Never throws for a broken document: `ok: false` and its errors. Render once when the document is
 * saved, and store the result: a compile takes tens to hundreds of milliseconds.
 *
 * @example
 * ```ts
 * const page = await renderStaticHtml(source, { plugins: [edu, universe] });
 * if (page.ok) await save({ source, html: page.html, title: page.title, description: page.description });
 * ```
 * @beta
 */
export const renderStaticHtml = async (
  source: string,
  options: StaticHtmlRenderOptions = {},
): Promise<StaticHtmlResult> => {
  const t0 = performance.now();
  let text = source;
  if (options.heal !== false) {
    const setup = pluginSetup(options.plugins, {});
    text = heal(source, {
      final: true,
      ...(setup.handlers.length ? { handlers: setup.handlers } : {}),
      ...(Object.keys(setup.lint).length ? { lint: setup.lint } : {}),
    }).source;
  }
  // Laid-out pages don't keep their margins: the probe records them where the document ends.
  const compiled = await compileOnce(text + DOCX_MARGIN_PROBE, "docx", options);
  const diagnostics = normalizeDiagnostics(compiled.diagnostics);
  const r = compiled.result;
  if (!compiled.ok || !r?.model || hasErrors(diagnostics))
    return { ok: false, diagnostics, ms: performance.now() - t0 };
  const model = JSON.parse(r.model);
  const pictures = r.pictures ?? [];
  const choice = options.pictures ?? "inline";
  let picture: ((p: StaticHtmlPicture) => string | null) | undefined;
  if (choice === "omit") picture = () => null;
  else if (typeof choice === "function") {
    // Only the pictures the HTML shows go to the function (not a page's background, say): a first write finds them.
    const shown = new Map<number, StaticHtmlPicture>();
    writeStaticHtml(model, pictures, {
      picture: (p) => {
        shown.set(p.index, p);
        return null;
      },
    });
    const urls = new Map<number, string | null>();
    await Promise.all([...shown.values()].map(async (p) => urls.set(p.index, await choice(p))));
    picture = (p) => urls.get(p.index) ?? null;
  }
  const page = writeStaticHtml(model, pictures, picture ? { picture } : {});
  return { ok: true, ...page, source: text, diagnostics, ms: performance.now() - t0 };
};
