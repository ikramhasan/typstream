// A free layout (`// layout: free`) as OOXML: each page's text boxes, pictures and shapes where Typst put them
// (engine-wasm's src/fixed.rs), anchored to the page in paint order. Text boxes and shapes are DrawingML shapes
// (`wps`), which Word 2010 and later, LibreOffice and ONLYOFFICE draw.

import type { DocxFixedObject, DocxFixedPage, DocxFixedRun, DocxFixedText } from "./model";

/** The namespace of text boxes and shapes. */
export const SHAPE_NS = 'xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"';

const emu = (pt: number): number => Math.round(pt * 12700);
const twips = (pt: number): number => Math.round(pt * 20);
const esc = (s: string): string =>
  s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);

/** What the document's writer lends: run properties' font, links, and pictures' media. */
export interface FixedHost {
  font(index: number): { name: string; bold: boolean; italic: boolean } | undefined;
  /** The relationship id of a link. */
  link(url: string): string;
  /** A picture's `a:blip`, or nothing without its data. */
  blip(index: number): string;
  alt(index: number): string | undefined;
}

const solid = (hex: string, alpha?: number): string =>
  `<a:solidFill><a:srgbClr val="${hex}">${alpha === undefined ? "" : `<a:alpha val="${Math.round(alpha * 100000)}"/>`}</a:srgbClr></a:solidFill>`;

const run = (r: DocxFixedRun, host: FixedHost): string => {
  if ("break" in r) return "<w:r><w:br/></w:r>";
  const f = host.font(r.font);
  const name = esc(f?.name ?? "");
  // In CT_RPr's order.
  let x = `<w:rFonts w:ascii="${name}" w:hAnsi="${name}" w:eastAsia="${name}" w:cs="${name}"/>`;
  if (f?.bold) x += "<w:b/><w:bCs/>";
  if (f?.italic) x += "<w:i/><w:iCs/>";
  if (r.color) x += `<w:color w:val="${r.color}"/>`;
  if (r.tracking) x += `<w:spacing w:val="${twips(r.tracking)}"/>`;
  if (r.scale) x += `<w:w w:val="${r.scale}"/>`;
  if (r.raise) x += `<w:position w:val="${Math.round(r.raise * 2)}"/>`;
  x += `<w:sz w:val="${r.size * 2}"/><w:szCs w:val="${r.size * 2}"/>`;
  if (r.script) x += `<w:vertAlign w:val="${r.script}"/>`;
  if (r.rtl) x += "<w:rtl/>";
  if (r.lang) x += `<w:lang w:val="${r.lang}" w:eastAsia="${r.lang}" w:bidi="${r.lang}"/>`;
  if (r.alpha !== undefined)
    x += `<w14:textFill><w14:solidFill><w14:srgbClr w14:val="${r.color ?? "000000"}"><w14:alpha w14:val="${Math.round((1 - r.alpha) * 100000)}"/></w14:srgbClr></w14:solidFill></w14:textFill>`;
  const rPr = `<w:rPr>${x}</w:rPr>`;
  const out = r.text
    .split(/(\u00ad)/)
    .filter(Boolean)
    .map((t) => (t === "\u00ad" ? "<w:softHyphen/>" : `<w:t xml:space="preserve">${esc(t)}</w:t>`))
    .join("");
  const xml = `<w:r>${rPr}${out}</w:r>`;
  return r.link ? `<w:hyperlink r:id="${host.link(r.link)}">${xml}</w:hyperlink>` : xml;
};

const paragraphs = (o: DocxFixedText, host: FixedHost): string =>
  o.paragraphs
    .map((p) => {
      const jc =
        p.align === "justify" ? "both" : p.align === "center" ? "center" : p.align === "end" ? "right" : "left";
      const first = p.firstLine ?? 0;
      const ind = first ? `<w:ind w:${first > 0 ? "firstLine" : "hanging"}="${twips(Math.abs(first))}"/>` : "";
      return (
        '<w:p><w:pPr><w:widowControl w:val="0"/>' +
        (p.rtl ? "<w:bidi/>" : "") +
        `<w:spacing w:before="${twips(p.before ?? 0)}" w:after="0" w:line="${Math.max(1, twips(p.pitch))}" w:lineRule="exact"/>` +
        `${ind}<w:jc w:val="${jc}"/></w:pPr>${p.runs.map((r) => run(r, host)).join("")}</w:p>`
      );
    })
    .join("");

/** A path's commands as a custom geometry, in hundredths of a point. */
const geometry = (path: (string | number)[], w: number, h: number): string => {
  const at = (i: number) =>
    `<a:pt x="${Math.round(Number(path[i]) * 100)}" y="${Math.round(Number(path[i + 1]) * 100)}"/>`;
  let x = "";
  for (let i = 0; i < path.length; ) {
    const op = path[i++];
    if (op === "M") x += `<a:moveTo>${at(i)}</a:moveTo>`;
    else if (op === "L") x += `<a:lnTo>${at(i)}</a:lnTo>`;
    else if (op === "C") x += `<a:cubicBezTo>${at(i)}${at(i + 2)}${at(i + 4)}</a:cubicBezTo>`;
    else x += "<a:close/>";
    i += op === "C" ? 6 : op === "Z" ? 0 : 2;
  }
  return (
    '<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="0" t="0" r="r" b="b"/><a:pathLst>' +
    `<a:path w="${Math.max(1, Math.round(w * 100))}" h="${Math.max(1, Math.round(h * 100))}">${x}</a:path></a:pathLst></a:custGeom>`
  );
};

