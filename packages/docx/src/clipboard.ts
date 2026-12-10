// A document for the clipboard: the DOCX model (engine-wasm's `compile_docx_model` with `equation_pictures`) as the
// HTML Google Docs, Word and LibreOffice read from a paste, and as plain text. What survives a paste was measured in
// spikes/clipboard (Google Docs and LibreOffice, 2026-12): inline styles only (a paste drops stylesheets), sizes in
// points, headings as <h1>–<h6>, lists as <ol>/<ul>, tables with their borders and fills, pictures as `data:` PNGs.
// Equations are Word's own clipboard markup, OMML in a conditional comment Word reads, with a picture of Typst's
// drawing after it for the others: they keep only the text of MathML.

import { omml } from "./math";
import type {
  DocxBlock,
  DocxCell,
  DocxColumns,
  DocxDrawing,
  DocxGapRun,
  DocxMath,
  DocxMathRun,
  DocxModel,
  DocxParagraph,
  DocxPictureData,
  DocxRule,
  DocxRun,
  DocxTable,
  DocxTextRun,
} from "./model";

/** A document as {@link writeClipboard} writes it, for the clipboard's `text/html` and `text/plain`. @public */
export interface ClipboardDocument {
  /** HTML for `text/html`: what Google Docs, Word and LibreOffice read from a paste, formatting and pictures in. */
  html: string;
  /** The document's text for `text/plain`: paragraphs on lines, a table's cells apart by tabs, equations as text. */
  text: string;
}

const esc = (s: string): string =>
  s.replace(/[&<>"]/g, (c) => (c === "&" ? "&amp;" : c === "<" ? "&lt;" : c === ">" ? "&gt;" : "&quot;"));
const pt = (n: number): string => `${Math.round(n * 100) / 100}pt`;
/** Points as CSS pixels, for `width` and `height` attributes. */
const px = (n: number): number => Math.round((n * 4) / 3);

const BASE64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
/** Base64 without `btoa` or `Buffer`, which a worker or Node may lack. */
const base64 = (bytes: Uint8Array): string => {
  let s = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i] as number;
    const b = bytes[i + 1];
    const c = bytes[i + 2];
    const n = (a << 16) | ((b ?? 0) << 8) | (c ?? 0);
    s += BASE64[n >> 18] + (BASE64[(n >> 12) & 63] as string);
    s += b === undefined ? "==" : (BASE64[(n >> 6) & 63] as string) + (c === undefined ? "=" : BASE64[n & 63]);
  }
  return s;
};

/** Sans-serif families by name: "Sans" in it, or a common one without (Google Fonts' most used). */
const SANS =
  /sans|grotesk|arial|helvetica|\binter\b|roboto(?! (serif|slab))|poppins|montserrat|\blato\b|raleway|nunito|oswald|ubuntu(?! mono)|rubik|figtree|manrope|outfit|lexend|barlow|karla|mulish|quicksand|josefin|archivo|heebo|cabin|dosis|exo\b|hind\b|kanit|mukta|prompt|questrial|varela|verdana|tahoma|segoe|calibri/i;

/**
 * A family Google Docs knows, after the document's own: Docs keeps only the families in its font menu and makes any
 * other Arial, but takes the first one of a list it knows. Word and LibreOffice take the first installed.
 */
const fallback = (name: string): string =>
  /\b(mono|code|courier|consol|inconsolata)/i.test(name)
    ? "'Courier New', monospace"
    : SANS.test(name)
      ? "Arial, sans-serif"
      : "'Times New Roman', serif";

/** Word's list formats as CSS `list-style-type`, and the `type` attribute an `<ol>` has for it. */
const LIST_STYLE: Record<string, [string, string]> = {
  decimal: ["decimal", "1"],
  lowerLetter: ["lower-alpha", "a"],
  upperLetter: ["upper-alpha", "A"],
  lowerRoman: ["lower-roman", "i"],
  upperRoman: ["upper-roman", "I"],
};

const ALIGN = { start: "left", center: "center", end: "right" } as const;

/** An operand in linear text: in parentheses unless it is a letter or a number. */
const operand = (nodes: DocxMath[]): string => {
  const s = linear(nodes);
  return /^(\p{L}|\d+(\.\d+)?)$/u.test(s) ? s : `(${s})`;
};

