// Spike: a DOCX model (engine-wasm's `compile_docx_model`) as clipboard HTML, for a paste into Google Docs, Word or
// LibreOffice. Everything is inline styles in points: those programs drop stylesheets on paste.
//
// Options (to compare what survives a paste):
//   math: "mathml" | "omml" (Word's conditional OMML with a MathML fallback) | "text"
//   lists: "native" (<ol>/<ul>) | "literal" (labels as text)

import { omml } from "../../packages/docx/src/math.ts";

const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const pt = (n) => `${Math.round(n * 100) / 100}pt`;
const px = (n) => Math.round((n * 4) / 3);
const b64 = (bytes) => Buffer.from(bytes).toString("base64");

/** Word's list formats as CSS list-style-type. */
const LIST_STYLE = {
  decimal: "decimal",
  lowerLetter: "lower-alpha",
  upperLetter: "upper-alpha",
  lowerRoman: "lower-roman",
  upperRoman: "upper-roman",
};

export function clipboardHtml(model, pictures, options = {}) {
  const { math = "omml", lists = "native", fonts = "fallback" } = options;
  const font = (i) => model.fonts[i] ?? { name: "serif", bold: false, italic: false };
  // Google Docs keeps only the families in its font menu (and the user's own): a face it doesn't know becomes Arial.
  // So each family is followed by one it knows, and a generic family.
  const FALLBACK = {
    "Libertinus Serif": "'Times New Roman', serif",
    "New Computer Modern": "'Times New Roman', serif",
    "New Computer Modern Math": "'Times New Roman', serif",
    "DejaVu Sans Mono": "'Courier New', monospace",
  };
  const family = (i) => {
    const name = font(i).name;
    return fonts === "original" ? `'${name}'` : `'${name}', ${FALLBACK[name] ?? "serif"}`;
  };

  const runStyle = (r) => {
    const f = font(r.font);
    const s = [`font-family:${family(r.font)}`, `font-size:${pt(r.size)}`];
    s.push(`font-weight:${f.bold ? 700 : 400}`, `font-style:${f.italic ? "italic" : "normal"}`);
    if (r.color) s.push(`color:#${r.color}`);
    if (r.fill) s.push(`background-color:#${r.fill}`);
    const deco = [r.underline && "underline", r.strike && "line-through"].filter(Boolean);
    if (deco.length) s.push(`text-decoration:${deco.join(" ")}`);
    if (r.underlineColor) s.push(`text-decoration-color:#${r.underlineColor}`);
    return s.join(";");
  };

  const picture = (index, width, height, alt) => {
    const data = pictures[index];
    if (!data) return "";
    // Width and height as attributes in CSS pixels too: Docs and Word size an image from either.
    const w = Math.round((width * 4) / 3);
    const h = Math.round((height * 4) / 3);
    return `<img src="data:image/png;base64,${b64(data.png)}" width="${w}" height="${h}" style="width:${pt(width)};height:${pt(height)}" alt="${esc(alt ?? "")}">`;
  };

  // MathML from the same tree the OMML comes from.
  const mml = (nodes) => nodes.map(mnode).join("");
  const row = (nodes) => `<mrow>${mml(nodes ?? [])}</mrow>`;
  const mtoken = (text, sty) => {
    if (/^[\d.,]+$/.test(text)) return `<mn>${esc(text)}</mn>`;
    if (/^[\p{L}]+$/u.test(text)) {
      const variant = sty === "p" ? ' mathvariant="normal"' : sty === "b" ? ' mathvariant="bold"' : "";
      return `<mi${variant}>${esc(text)}</mi>`;
    }
    return `<mo>${esc(text)}</mo>`;
  };
  const mnode = (n) => {
    switch (n.t) {
      case "r":
        if (n.nor) return `<mtext>${esc(n.text)}</mtext>`;
        // Split a run into numbers, letters and operators, as Typst's math reads them.
        return [...n.text.matchAll(/[\d.,]+|\p{L}|\s+|[^\p{L}\d\s]/gu)]
          .map((m) => (/^\s+$/.test(m[0]) ? "" : mtoken(m[0], n.sty)))
          .join("");
      case "f":
        return `<mfrac${n.type === "noBar" ? ' linethickness="0"' : ""}>${row(n.num)}${row(n.den)}</mfrac>`;
      case "s":
        if (n.pre) return `<mmultiscripts>${row(n.e)}<mprescripts/>${row(n.sub)}${row(n.sup)}</mmultiscripts>`;
        if (n.sub && n.sup) return `<msubsup>${row(n.e)}${row(n.sub)}${row(n.sup)}</msubsup>`;
        if (n.sub) return `<msub>${row(n.e)}${row(n.sub)}</msub>`;
        return `<msup>${row(n.e)}${row(n.sup)}</msup>`;
      case "nary": {
        const op = `<mo>${esc(n.chr)}</mo>`;
        const tag = n.limits ? (n.sub && n.sup ? "munderover" : n.sub ? "munder" : n.sup ? "mover" : "") : n.sub && n.sup ? "msubsup" : n.sub ? "msub" : n.sup ? "msup" : "";
        const base = tag ? `<${tag}>${op}${n.sub ? row(n.sub) : ""}${n.sup ? row(n.sup) : ""}</${tag}>` : op;
        return `${base}${row(n.e)}`;
      }
      case "func":
        return `${row(n.name)}<mo>&#x2061;</mo>${row(n.e)}`;
      case "lim":
        return `<${n.below ? "munder" : "mover"}>${row(n.e)}${row(n.lim)}</${n.below ? "munder" : "mover"}>`;
      case "rad":
        return n.deg ? `<mroot>${row(n.e)}${row(n.deg)}</mroot>` : `<msqrt>${mml(n.e)}</msqrt>`;
      case "d":
        return `<mrow><mo>${esc(n.open)}</mo>${mml(n.e)}<mo>${esc(n.close)}</mo></mrow>`;
      case "m":
        return `<mtable>${n.rows.map((r) => `<mtr>${r.map((c) => `<mtd>${mml(c)}</mtd>`).join("")}</mtr>`).join("")}</mtable>`;
      case "acc":
        return `<mover accent="true">${row(n.e)}<mo>${esc(n.chr)}</mo></mover>`;
      case "bar":
        return `<${n.top ? "mover" : "munder"}>${row(n.e)}<mo>&#xaf;</mo></${n.top ? "mover" : "munder"}>`;
      case "groupChr":
        return `<${n.top ? "mover" : "munder"}>${row(n.e)}<mo>${esc(n.chr)}</mo></${n.top ? "mover" : "munder"}>`;
      case "box":
        return `<menclose notation="updiagonalstrike">${mml(n.e)}</menclose>`;
    }
    return "";
  };
  // Linear text of an equation, for programs that read neither.
  const linear = (nodes) =>
    nodes
      .map((n) => {
        switch (n.t) {
          case "r":
            return n.text;
          case "f":
            return `(${linear(n.num)})/(${linear(n.den)})`;
          case "s":
            return `${linear(n.e)}${n.sub ? `_${linear(n.sub)}` : ""}${n.sup ? `^${linear(n.sup)}` : ""}`;
          case "rad":
            return `√(${linear(n.e)})`;
          case "d":
            return `${n.open}${linear(n.e)}${n.close}`;
          default:
            return linear(n.e ?? []);
        }
      })
      .join("");

  const mathRun = (r) => {
    const style = `font-size:${pt(r.size)}${r.color ? `;color:#${r.color}` : ""}`;
    const display = r.display ? ' display="block"' : "";
    const mathml = `<math xmlns="http://www.w3.org/1998/Math/MathML"${display} style="${style}">${mml(r.math)}</math>`;
    const pic = r.picture && pictures[r.picture.index] && model.pictures[r.picture.index];
    const image = pic
      ? picture(r.picture.index, pic.width, pic.height, linear(r.math)).replace(
          'style="',
          // Inline: its baseline on the text's (Docs may ignore it).
          `style="vertical-align:${pt(-(pic.height + r.picture.y))};`,
        )
      : "";
    const fallback = math === "picture" || (math === "omml" && image) ? image || mathml : mathml;
    if (math === "picture") return r.display ? image : image;
    if (math === "text") return `<span style="${runStyle({ ...r, font: r.font })}">${esc(linear(r.math))}</span>`;
    if (math === "mathml") return mathml;
    // Word's own HTML for an equation: OMML in a conditional comment Word reads, and what other programs get after it.
    const o = `<m:oMathPara><m:oMath>${omml(r.math, "")}</m:oMath></m:oMathPara>`;
    const inline = r.display ? o : `<m:oMath>${omml(r.math, "")}</m:oMath>`;
    return `<!--[if gte msEquation 12]>${inline}<![endif]--><![if !msEquation]>${fallback}<![endif]>`;
  };

  const run = (r) => {
    if (r.tab) return "&emsp;&emsp;";
    if (r.break) return "<br>";
    if (r.math) return mathRun(r);
    if ("gap" in r) {
      if (r.picture) return picture(r.picture.index, r.gap, model.pictures?.[r.picture.index]?.height ?? r.size);
      // A gap as no-break spaces of the font's width: a blank stays a blank (underlined), a gap a gap.
      const nbsp = font(r.font).nbsp * r.size || r.size / 4;
      const n = Math.max(1, Math.round(r.gap / nbsp));
      return `<span style="${runStyle(r)}">${"&nbsp;".repeat(n)}${r.underline ? "&#x2060;" : ""}</span>`;
    }
    if (r.field) return "";
    let html = `<span style="${runStyle(r)}">${esc(r.text)}</span>`;
    if (r.script === "superscript") html = `<sup>${html}</sup>`;
    if (r.script === "subscript") html = `<sub>${html}</sub>`;
    if (r.link) html = `<a href="${esc(r.link)}">${html}</a>`;
    return html;
  };

  const ALIGN = { start: "left", center: "center", end: "right" };

  const paragraphStyle = (p, extra = []) => {
    const s = ["margin:0", `margin-top:${pt(p.before ?? 0)}`, `text-align:${ALIGN[p.align] ?? "left"}`];
    // Typst's pitch is the line's height: CSS line-height in points, as Word's exact spacing.
    s.push(`line-height:${pt(p.pitch)}`);
    if (p.indent.left) s.push(`margin-left:${pt(p.indent.left)}`);
    if (p.indent.right) s.push(`margin-right:${pt(p.indent.right)}`);
    if (p.indent.firstLine) s.push(`text-indent:${pt(p.indent.firstLine)}`);
    if (p.rtl) s.push("direction:rtl");
    return [...s, ...extra].join(";");
  };

  const paragraph = (p) => {
    const body = p.runs.map(run).join("") || "&nbsp;";
    const tag = p.heading ? `h${Math.min(6, p.heading)}` : "p";
    return `<${tag} style="${paragraphStyle(p)}">${body}</${tag}>`;
  };

  /** A list item's paragraph: its label written out, then a gap to the body, as Typst set it. */
  const literalItem = (p) => {
    const list = model.lists[p.list.id];
    const first = p.runs.find((r) => "text" in r);
    const label = p.list.label;
    const labelRun = {
      text: label,
      font: list.labelFont ?? first?.font ?? 0,
      size: list.labelSize ?? first?.size ?? 11,
      color: list.labelColor,
    };
    const gap = list.bodyLeft - list.labelRight;
    const pad = Math.max(1, Math.round(gap / ((font(labelRun.font).nbsp || 0.25) * labelRun.size)));
    const indent = { left: list.bodyLeft, firstLine: -(list.bodyLeft - list.labelLeft) };
    return `<p style="${paragraphStyle({ ...p, indent })}">${run(labelRun)}<span>${"&nbsp;".repeat(pad)}</span>${p.runs.map(run).join("")}</p>`;
  };

  const table = (t) => {
    const width = t.columns.reduce((a, b) => a + b, 0);
    const cols = t.columns.map((w) => `<col width="${px(w)}" style="width:${pt(w)}">`).join("");
    const rows = t.rows
      .map((r) => {
        const cells = r.cells
          .map((c) => {
            const w = t.columns.slice(c.col, c.col + (c.span ?? 1)).reduce((a, b) => a + b, 0);
            const s = [
              `width:${pt(w)}`,
              `padding:${pt(c.margins.top)} ${pt(c.margins.right)} ${pt(c.margins.bottom)} ${pt(c.margins.left)}`,
              `vertical-align:${c.valign === "center" ? "middle" : c.valign ?? "top"}`,
            ];
            for (const side of ["top", "right", "bottom", "left"]) {
              const b = c.borders[side];
              s.push(b ? `border-${side}:${pt(b.width)} ${b.style ?? "solid"} #${b.color}` : `border-${side}:none`);
            }
            if (c.fill) s.push(`background-color:#${c.fill}`);
            const span = (c.span ? ` colspan="${c.span}"` : "") + (c.rowSpan ? ` rowspan="${c.rowSpan}"` : "");
            return `<td${span} width="${px(w)}" style="${s.join(";")}">${blocks(c.blocks)}</td>`;
          })
          .join("");
        return `<tr>${cells}</tr>`;
      })
      .join("");
    const margin = `margin:0;margin-top:${pt(t.before ?? 0)};margin-left:${pt(t.indent)}`;
    return `<table width="${px(width)}" cellspacing="0" cellpadding="0" style="border-collapse:collapse;width:${pt(width)};${margin}"><colgroup>${cols}</colgroup><tbody>${rows}</tbody></table>`;
  };

  const rule = (r) => {
    const s = [
      "margin:0",
      `margin-top:${pt((r.before ?? 0) + (r.writable ?? 0))}`,
      `margin-left:${pt(r.indent.left)}`,
      `margin-right:${pt(r.indent.right)}`,
      "border:none",
      `border-top:${pt(r.thickness)} solid #${r.color}`,
      "height:0",
    ];
    return `<hr style="${s.join(";")}">`;
  };

  const drawing = (d) => {
    if (d.behind || d.placed || !d.picture) return d.height && !d.placed ? `<p style="margin:0;height:${pt(d.height)}"></p>` : "";
    const pic = model.pictures?.[d.picture.index];
    return `<p style="margin:0;margin-top:${pt(d.before ?? 0)};margin-left:${pt(d.indent + d.picture.x)};line-height:normal">${picture(d.picture.index, pic.width, pic.height, pic.alt)}</p>`;
  };

  const columns = (c) => {
    const cells = c.columns
      .map((col, i) => `<td style="vertical-align:top;padding:0;${i ? `padding-left:${pt(c.gap)}` : ""}">${blocks(col)}</td>`)
      .join("");
    return `<table style="border-collapse:collapse;width:100%;margin-top:${pt(c.before ?? 0)}"><tbody><tr>${cells}</tr></tbody></table>`;
  };

  function blocks(list) {
    let html = "";
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      if (b.type === "p" && b.list && lists === "native") {
        const l = model.lists[b.list.id];
        const style = LIST_STYLE[l.format];
        if (style || l.format === "bullet") {
          // Consecutive items of one list, and what's between them indented as their bodies, in one <ol>/<ul>.
          let items = "";
          const id = b.list.id;
          while (i < list.length && list[i].type === "p" && list[i].list?.id === id) {
            const item = list[i];
            let body = item.runs.map(run).join("");
            const more = [];
            while (list[i + 1] && !list[i + 1].list && list[i + 1].type === "p" && list[i + 1].indent.left >= l.bodyLeft) {
              more.push(paragraph({ ...list[++i], indent: { left: 0, firstLine: 0 } }));
            }
            // The item's text in the <li> itself: Docs gives an <li> that starts with a <p> an empty line in a cell.
            items += `<li style="${paragraphStyle({ ...item, indent: { left: 0, firstLine: 0 } })}">${body}${more.join("")}</li>`;
            i++;
          }
          i--;
          const tag = l.format === "bullet" ? "ul" : "ol";
          const attr = tag === "ol" ? ` start="${l.start}" type="${{ "lower-alpha": "a", "upper-alpha": "A", "lower-roman": "i", "upper-roman": "I" }[style] ?? "1"}"` : "";
          const listStyle = tag === "ol" ? `list-style-type:${style}` : "list-style-type:disc";
          html += `<${tag}${attr} style="${listStyle};margin:0;margin-top:${pt(b.before ?? 0)};padding-left:${pt(l.bodyLeft)}">${items}</${tag}>`;
          continue;
        }
      }
      if (b.type === "p") html += b.list ? literalItem(b) : paragraph(b);
      else if (b.type === "table") html += table(b);
      else if (b.type === "rule") html += rule(b);
      else if (b.type === "drawing") html += drawing(b);
      else if (b.type === "columns") html += columns(b);
    }
    return html;
  }

  const body = model.sections.map((s) => blocks(s.blocks)).join("");
  // Word's clipboard HTML declares its namespaces on <html>: the OMML in conditional comments needs `m:`.
  return (
    '<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" ' +
    'xmlns:m="http://schemas.microsoft.com/office/2004/12/omml" xmlns="http://www.w3.org/TR/REC-html40">' +
    `<head><meta charset="utf-8"></head><body><!--StartFragment-->${body}<!--EndFragment--></body></html>`
  );
}