const RECT = '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>';

const object = (o: DocxFixedObject, id: number, order: number, host: FixedHost): string => {
  const [w, h] = [Math.max(1, emu(o.width)), Math.max(1, emu(o.height))];
  const turn = o.type === "text" && o.rotate ? ` rot="${Math.round(o.rotate * 60000)}"` : "";
  const xfrm = `<a:xfrm${turn}><a:off x="0" y="0"/><a:ext cx="${w}" cy="${h}"/></a:xfrm>`;
  let graphic: string;
  let name: string;
  let alt = "";
  if (o.type === "picture") {
    const blip = host.blip(o.index);
    if (!blip) return "";
    name = "Picture";
    const description = host.alt(o.index);
    if (description) alt = ` descr="${esc(description)}"`;
    graphic =
      '<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic>' +
      `<pic:nvPicPr><pic:cNvPr id="${id}" name="Picture ${id}"/><pic:cNvPicPr/></pic:nvPicPr>` +
      `<pic:blipFill>${blip}<a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
      `<pic:spPr>${xfrm}${RECT}</pic:spPr></pic:pic></a:graphicData>`;
  } else {
    let shape = RECT + "<a:noFill/><a:ln><a:noFill/></a:ln>";
    let text = "";
    if (o.type === "shape") {
      name = Math.min(o.width, o.height) + (o.path || !o.stroke ? 0 : (o.strokeWidth ?? 1)) < 3 ? "Rule" : "Shape";
      // Room for text, though it has none: LibreOffice (26.2, 26.8) otherwise paints a shape over a text box above it
      // in the stack, a highlight over its words.
      if (name === "Shape") text = "<wps:txbx><w:txbxContent><w:p/></w:txbxContent></wps:txbx>";
      shape =
        (o.path ? geometry(o.path, o.width, o.height) : RECT) +
        (o.fill ? solid(o.fill, o.fillAlpha) : "<a:noFill/>") +
        (o.stroke
          ? `<a:ln w="${emu(o.strokeWidth ?? 1)}">${solid(o.stroke, o.strokeAlpha)}${o.dash ? `<a:prstDash val="${o.dash}"/>` : ""}<a:miter lim="800000"/></a:ln>`
          : "<a:ln><a:noFill/></a:ln>");
    } else {
      name = "Text";
      text = `<wps:txbx><w:txbxContent>${paragraphs(o, host)}</w:txbxContent></wps:txbx>`;
    }
    graphic =
      '<a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp>' +
      `<wps:cNvSpPr${o.type === "text" ? ' txBox="1"' : ""}/><wps:spPr>${xfrm}${shape}</wps:spPr>${text}` +
      '<wps:bodyPr rot="0" vert="horz" wrap="square" lIns="0" tIns="0" rIns="0" bIns="0" anchor="t" anchorCtr="0"><a:noAutofit/></wps:bodyPr>' +
      "</wps:wsp></a:graphicData>";
  }
  const drawing =
    `<w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="${order * 1024}" ` +
    'behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/>' +
    `<wp:positionH relativeFrom="page"><wp:posOffset>${emu(o.x)}</wp:posOffset></wp:positionH>` +
    `<wp:positionV relativeFrom="page"><wp:posOffset>${emu(o.y)}</wp:posOffset></wp:positionV>` +
    `<wp:extent cx="${w}" cy="${h}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapNone/>` +
    `<wp:docPr id="${id}" name="${name} ${id}"${alt}/><wp:cNvGraphicFramePr/><a:graphic>${graphic}</a:graphic></wp:anchor></w:drawing>`;
  const xml =
    o.type === "picture"
      ? drawing
      : `<mc:AlternateContent><mc:Choice Requires="wps">${drawing}</mc:Choice></mc:AlternateContent>`;
  return `<w:r><w:rPr><w:sz w:val="2"/></w:rPr>${xml}</w:r>`;
};

/** The body: a point-tall paragraph a page, which its objects are anchored to, and a section for each page size. */
export const fixedBody = (pages: readonly DocxFixedPage[], host: FixedHost): string => {
  let id = 0;
  return pages
    .map((page, i) => {
      const next = pages[i + 1];
      const sect =
        `<w:sectPr><w:type w:val="nextPage"/><w:pgSz w:w="${twips(page.width)}" w:h="${twips(page.height)}"${page.width > page.height ? ' w:orient="landscape"' : ""}/>` +
        '<w:pgMar w:top="0" w:right="0" w:bottom="0" w:left="0" w:header="0" w:footer="0" w:gutter="0"/></w:sectPr>';
      const objects = page.objects.map((o, k) => object(o, ++id, k + 1, host)).join("");
      const same = i > 0 && pages[i - 1]?.width === page.width && pages[i - 1]?.height === page.height;
      const ends = next && (next.width !== page.width || next.height !== page.height);
      return (
        `<w:p><w:pPr>${same ? "<w:pageBreakBefore/>" : ""}<w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/>` +
        `<w:rPr><w:sz w:val="2"/></w:rPr>${ends ? sect : ""}</w:pPr>${objects}</w:p>${next ? "" : sect}`
      );
    })
    .join("");
};