/** An equation as linear text (`1/2`, `x^2`, `(n+1)/2`), for plain text. */
const linear = (nodes: DocxMath[]): string =>
  nodes
    .map((n): string => {
      switch (n.t) {
        case "r":
          return n.text;
        case "f":
          return `${operand(n.num)}/${operand(n.den)}`;
        case "s": {
          const sub = n.sub ? `_${operand(n.sub)}` : "";
          const sup = n.sup ? `^${operand(n.sup)}` : "";
          return n.pre ? `${sub}${sup}${linear(n.e)}` : `${linear(n.e)}${sub}${sup}`;
        }
        case "nary":
          return `${n.chr}${n.sub ? `_${operand(n.sub)}` : ""}${n.sup ? `^${operand(n.sup)}` : ""} ${linear(n.e)}`;
        case "func":
          return `${linear(n.name)} ${linear(n.e)}`;
        case "lim":
          return `${linear(n.e)}_${operand(n.lim)}`;
        case "rad":
          return n.deg ? `root(${linear(n.deg)}, ${linear(n.e)})` : `√${operand(n.e)}`;
        case "d":
          return `${n.open}${linear(n.e)}${n.close}`;
        case "m":
          return `(${n.rows.map((r) => r.map(linear).join(", ")).join("; ")})`;
        default:
          return linear(n.e);
      }
    })
    .join("")
    .replace(/\s+/g, " ");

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

/** Extra spacing a block gets in HTML: a cell's margin below its last block. */
type Spaced = { after?: number };

/**
 * Writes a DOCX model as the clipboard's HTML and plain text: a copy of the document that keeps its formatting when
 * pasted into Google Docs, Word or LibreOffice. Pass the model engine-wasm's `compile_docx_model` wrote with
 * `equation_pictures`, so every equation has a picture: Docs and LibreOffice keep only the text of MathML. Word reads
 * the equations themselves (OMML), editable. What a paste can't keep: headers and footers, tab stops (a right-aligned
 * tab is a few spaces), pictures' vertical alignment in Google Docs (an inline equation sits on the baseline).
 * @beta
 */
