// A free layout's pages as OOXML (src/fixed.ts), on hand-made models.
import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import type { DocxFixedPage, DocxModel } from "../src";
import { writeDocx } from "../src";

const FONT = new Uint8Array(64);
const write = (fixed: DocxFixedPage[], extra: Partial<DocxModel> = {}) => {
  const model: DocxModel = {
    sections: [],
    lists: [],
    fonts: [{ name: "Lora E", bold: true, italic: false, nbsp: 0.25, subset: true }],
    fixed,
    ...extra,
  };
  const pictures = (extra.pictures ?? []).map(() => ({ svg: "", png: new Uint8Array([1, 2, 3]) }));
  const files = unzipSync(writeDocx(model, [FONT], pictures));
  return {
    files,
    xml: strFromU8(files["word/document.xml"] as Uint8Array),
    rels: strFromU8(files["word/_rels/document.xml.rels"] as Uint8Array),
  };
};
const page = (objects: DocxFixedPage["objects"], width = 400, height = 600): DocxFixedPage => ({
  width,
  height,
  objects,
});

describe("free layout pages", () => {
  it("anchors each object to the page, in paint order", () => {
    const { xml } = write([
      page([
        { type: "shape", x: 1, y: 2, width: 30, height: 40, fill: "FF0000", fillAlpha: 0.5 },
        {
          type: "text",
          x: 10,
          y: 20,
          width: 100,
          height: 50,
          rotate: 340,
          paragraphs: [
            {
              align: "justify",
              pitch: 12,
              before: 3,
              firstLine: 9,
              runs: [
                { text: "Soft\u00adhyphen & <co>", font: 0, size: 9.5, tracking: 0.5, scale: 102, color: "112233" },
                { break: true },
                { text: "link", font: 0, size: 9.5, link: "https://example.com/?a=1&b=2" },
              ],
            },
          ],
        },
      ]),
    ]);
    expect(xml.match(/relativeHeight="\d+"/g)).toEqual(['relativeHeight="1024"', 'relativeHeight="2048"']);
    expect(xml).toContain('<a:srgbClr val="FF0000"><a:alpha val="50000"/></a:srgbClr>');
    expect(xml).toContain('<a:xfrm rot="20400000">');
    // The shape holds an empty text, or LibreOffice 26 paints it over the box above it; only the box is a text box.
    expect(xml).toContain("<wps:txbx><w:txbxContent><w:p/></w:txbxContent></wps:txbx>");
    expect(xml.match(/txBox="1"/g)).toHaveLength(1);
    expect(xml).toContain('Soft</w:t><w:softHyphen/><w:t xml:space="preserve">hyphen &amp; &lt;co&gt;');
    expect(xml).toContain('<w:spacing w:val="10"/><w:w w:val="102"/><w:sz w:val="19"/>');
    expect(xml).toContain(
      '<w:spacing w:before="60" w:after="0" w:line="240" w:lineRule="exact"/><w:ind w:firstLine="180"/><w:jc w:val="both"/>',
    );
    expect(xml).toContain("<w:r><w:br/></w:r><w:hyperlink");
  });

  it("gives a frame with a thick border the empty text too, a rule none", () => {
    const body = "<w:txbxContent><w:p/></w:txbxContent>";
    const at = { type: "shape", x: 0, y: 0, stroke: "000080" } as const;
    expect(write([page([{ ...at, width: 90, height: 60, strokeWidth: 30 }])]).xml).toContain(body);
    expect(write([page([{ ...at, width: 90, height: 0, strokeWidth: 20, dash: "dash" }])]).xml).toContain(body);
    expect(write([page([{ ...at, width: 90, height: 0, strokeWidth: 1 }])]).xml).not.toContain(body);
  });

  it("writes a photograph as its JPEG only, a curve as a path", () => {
    const { files, xml, rels } = write(
      [
        page([
          { type: "picture", index: 0, x: 0, y: 0, width: 10, height: 10 },
          {
            type: "shape",
            x: 0,
            y: 0,
            width: 10,
            height: 5,
            stroke: "000000",
            strokeWidth: 1,
            path: ["M", 0, 0, "C", 1, 1, 2, 2, 10, 5, "Z"],
          },
        ]),
      ],
      { pictures: [{ width: 10, height: 10, page: 0, x: 0, y: 0, format: "jpeg", alt: 'A "crane"' }] },
    );
    expect(Object.keys(files).filter((f) => f.startsWith("word/media/"))).toEqual(["word/media/picture1.jpeg"]);
    expect(rels).toContain('Target="media/picture1.jpeg"');
    expect(xml).not.toContain("svgBlip");
    expect(xml).toContain('descr="A &quot;crane&quot;"');
    expect(xml).toContain(
      '<a:cubicBezTo><a:pt x="100" y="100"/><a:pt x="200" y="200"/><a:pt x="1000" y="500"/></a:cubicBezTo><a:close/>',
    );
  });

  it("breaks pages of one size, and starts a section for another", () => {
    const { xml } = write([page([]), page([]), page([], 800, 600)]);
    expect(xml.match(/<w:pageBreakBefore\/>/g)).toHaveLength(1);
    expect(xml.match(/<w:pgSz [^>]*>/g)).toEqual([
      '<w:pgSz w:w="8000" w:h="12000"/>',
      '<w:pgSz w:w="16000" w:h="12000" w:orient="landscape"/>',
    ]);
  });
});
