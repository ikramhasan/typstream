// A document for the clipboard: the DOCX model (engine-wasm's `compile_docx_model` with `equation_pictures`) as the
// HTML Google Docs, Word and LibreOffice read from a paste, and as plain text. What survives a paste was measured in
// spikes/clipboard (Google Docs and LibreOffice, 2026-12): inline styles only (a paste drops stylesheets), sizes in
// points, headings as <h1>–<h6>, lists as <ol>/<ul>, tables with their borders and fills, pictures as `data:` PNGs.
// Equations are Word's own clipboard markup, OMML in a conditional comment Word reads, with a picture of Typst's
// drawing after it for the others: they keep only the text of MathML. The flow itself is flow.ts, which static.ts
// writes for the web too.

import { base64, createFlow, css, esc, linear, plainText, pt } from "./flow";
import { omml } from "./math";
import type { DocxMath, DocxMathRun, DocxModel, DocxPictureData } from "./model";

/** A document as {@link writeClipboard} writes it, for the clipboard's `text/html` and `text/plain`. @public */
export interface ClipboardDocument {
  /** HTML for `text/html`: what Google Docs, Word and LibreOffice read from a paste, formatting and pictures in. */
  html: string;
  /** The document's text for `text/plain`: paragraphs on lines, a table's cells apart by tabs, equations as text. */
  text: string;
}

/** Math text, scripts and delimiters only: an equation text can show as Typst sets it, without a picture. */
const textual = (nodes: DocxMath[]): boolean =>
  nodes.every(
    (n) =>
      n.t === "r" ||
      (n.t === "d" && textual(n.e)) ||
      (n.t === "s" && !n.pre && textual(n.e) && textual(n.sub ?? []) && textual(n.sup ?? [])),
  );

/** Operators set apart by spaces, as Typst spaces relations and binary operators. */
const SPACED = /^[=<>≤≥≠≈≡→⇒⇔+\-−×÷±∓·]$/u;

/** Textual math as HTML: letters in italic (as Typst sets variables), scripts raised or lowered. */
const mathHtml = (nodes: DocxMath[]): string =>
  nodes
    .map((n, i): string => {
      if (n.t === "d") return `${esc(n.open)}${mathHtml(n.e)}${esc(n.close)}`;
      if (n.t === "s")
        return `${mathHtml(n.e)}${n.sub ? `<sub>${mathHtml(n.sub)}</sub>` : ""}${n.sup ? `<sup>${mathHtml(n.sup)}</sup>` : ""}`;
      if (n.t !== "r") return "";
      if (n.nor) return esc(n.text);
      const upright = n.sty === "p" || n.sty === "b";
      // What comes before: nothing, an operator or an opening delimiter make an operator a sign (`-3`, `= -3`, `(-x`).
      const last = nodes[i - 1];
      let before = !last ? "" : last.t === "r" ? last.text.trim().slice(-1) || "x" : "x";
      return [...n.text.matchAll(/\p{L}|\s+|./gu)]
        .map(([c]) => {
          // A space Typst set, before a unit or a word (`5 "cm"`), stays one.
          if (/^\s+$/.test(c)) return " ";
          const sign = before === "" || SPACED.test(before) || /[([{,]/.test(before);
          before = c;
          if (/\p{L}/u.test(c)) return upright ? esc(c) : `<i>${esc(c)}</i>`;
          if (SPACED.test(c) && !sign) return ` ${esc(c)} `;
          return c === "," ? ", " : esc(c);
        })
        .join("");
    })
    .join("")
    .replace(/ {2,}/g, " ")
    .trim();

/**
 * Writes a DOCX model as the clipboard's HTML and plain text: a copy of the document that keeps its formatting when
 * pasted into Google Docs, Word or LibreOffice. Pass the model engine-wasm's `compile_docx_model` wrote with
 * `equation_pictures`, so every equation has a picture: Docs and LibreOffice keep only the text of MathML. Word reads
 * the equations themselves (OMML), editable. What a paste can't keep: headers and footers, tab stops (a right-aligned
 * tab is a few spaces), pictures' vertical alignment in Google Docs (an inline equation sits on the baseline).
 * @beta
 */
export const writeClipboard = (model: DocxModel, pictures: readonly DocxPictureData[]): ClipboardDocument => {
  const flow = createFlow(model, {
    src: (index) => {
      const data = pictures[index];
      return data ? `data:image/png;base64,${base64(data.png)}` : null;
    },
    math: (r: DocxMathRun, { family, image }) => {
      const text = linear(r.math);
      const style = `font-family:${family(r.font)};font-size:${pt(r.size)}${css("color", r.color)}`;
      // Word's own clipboard HTML for an equation: OMML in a conditional comment Word reads, and for every other
      // program (to which `<![if …]>` is nothing) what comes after it.
      const o = `<m:oMath>${omml(r.math, "")}</m:oMath>`;
      const word = `<!--[if gte msEquation 12]>${r.display ? `<m:oMathPara>${o}</m:oMathPara>` : o}<![endif]-->`;
      // An inline equation of letters, numbers and scripts as text: Google Docs puts a picture's bottom on the
      // baseline, which raises one of `6` or `x^2` above the text around it.
      if (!r.display && textual(r.math))
        return `${word}<![if !msEquation]><span style="${style}">${mathHtml(r.math)}</span><![endif]>`;
      const picture = r.picture && model.pictures?.[r.picture.index];
      // Inline, the picture's baseline on the text's (Google Docs ignores it); display, the paragraph's only run.
      const drawn =
        r.picture && picture
          ? image(
              r.picture.index,
              picture.width,
              picture.height,
              text,
              r.display ? undefined : r.picture.y + picture.height,
            )
          : "";
      return `${word}<![if !msEquation]>${drawn || `<span style="${style}">${esc(text)}</span>`}<![endif]>`;
    },
  });
  const body = model.sections
    .map((s) => flow.blocks(s.blocks, s.width - s.margin.left - s.margin.right, false))
    .join("");
  // Word's clipboard HTML declares its namespaces on <html>: the OMML in conditional comments needs `m:`.
  const html =
    '<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" ' +
    'xmlns:m="http://schemas.microsoft.com/office/2004/12/omml" xmlns="http://www.w3.org/TR/REC-html40">' +
    `<head><meta charset="utf-8"></head><body><!--StartFragment-->${body}<!--EndFragment--></body></html>`;
  return { html, text: plainText(model) };
};