export const writeClipboard = (model: DocxModel, pictures: readonly DocxPictureData[]): ClipboardDocument => {
  const font = (i: number) => model.fonts[i] ?? { name: "serif", bold: false, italic: false, nbsp: 0.25 };
  const family = (i: number) => {
    const { name } = font(i);
    return `'${name.replace(/'/g, "")}', ${fallback(name)}`;
  };

  const runStyle = (r: DocxTextRun | DocxGapRun) => {
    const f = font(r.font);
    const s = [`font-family:${family(r.font)}`, `font-size:${pt(r.size)}`];
    s.push(`font-weight:${f.bold ? 700 : 400}`, `font-style:${f.italic ? "italic" : "normal"}`);
    if ("color" in r && r.color) s.push(`color:#${r.color}`);
    if (r.fill) s.push(`background-color:#${r.fill}`);
    const deco = [r.underline && "underline", "strike" in r && r.strike && "line-through"].filter(Boolean);
    if (deco.length) s.push(`text-decoration:${deco.join(" ")}`);
    if (r.underlineColor) s.push(`text-decoration-color:#${r.underlineColor}`);
    return s.join(";");
  };

  /** A picture as a `data:` PNG at its size; `below`: how far its bottom is below the baseline. */
  const image = (index: number, width: number, height: number, alt: string, below?: number) => {
    const data = pictures[index];
    if (!data) return "";
    // Width and height as attributes too: Docs and Word size an image from either.
    const align = below === undefined ? "" : `vertical-align:${pt(-below)};`;
    return (
      `<img src="data:image/png;base64,${base64(data.png)}" width="${px(width)}" height="${px(height)}" ` +
      `style="${align}width:${pt(width)};height:${pt(height)}" alt="${esc(alt)}">`
    );
  };

  const math = (r: DocxMathRun) => {
    const text = linear(r.math);
    const style = `font-family:${family(r.font)};font-size:${pt(r.size)}${r.color ? `;color:#${r.color}` : ""}`;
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
  };

  const run = (r: DocxRun): string => {
    // A paste has no tab stops, and how far one goes depends on what comes before it: a space, which never makes
    // a line too long for its cell (a rubric's row of checkboxes).
    if ("tab" in r) return " ";
    if ("break" in r) return "<br>";
    if ("math" in r) return math(r);
    if ("gap" in r) {
      const picture = r.picture && model.pictures?.[r.picture.index];
      if (r.picture && picture && pictures[r.picture.index])
        return image(r.picture.index, r.gap, picture.height, picture.alt ?? "", r.picture.y + picture.height);
      // No-break spaces as wide as the gap: a blank stays a blank (underlined), a gap a gap; one narrower than half a
      // space (beside an equation) is none. Google Docs drops spaces at a paragraph's end: a word joiner after them
      // keeps them.
      const n = Math.round(r.gap / (font(r.font).nbsp * r.size || r.size / 4));
      if (n === 0 && !r.underline) return "";
      return `<span style="${runStyle(r)}">${"&nbsp;".repeat(Math.max(1, n))}${r.underline ? "&#x2060;" : ""}</span>`;
    }
    if (r.field) return "";
    let html = `<span style="${runStyle(r)}">${esc(r.text)}</span>`;
    if (r.script === "superscript") html = `<sup>${html}</sup>`;
    if (r.script === "subscript") html = `<sub>${html}</sub>`;
    // Only links that open a page or a mail: a program that trusts pasted HTML could run a `javascript:` one.
    if (r.link && /^(https?:|mailto:|tel:)/i.test(r.link)) html = `<a href="${esc(r.link)}">${html}</a>`;
    return html;
  };

  const paragraphStyle = (p: DocxParagraph & Spaced, indent = p.indent) => {
    const s = ["margin:0", `margin-top:${pt(p.before ?? 0)}`, `text-align:${ALIGN[p.align]}`];
    if (p.after) s.push(`margin-bottom:${pt(p.after)}`);
    // Typst's pitch is the line's height: Word reads `line-height` in points as exact spacing. A line only at least
    // that high (an equation, a picture in it) gets none: Google Docs made a display equation's line, given its
    // picture's height, several lines tall.
    if (!p.atLeast) s.push(`line-height:${pt(p.pitch)}`);
    if (indent.left) s.push(`margin-left:${pt(indent.left)}`);
    if (indent.right) s.push(`margin-right:${pt(indent.right)}`);
    if (indent.firstLine) s.push(`text-indent:${pt(indent.firstLine)}`);
    if (p.rtl) s.push("direction:rtl");
    if (p.pageBreak) s.push("page-break-before:always");
    return s.join(";");
  };

  const paragraph = (p: DocxParagraph & Spaced) => {
    const tag = p.heading ? `h${Math.min(6, p.heading)}` : "p";
    return `<${tag} style="${paragraphStyle(p)}">${p.runs.map(run).join("") || "&nbsp;"}</${tag}>`;
  };

  /** A list item whose labels no `<ol>` can number: its label written out, then a gap to its body, as Typst set it. */
  const labelled = (p: DocxParagraph & Spaced, label: string) => {
    const list = model.lists[p.list?.id ?? -1];
    if (!list) return paragraph(p);
    const first = p.runs.find((r): r is DocxTextRun => "text" in r);
    const labelRun: DocxTextRun = {
      text: label,
      font: list.labelFont ?? first?.font ?? 0,
      size: list.labelSize ?? first?.size ?? 11,
    };
    if (list.labelColor) labelRun.color = list.labelColor;
    const nbsp = (font(labelRun.font).nbsp || 0.25) * labelRun.size;
    const pad = "&nbsp;".repeat(Math.max(1, Math.round((list.bodyLeft - list.labelRight) / nbsp)));
    const indent = { left: list.bodyLeft, firstLine: list.labelLeft - list.bodyLeft };
    return `<p style="${paragraphStyle(p, indent)}">${run(labelRun)}${pad}${p.runs.map(run).join("")}</p>`;
  };

  const table = (t: DocxTable & Spaced, room: number, nested: boolean) => {
    const width = t.columns.reduce((a, b) => a + b, 0);
    // Google Docs gives a table one cell padding, the same on every side of every cell: the narrowest of the cells'
    // margins beside their content is every cell's, and what a margin above or below has beyond it is its
    // content's spacing.
    const cells = t.rows.flatMap((r) => r.cells);
    const pad = Math.max(0, Math.min(...cells.map((c) => Math.min(c.margins.left, c.margins.right))));
    const td = (c: DocxCell) => {
      const w = t.columns.slice(c.col, c.col + (c.span ?? 1)).reduce((a, b) => a + b, 0);
      const s = [`width:${pt(w)}`, `padding:${pt(pad)}`];
      s.push(`vertical-align:${c.valign === "center" ? "middle" : (c.valign ?? "top")}`);
      for (const at of ["top", "right", "bottom", "left"] as const) {
        const b = c.borders[at];
        s.push(b ? `border-${at}:${pt(b.width)} ${b.style ?? "solid"} #${b.color}` : `border-${at}:none`);
      }
      if (c.fill) s.push(`background-color:#${c.fill}`);
      const span = (c.span ? ` colspan="${c.span}"` : "") + (c.rowSpan ? ` rowspan="${c.rowSpan}"` : "");
      const content = blocks(
        c.blocks,
        w - 2 * pad,
        true,
        Math.max(0, c.margins.top - pad),
        Math.max(0, c.margins.bottom - pad),
      );
      return `<td${span} width="${px(w)}" style="${s.join(";")}">${content || "&nbsp;"}</td>`;
    };
    const rows = t.rows.map((r) => `<tr>${r.cells.map(td).join("")}</tr>`).join("");
    const cols = t.columns.map((w) => `<col width="${px(w)}" style="width:${pt(w)}">`).join("");
    // A table in a cell: Docs ignores its width in points, but keeps a share of the cell's.
    const size = nested
      ? `width:${Math.min(100, Math.round((width / Math.max(1, room)) * 100))}%`
      : `width:${pt(width)};margin-left:${pt(t.indent)}`;
    const after = t.after ? `;margin-bottom:${pt(t.after)}` : "";
    return (
      `<table width="${nested ? "100%" : px(width)}" cellspacing="0" cellpadding="0" ` +
      `style="border-collapse:collapse;${size};margin-top:${pt(t.before ?? 0)}${after}">` +
      `<colgroup>${cols}</colgroup><tbody>${rows}</tbody></table>`
    );
  };

  const rule = (r: DocxRule & Spaced) => {
    const s = ["margin:0", `margin-top:${pt((r.before ?? 0) + (r.writable ?? 0))}`];
    s.push(`margin-left:${pt(r.indent.left)}`, `margin-right:${pt(r.indent.right)}`);
    if (r.after) s.push(`margin-bottom:${pt(r.after)}`);
    s.push("border:none", `border-top:${pt(r.thickness)} solid #${r.color}`, "height:0");
    return `<hr style="${s.join(";")}">`;
  };

  const drawing = (d: DocxDrawing & Spaced) => {
    // A page's background and what `place` put somewhere on a page: neither is in the flow a paste makes.
    if (d.behind || d.placed) return "";
    const s = ["margin:0", `margin-top:${pt(d.before ?? 0)}`, "line-height:normal"];
    if (d.after) s.push(`margin-bottom:${pt(d.after)}`);
    const picture = d.picture && model.pictures?.[d.picture.index];
    if (!d.picture || !picture || !pictures[d.picture.index])
      return `<p style="${s.join(";")};height:${pt(d.height)}"></p>`;
    s.push(`margin-left:${pt(Math.max(0, d.indent + d.picture.x))}`);
    return `<p style="${s.join(";")}">${image(d.picture.index, picture.width, picture.height, picture.alt ?? "")}</p>`;
  };

  const columns = (c: DocxColumns & Spaced, room: number) => {
    const width = (room - c.gap * (c.columns.length - 1)) / Math.max(1, c.columns.length);
    const cells = c.columns
      .map((col, i) => {
        const pad = i ? `padding:0;padding-left:${pt(c.gap)}` : "padding:0";
        return `<td style="vertical-align:top;${pad}">${blocks(col, width, true)}</td>`;
      })
      .join("");
    const after = c.after ? `;margin-bottom:${pt(c.after)}` : "";
    return `<table width="100%" style="border-collapse:collapse;width:100%;margin-top:${pt(c.before ?? 0)}${after}"><tbody><tr>${cells}</tr></tbody></table>`;
  };

  /**
   * Items written of each list so far: the model puts an item's nested list, table or drawing between its items, which
   * ends an `<ol>`, so the next one starts at the item it begins with.
   */
  const written = new Map<number, number>();

  /** A list's items, and the paragraphs indented as their bodies between them, as an `<ol>` or `<ul>`. */
  const list = (all: (DocxBlock & Spaced)[], i: number): [string, number] => {
    const first = all[i] as DocxParagraph;
    const id = first.list?.id ?? -1;
    const l = model.lists[id];
    if (!l) return ["", i];
    let items = "";
    let k = i;
    for (let item = all[k]; item?.type === "p" && item.list?.id === id; item = all[k]) {
      let more = "";
      for (
        let next = all[k + 1];
        next?.type === "p" && !next.list && next.indent.left >= l.bodyLeft;
        next = all[k + 1]
      ) {
        more += paragraph({ ...next, indent: { left: 0, firstLine: 0 } });
        k++;
      }
      // The item's text in the <li> itself: Docs gives an <li> that starts with a <p> an empty line in a cell.
      items += `<li style="${paragraphStyle(item, { left: 0, firstLine: 0 })}">${item.runs.map(run).join("")}${more}</li>`;
      k++;
    }
    const before = written.get(id) ?? 0;
    written.set(id, before + all.slice(i, k).filter((b) => b.type === "p" && b.list?.id === id).length);
    const [style, type] = LIST_STYLE[l.format] ?? ["disc", ""];
    const tag = l.format === "bullet" ? "ul" : "ol";
    const attributes = tag === "ol" ? ` start="${l.start + before}" type="${type}"` : "";
    const css = `list-style-type:${style};margin:0;margin-top:${pt(first.before ?? 0)};padding-left:${pt(l.bodyLeft)}`;
    return [`<${tag}${attributes} style="${css}">${items}</${tag}>`, k - 1];
  };

  /**
   * Blocks in an area `room` points wide; in a cell (`nested`), its margins above and below as its first and last
   * blocks' spacing.
   */
  function blocks(all: DocxBlock[], room: number, nested: boolean, top = 0, bottom = 0): string {
    const spaced: (DocxBlock & Spaced)[] = all.map((b, i) => {
      if (i === 0 && i === all.length - 1) return { ...b, before: (b.before ?? 0) + top, after: bottom };
      if (i === 0) return { ...b, before: (b.before ?? 0) + top };
      if (i === all.length - 1) return { ...b, after: bottom };
      return b;
    });
    let html = "";
    for (let i = 0; i < spaced.length; i++) {
      const b = spaced[i] as DocxBlock & Spaced;
      if (b.type === "p" && b.list) {
        const format = model.lists[b.list.id]?.format ?? "none";
        if (format === "bullet" || format in LIST_STYLE) {
          const [html_, last] = list(spaced, i);
          html += html_;
          i = last;
        } else html += labelled(b, b.list.label);
      } else if (b.type === "p") html += paragraph(b);
      else if (b.type === "table") html += table(b, room, nested);
      else if (b.type === "rule") html += rule(b);
      else if (b.type === "drawing") html += drawing(b);
      else html += columns(b, room);
    }
    return html;
  }

  const body = model.sections.map((s) => blocks(s.blocks, s.width - s.margin.left - s.margin.right, false)).join("");
  // Word's clipboard HTML declares its namespaces on <html>: the OMML in conditional comments needs `m:`.
  const html =
    '<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" ' +
    'xmlns:m="http://schemas.microsoft.com/office/2004/12/omml" xmlns="http://www.w3.org/TR/REC-html40">' +
    `<head><meta charset="utf-8"></head><body><!--StartFragment-->${body}<!--EndFragment--></body></html>`;
  return { html, text: plainText(model) };
};

