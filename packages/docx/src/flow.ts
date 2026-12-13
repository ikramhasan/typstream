// The DOCX model's flow as HTML, shared by the clipboard's HTML (clipboard.ts: what Google Docs, Word and LibreOffice
// keep of a paste) and static HTML for the web (static.ts: crawlers, and a page before the engine has drawn). Both are
// written here tag by tag from the model, so nothing a document writes reaches them as markup: text and every
// attribute value it can reach is escaped, colours must be hex, links only open a page or a mail. (Alignments, border
// styles, heading levels and spans are engine-wasm's own values, not a document's.) They differ in equations (Word's
// OMML and a picture, or MathML), pictures (where their source comes from) and a few web-only touches (`flavour`).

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
  DocxRule,
  DocxRun,
  DocxTable,
  DocxTextRun,
} from "./model";

export const esc = (s: string): string =>
  s.replace(/[&<>"]/g, (c) => (c === "&" ? "&amp;" : c === "<" ? "&lt;" : c === ">" ? "&gt;" : "&quot;"));
export const pt = (n: number): string => `${Math.round(n * 100) / 100}pt`;
/** Points as CSS pixels, for `width` and `height` attributes. */
export const px = (n: number): number => Math.round((n * 4) / 3);
/** A hex colour from the model, or `null`: engine-wasm writes six hex digits, and nothing else goes into a style. */
export const hex = (c: string | undefined): string | null => (c && /^[0-9a-f]{6}$/i.test(c) ? c : null);
/** `;property:#colour` for a hex colour (see {@link hex}), or nothing. */
export const css = (property: string, c: string | undefined): string => (hex(c) ? `;${property}:#${c}` : "");
/** Only links that open a page or a mail: a program that trusts the HTML could run a `javascript:` one. */
export const SAFE_LINK = /^(https?:|mailto:|tel:)/i;

const BASE64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
/** Base64 without `btoa` or `Buffer`, which a worker or Node may lack. */
export const base64 = (bytes: Uint8Array): string => {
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
 * other Arial, but takes the first one of a list it knows. Word, LibreOffice and browsers take the first installed.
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
export const linear = (nodes: DocxMath[]): string =>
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

/** Extra spacing a block gets in HTML: a cell's margin below its last block. */
type Spaced = { after?: number };

/** How a flow is written: the parts the clipboard's HTML and the web's differ in. */
export interface FlowOptions {
  /**
   * What a browser reads and a paste would drop or misread (static.ts): `lang` and `dir`, pictures and tables that
   * shrink to fit, a picture's alternative text. Left out of the clipboard's HTML, and of its chunk.
   */
  web?: FlowWeb;
  /** A picture's `src`, by its index in the model's pictures; `null` leaves it out. */
  src(index: number): string | null;
  /** An equation as HTML. `helpers` are the flow's own, for its font and pictures. */
  math(r: DocxMathRun, helpers: FlowHelpers): string;
}

/** The web's touches to a flow (static.ts). */
export interface FlowWeb {
  /** A picture's alternative text when it has no description. */
  alt(index: number): string;
  /** A picture's size in its style. */
  size(width: number): string;
  /** A block's left offset, and what more its style gets: where Typst put it, without leaving a narrow screen. */
  shift(x: number, width: number): string;
  /** Attributes of a run or paragraph: its language and direction. */
  attrs(of: { lang?: string; rtl?: boolean }): string;
}

/** What an equation's writer may use of the flow. */
export interface FlowHelpers {
  /** A run's `font-family`, safe in an attribute. */
  family(font: number): string;
  /**
   * A picture as an `<img>` at its size, or `""` when it has no source; `below`: how far its bottom is below the
   * baseline.
   */
  image(index: number, width: number, height: number, alt: string, below?: number): string;
}

/** Writes a model's blocks as HTML: one {@link FlowOptions} for the whole model. */
export const createFlow = (model: DocxModel, options: FlowOptions) => {
  const { web } = options;
  const font = (i: number) => model.fonts[i] ?? { name: "serif", bold: false, italic: false, nbsp: 0.25 };
  const family = (i: number) => {
    const { name } = font(i);
    // A font's name is the file's (a document can only pick fonts the engine has), but it goes into a CSS string in an
    // attribute: only characters that can end neither.
    return `'${name.replace(/[^\p{L}\p{N} _.+-]/gu, "")}', ${fallback(name)}`;
  };

  const runStyle = (r: DocxTextRun | DocxGapRun) => {
    const f = font(r.font);
    const deco = [r.underline && "underline", "strike" in r && r.strike && "line-through"].filter(Boolean);
    return (
      `font-family:${family(r.font)};font-size:${pt(r.size)};font-weight:${f.bold ? 700 : 400};` +
      `font-style:${f.italic ? "italic" : "normal"}${css("color", "color" in r ? r.color : undefined)}` +
      `${css("background-color", r.fill)}${deco.length ? `;text-decoration:${deco.join(" ")}` : ""}` +
      css("text-decoration-color", r.underlineColor)
    );
  };

  const image = (index: number, width: number, height: number, alt: string, below?: number) => {
    const src = options.src(index);
    if (!src) return "";
    if (web && !alt) alt = web.alt(index);
    // Width and height as attributes too: Docs and Word size an image from either, browsers keep its room before it
    // loads.
    const align = below === undefined ? "" : `vertical-align:${pt(-below)};`;
    const size = web ? web.size(width) : `width:${pt(width)};height:${pt(height)}`;
    return (
      `<img src="${esc(src)}" width="${px(width)}" height="${px(height)}" ` +
      `style="${align}${size}" alt="${esc(alt)}">`
    );
  };

  const helpers: FlowHelpers = { family, image };
  const attrs = web ? web.attrs : () => "";

  const run = (r: DocxRun): string => {
    // A paste has no tab stops, and how far one goes depends on what comes before it: a space, which never makes
    // a line too long for its cell (a rubric's row of checkboxes).
    if ("tab" in r) return " ";
    if ("break" in r) return "<br>";
    if ("math" in r) return options.math(r, helpers);
    if ("gap" in r) {
      const picture = r.picture && model.pictures?.[r.picture.index];
      if (r.picture && picture) {
        const img = image(r.picture.index, r.gap, picture.height, picture.alt ?? "", r.picture.y + picture.height);
        if (img) return img;
      }
      // No-break spaces as wide as the gap: a blank stays a blank (underlined), a gap a gap; one narrower than half a
      // space (beside an equation) is none. Google Docs drops spaces at a paragraph's end: a word joiner after them
      // keeps them.
      const n = Math.round(r.gap / (font(r.font).nbsp * r.size || r.size / 4));
      if (n === 0 && !r.underline) return "";
      return `<span style="${runStyle(r)}">${"&nbsp;".repeat(Math.max(1, n))}${r.underline ? "&#x2060;" : ""}</span>`;
    }
    if (r.field) return "";
    let html = `<span${attrs(r)} style="${runStyle(r)}">${esc(r.text)}</span>`;
    if (r.script === "superscript") html = `<sup>${html}</sup>`;
    if (r.script === "subscript") html = `<sub>${html}</sub>`;
    if (r.link && SAFE_LINK.test(r.link)) html = `<a href="${esc(r.link)}">${html}</a>`;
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
    return `<${tag}${attrs(p)} style="${paragraphStyle(p)}">${p.runs.map(run).join("") || "&nbsp;"}</${tag}>`;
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
    return `<p${attrs(p)} style="${paragraphStyle(p, indent)}">${run(labelRun)}${pad}${p.runs.map(run).join("")}</p>`;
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
        s.push(b ? `border-${at}:${pt(b.width)} ${b.style ?? "solid"} #${hex(b.color)}` : `border-${at}:none`);
      }
      const span = (c.span ? ` colspan="${c.span}"` : "") + (c.rowSpan ? ` rowspan="${c.rowSpan}"` : "");
      const content = blocks(
        c.blocks,
        w - 2 * pad,
        true,
        Math.max(0, c.margins.top - pad),
        Math.max(0, c.margins.bottom - pad),
      );
      return `<td${span} width="${px(w)}" style="${s.join(";")}${css("background-color", c.fill)}">${content || "&nbsp;"}</td>`;
    };
    const rows = t.rows.map((r) => `<tr>${r.cells.map(td).join("")}</tr>`).join("");
    const cols = t.columns.map((w) => `<col width="${px(w)}" style="width:${pt(w)}">`).join("");
    // A table in a cell: Docs ignores its width in points, but keeps a share of the cell's.
    const size = nested
      ? `width:${Math.min(100, Math.round((width / Math.max(1, room)) * 100))}%`
      : `width:${pt(width)};margin-left:${web ? web.shift(t.indent, width) : pt(t.indent)}`;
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
    s.push("border:none", `border-top:${pt(r.thickness)} solid #${hex(r.color) ?? "000000"}`, "height:0");
    return `<hr style="${s.join(";")}">`;
  };

  const drawing = (d: DocxDrawing & Spaced) => {
    // A page's background and what `place` put somewhere on a page: neither is in the flow a paste makes.
    if (d.behind || d.placed) return "";
    const s = ["margin:0", `margin-top:${pt(d.before ?? 0)}`, "line-height:normal"];
    if (d.after) s.push(`margin-bottom:${pt(d.after)}`);
    const picture = d.picture && model.pictures?.[d.picture.index];
    const img = d.picture && picture ? image(d.picture.index, picture.width, picture.height, picture.alt ?? "") : "";
    if (!d.picture || !picture || !img) return `<p style="${s.join(";")};height:${pt(d.height)}"></p>`;
    const x = Math.max(0, d.indent + d.picture.x);
    s.push(`margin-left:${web ? web.shift(x, picture.width) : pt(x)}`);
    return `<p style="${s.join(";")}">${img}</p>`;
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

  return { blocks };
};

/**
 * A run's text: a blank's line as underscores, a gap a space, an equation as linear text. `pictureText` reads a picture
 * in the line (static HTML's text reads what it shows; the clipboard's leaves it out).
 */
export const runText = (r: DocxRun, pictureText?: (index: number) => string): string => {
  if ("tab" in r) return "\t";
  if ("break" in r) return "\n";
  if ("math" in r) return linear(r.math);
  if ("gap" in r) {
    if (r.picture) return pictureText?.(r.picture.index) ?? "";
    if (r.underline) return "_".repeat(Math.max(3, Math.round(r.gap / (r.size / 2))));
    // A gap narrower than a space (beside an equation) is none.
    return r.gap < r.size / 5 ? "" : " ";
  }
  return r.field ? "" : r.text;
};

/**
 * The document's text: paragraphs and table rows on lines, cells apart by tabs, list items with their labels. A
 * picture is its description, or what `pictureText` reads of it (static HTML: the text drawn in it too).
 */
export const plainText = (model: DocxModel, pictureText?: (index: number) => string): string => {
  const block = (b: DocxBlock): string => {
    switch (b.type) {
      case "p": {
        const text = b.runs
          .map((r) => runText(r, pictureText))
          .join("")
          .replace(/ +$/gm, "");
        return b.list ? `${b.list.label} ${text}` : text;
      }
      case "table":
        return b.rows
          .map((r) => r.cells.map((c) => c.blocks.map(block).filter(Boolean).join(" ")).join("\t"))
          .join("\n");
      case "rule":
        return b.writable ? "_".repeat(40) : "";
      case "drawing":
        if (b.behind || b.placed || !b.picture) return "";
        return pictureText ? pictureText(b.picture.index) : model.pictures?.[b.picture.index]?.alt || "";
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