/** A run's text: a blank's line as underscores, a gap a space, an equation as linear text. */
const runText = (r: DocxRun): string => {
  if ("tab" in r) return "\t";
  if ("break" in r) return "\n";
  if ("math" in r) return linear(r.math);
  if ("gap" in r) {
    if (r.picture) return "";
    if (r.underline) return "_".repeat(Math.max(3, Math.round(r.gap / (r.size / 2))));
    // A gap narrower than a space (beside an equation) is none.
    return r.gap < r.size / 5 ? "" : " ";
  }
  return r.field ? "" : r.text;
};

/** The document's text: paragraphs and table rows on lines, cells apart by tabs, list items with their labels. */
const plainText = (model: DocxModel): string => {
  const block = (b: DocxBlock): string => {
    switch (b.type) {
      case "p": {
        const text = b.runs.map(runText).join("").replace(/ +$/gm, "");
        return b.list ? `${b.list.label} ${text}` : text;
      }
      case "table":
        return b.rows
          .map((r) => r.cells.map((c) => c.blocks.map(block).filter(Boolean).join(" ")).join("\t"))
          .join("\n");
      case "rule":
        return b.writable ? "_".repeat(40) : "";
      case "drawing":
        return b.behind || b.placed ? "" : (b.picture && model.pictures?.[b.picture.index]?.alt) || "";
      case "columns":
        return b.columns.map((c) => c.map(block).join("\n")).join("\n");
    }
  };
  return model.sections
    .flatMap((s) => s.blocks.map(block))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
};
