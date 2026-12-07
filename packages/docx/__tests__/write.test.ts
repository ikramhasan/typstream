// The writer on hand-made models. Whether Word-like engines lay the result out as Typst did is tools/docx-check's job
// (LibreOffice, and Microsoft's validator on every corpus document); this checks the OOXML itself.

import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import type { DocxBlock, DocxDrawing, DocxMath, DocxMathRun, DocxModel, DocxParagraph, DocxPictureData } from "../src";
import { writeDocx } from "../src";

const FONT = new Uint8Array(Array.from({ length: 64 }, (_, i) => i));

const p = (text: string, extra: Partial<DocxParagraph> = {}): DocxParagraph => ({
  type: "p",
  align: "start",
  indent: { left: 0, firstLine: 0 },
  pitch: 14.3,
  lines: 1,
  runs: [{ text, font: 0, size: 11 }],
  ...extra,
});

const model = (blocks: DocxBlock[], extra: Partial<DocxModel> = {}): DocxModel => ({
  fonts: [{ name: "Libertinus Serif", bold: false, italic: false, nbsp: 0.25 }],
  lists: [],
  sections: [
    { width: 595.28, height: 841.89, margin: { top: 70.87, right: 70.87, bottom: 70.87, left: 70.87 }, blocks },
  ],
  ...extra,
});

const parts = (m: DocxModel, fonts: Uint8Array[] = [FONT], pictures: DocxPictureData[] = []) => {
  const files = unzipSync(writeDocx(m, fonts, pictures));
  return { files, xml: (name: string) => strFromU8(files[name] as Uint8Array) };
};

describe("writeDocx", () => {
  it("writes the parts a DOCX has, the content types first", () => {
    const { files, xml } = parts(model([p("Hello")]));
    expect(Object.keys(files)[0]).toBe("[Content_Types].xml");
    for (const name of [
      "_rels/.rels",
      "word/document.xml",
      "word/styles.xml",
      "word/settings.xml",
      "word/numbering.xml",
      "word/fontTable.xml",
      "word/_rels/document.xml.rels",
    ]) {
      expect(files[name], name).toBeDefined();
    }
    expect(xml("word/document.xml")).toContain('<w:t xml:space="preserve">Hello</w:t>');
    // The layout profile: exact line pitch in twips, Word 2013+ layout, no hyphenation.
    expect(xml("word/document.xml")).toContain('w:line="286" w:lineRule="exact"');
    expect(xml("word/settings.xml")).toContain('w:val="15"');
    expect(xml("word/settings.xml")).toContain('<w:autoHyphenation w:val="false"/>');
  });

  it("writes page size and margins in twips", () => {
    const { xml } = parts(model([p("x")]));
    expect(xml("word/document.xml")).toContain('<w:pgSz w:w="11906" w:h="16838"/>');
    expect(xml("word/document.xml")).toContain('w:top="1417" w:right="1417" w:bottom="1417" w:left="1417"');
  });

  it("embeds fonts obfuscated as ECMA-376 says, so XORing with the key gives the font back", () => {
    const { files, xml } = parts(model([p("x")]));
    const key = /w:fontKey="\{([0-9A-F-]+)\}"/.exec(xml("word/fontTable.xml"))?.[1] as string;
    const hex = key.replace(/-/g, "");
    const bytes = Array.from({ length: 16 }, (_, i) => Number.parseInt(hex.slice(30 - 2 * i, 32 - 2 * i), 16));
    const stored = files["word/fonts/font1.odttf"] as Uint8Array;
    const restored = stored.map((b, i) => (i < 32 ? b ^ (bytes[i % 16] as number) : b));
    expect([...restored]).toEqual([...FONT]);
    expect(xml("word/fontTable.xml")).toContain('<w:font w:name="Libertinus Serif"><w:embedRegular');
  });

  it("marks subset fonts as subsetted, and the file as saving subsets", () => {
    const fonts = [
      { name: "Libertinus Serif", bold: false, italic: false, nbsp: 0.25, subset: true },
      { name: "Libertinus Serif", bold: true, italic: false, nbsp: 0.25 },
    ];
    const { xml } = parts(model([p("x")], { fonts }), [FONT, FONT]);
    expect(xml("word/fontTable.xml")).toMatch(
      /<w:embedRegular r:id="rIdFont1" w:fontKey="\{[0-9A-F-]+\}" w:subsetted="1"\/>/,
    );
    expect(xml("word/fontTable.xml")).toMatch(/<w:embedBold r:id="rIdFont2" w:fontKey="\{[0-9A-F-]+\}"\/>/);
    // CT_Settings: embedTrueTypeFonts, then saveSubsetFonts.
    expect(xml("word/settings.xml")).toContain("<w:embedTrueTypeFonts/><w:saveSubsetFonts/><w:defaultTabStop");
    // Whole fonts: no subset setting.
    expect(parts(model([p("x")])).xml("word/settings.xml")).not.toContain("saveSubsetFonts");
  });

  it("writes paragraph properties in CT_PPrBase's order", () => {
    const { xml } = parts(
      model([p("Heading", { heading: 1, pageBreak: true, tabs: [{ pos: 400, align: "end" }], align: "center" })]),
    );
    const pPr = /<w:pPr>(.*?)<\/w:pPr>/.exec(xml("word/document.xml"))?.[1] as string;
    const order = [...pPr.matchAll(/<w:(\w+)/g)].map((m) => m[1]).filter((n) => n !== "tab");
    const schema = ["pStyle", "keepNext", "pageBreakBefore", "tabs", "spacing", "ind", "jc", "outlineLvl", "rPr"];
    const at = order.filter((n) => schema.includes(n as string)).map((n) => schema.indexOf(n as string));
    expect(at).toEqual([...at].sort((a, b) => a - b));
  });

  it("writes gaps as no-break spaces widened to the gap, tabs and line breaks as Word's", () => {
    const para = p("", {
      runs: [{ text: "a", font: 0, size: 11 }, { gap: 20, font: 0, size: 11 }, { tab: true }, { break: true }],
    });
    const doc = parts(model([para])).xml("word/document.xml");
    // 20pt = 400 twips, less the no-break space's 0.25em at 11pt (55 twips).
    expect(doc).toContain('<w:spacing w:val="345"/>');
    expect(doc).toContain("&#160;");
    expect(doc).toContain("<w:r><w:tab/></w:r>");
    expect(doc).toContain("<w:r><w:br/></w:r>");
  });

  it("raises or lowers a blank's gap by half points, so its underline lands where Typst drew the stroke (CT_RPr's order)", () => {
    const para = p("", {
      runs: [
        { text: "I ", font: 0, size: 11 },
        { gap: 60, font: 0, size: 11, underline: true, raise: 0.86 },
        { gap: 30, font: 0, size: 11, underline: true, raise: -0.6 },
      ],
    });
    const doc = parts(model([para])).xml("word/document.xml");
    expect(doc).toContain('<w:spacing w:val="2"/><w:position w:val="2"/><w:sz w:val="22"/>');
    expect(doc).toContain('<w:position w:val="-1"/><w:sz w:val="22"/><w:szCs w:val="22"/><w:u w:val="single"/>');
  });

  it("writes a blank as no-break spaces as wide as they are, the rest a twip or two of spacing each, so typed letters aren't spread", () => {
    const para = p("", {
      runs: [
        { text: "I ", font: 0, size: 11 },
        { gap: 60, font: 0, size: 11, underline: true },
        { text: " went.", font: 0, size: 11 },
      ],
    });
    const doc = parts(model([para])).xml("word/document.xml");
    // 60 pt = 1200 twips: 21 spaces of 55 twips (0.25em at 11 pt) and 45 twips more, 2 each and 3 for three of them.
    const runs = [
      ...doc.matchAll(
        /<w:r><w:rPr>((?:(?!<\/w:rPr>).)*)<\/w:rPr><w:t xml:space="preserve">((?:&#160;)+)<\/w:t><\/w:r>/g,
      ),
    ];
    expect(runs.map((r) => [(r[2] ?? "").length / 6, /w:spacing w:val="(\d+)"/.exec(r[1] ?? "")?.[1]])).toEqual([
      [18, "2"],
      [3, "3"],
    ]);
    for (const r of runs) expect(r[1]).toContain('<w:u w:val="single"/>');
    // Room that isn't a blank stays one widened space.
    const room = parts(
      model([
        p("", {
          runs: [
            { text: "a", font: 0, size: 11 },
            { gap: 20, font: 0, size: 11 },
          ],
        }),
      ]),
    );
    expect(room.xml("word/document.xml")).toContain('<w:spacing w:val="345"/>');
  });

  it("writes a line to write on above its rule, in the face and size of the text before it, upright", () => {
    const rule = { type: "rule", thickness: 0.4, color: "787878", indent: { left: 0, right: 0 } } as const;
    const bold = { name: "Libertinus Serif", bold: true, italic: false, nbsp: 0.25 };
    const doc = parts(
      model(
        [
          p("Explain.", { runs: [{ text: "Explain.", font: 1, size: 12 }] }),
          { ...rule, writable: 21.6, before: 30 },
          { ...rule, writable: 21.6, before: 21.6 },
          // Too short for the text: the rule alone.
          { ...rule, writable: 5, before: 5 },
        ],
        { fonts: [{ name: "Libertinus Serif", bold: false, italic: false, nbsp: 0.25 }, bold] },
      ),
      [FONT, FONT],
    ).xml("word/document.xml");
    const paragraphs = doc.match(/<w:p>.*?<\/w:p>/g) ?? [];
    expect(paragraphs).toHaveLength(7);
    const [, line, first, line2, second, , third] = paragraphs as string[];
    // 21.6 pt of the 30 before the first rule is its line, the rest space above; in 12 pt, not bold.
    expect(line).toContain('w:before="168" w:after="0" w:line="432" w:lineRule="exact"');
    expect(line).toContain('<w:sz w:val="24"/>');
    expect(line).not.toContain("<w:b/>");
    expect(line).not.toContain("<w:shd");
    expect(first).toContain('w:fill="787878"');
    expect(first).toContain('w:before="0"');
    expect(line2).toContain('w:before="0" w:after="0" w:line="432"');
    expect(second).toContain('w:fill="787878"');
    expect(third).toContain('w:fill="787878"');
  });

  it("writes a line to write on after right-to-left text right to left, its rule's indents as its end and start", () => {
    const rule = { type: "rule", thickness: 0.4, color: "787878", indent: { left: 10, right: 30 } } as const;
    const doc = parts(model([p("اشرح.", { rtl: true }), { ...rule, writable: 21.6, before: 21.6 }])).xml(
      "word/document.xml",
    );
    const line = (doc.match(/<w:p>.*?<\/w:p>/g) ?? [])[1] ?? "";
    expect(line).toContain("<w:bidi/>");
    // Under bidi, w:left is the paragraph's start, on the right: the rule's right indent stays there.
    expect(line).toContain('<w:ind w:left="600" w:right="200"/>');
  });

  it("writes a breakable room as lines a fifth of a point tall, which engines break between pages", () => {
    const doc = parts(model([{ type: "drawing", width: 1, height: 10, indent: 0, before: 0, breakable: true }])).xml(
      "word/document.xml",
    );
    expect(doc).toContain('w:line="4" w:lineRule="exact"');
    expect(doc.match(/<w:br\/>/g)).toHaveLength(49);
    // In 3 pt Arial, mark and lines: Google Docs makes each line 0.06 of Arial's (its least multiple), 0.207 pt.
    const mark =
      '<w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/><w:sz w:val="6"/><w:szCs w:val="6"/></w:rPr>';
    expect(doc).toContain(`${mark}</w:pPr><w:r>${mark}<w:br/>`);
  });

  it("writes Typst's super and sub as Word's superscript and subscript, after the underline (CT_RPr's order)", () => {
    const para = p("", {
      runs: [
        { text: "cm", font: 0, size: 11 },
        { text: "2", font: 0, size: 11, script: "superscript", underline: true },
        { text: "2", font: 0, size: 11, script: "subscript" },
      ],
    });
    const doc = parts(model([para])).xml("word/document.xml");
    expect(doc).toContain(
      '<w:u w:val="single"/><w:vertAlign w:val="superscript"/></w:rPr><w:t xml:space="preserve">2<',
    );
    expect(doc).toContain('<w:vertAlign w:val="subscript"/>');
  });

  describe("scripts (#134)", () => {
    it("writes a right-to-left paragraph as bidi, its runs rtl with their language, in CT_PPr's and CT_RPr's order", () => {
      const para = p("", {
        rtl: true,
        runs: [
          { text: "اختبار", font: 0, size: 11, rtl: true, lang: "ar" },
          { text: " distance", font: 0, size: 11, lang: "ar" },
        ],
      });
      const doc = parts(model([para])).xml("word/document.xml");
      expect(doc).toContain("<w:bidi/><w:spacing ");
      expect(doc).toContain(
        '<w:rtl/><w:lang w:val="ar" w:eastAsia="ar" w:bidi="ar"/></w:rPr><w:t xml:space="preserve">اختبار<',
      );
      expect(doc).not.toMatch(/<w:rtl\/><w:lang [^>]*\/><\/w:rPr><w:t xml:space="preserve"> distance/);
    });

    it("fills a gap among complex-script text with no-break spaces, as ONLYOFFICE ignores character spacing there", () => {
      const runs = (text: string) => [
        { text, font: 0, size: 10 },
        { gap: 30, font: 0, size: 10 },
      ];
      const doc = (text: string, rtl?: boolean) =>
        parts(model([p("", { runs: runs(text), rtl })])).xml("word/document.xml");
      // Latin: one no-break space, spaced to the gap (2.5 pt wide at 10 pt, so 27.5 pt more: 550 twips).
      expect(doc("Name:")).toContain(
        '<w:spacing w:val="550"/><w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr><w:t xml:space="preserve">&#160;<',
      );
      // Bengali: twelve, the last spaced by what is left (none); right to left, they read right to left too.
      const bengali = doc("নাম:");
      expect(bengali).toContain(`<w:t xml:space="preserve">${"&#160;".repeat(11)}</w:t>`);
      expect(bengali).not.toContain('w:spacing w:val="550"');
      expect(doc("الاسم:", true)).toMatch(/<w:rtl\/><\/w:rPr><w:t xml:space="preserve">(&#160;){11}</);
    });

    it("lets no punctuation hang past the margin, as Typst doesn't", () => {
      expect(parts(model([p("x")])).xml("word/styles.xml")).toContain('<w:widowControl/><w:overflowPunct w:val="0"/>');
    });

    it("numbers pages with Word's Hindi numbers where Typst's are Devanagari", () => {
      const m = model([p("x")]);
      const [section] = m.sections;
      if (section) section.pageNumbering = { format: "hindiNumbers", start: 1 };
      expect(parts(m).xml("word/document.xml")).toContain('<w:pgNumType w:fmt="hindiNumbers" w:start="1"/>');
    });
  });

  it("writes a highlight as shading, a strike, and a cell's dashed borders, in the schema's orders", () => {
    const doc = parts(
      model([
        p("", {
          runs: [
            { text: "key", font: 0, size: 11, fill: "FFFD88", strike: true, underline: true },
            { gap: 3, font: 0, size: 11, fill: "FFFD88" },
          ],
        }),
        {
          type: "table",
          indent: 0,
          columns: [100],
          rows: [
            {
              cantSplit: true,
              cells: [
                {
                  col: 0,
                  margins: { top: 0, right: 0, bottom: 0, left: 0 },
                  borders: { top: { width: 1, color: "969696", style: "dashed" }, left: { width: 1, color: "000000" } },
                  blocks: [p("x")],
                },
              ],
            },
          ],
        },
      ]),
    ).xml("word/document.xml");
    // CT_RPr: strike after the faces, shading after the underline.
    const rPr = /<w:r><w:rPr>(.*?)<\/w:rPr><w:t xml:space="preserve">key/.exec(doc)?.[1] as string;
    expect([...rPr.matchAll(/<w:(\w+)/g)].map((m) => m[1])).toEqual(["rFonts", "strike", "sz", "szCs", "u", "shd"]);
    expect(rPr).toContain('<w:shd w:val="clear" w:color="auto" w:fill="FFFD88"/>');
    // The inset beside the word is shaded too.
    expect(doc.match(/w:fill="FFFD88"/g)).toHaveLength(2);
    expect(doc).toContain('<w:top w:val="dashed" w:sz="8" w:space="0" w:color="969696"/>');
    expect(doc).toContain('<w:left w:val="single" w:sz="8" w:space="0" w:color="000000"/>');
  });

  it("keeps rules one after another apart, as LibreOffice would shade the gap between them", () => {
    const rule = { type: "rule", thickness: 0.4, color: "787878", indent: { left: 0, right: 0 } } as const;
    const doc = parts(model([{ ...rule }, { ...rule, before: 20 }])).xml("word/document.xml");
    const paragraphs = doc.match(/<w:p>.*?<\/w:p>/g) ?? [];
    expect(paragraphs).toHaveLength(3);
    expect(paragraphs[1]).not.toContain("<w:shd");
    expect(paragraphs[1]).toContain('w:before="399"');
    expect(paragraphs[2]).toContain('w:before="0"');
  });

  it("ends a cell whose rule follows a table with a paragraph after the rule, which LibreOffice would drop", () => {
    const rule = { type: "rule", thickness: 0.4, color: "787878", indent: { left: 0, right: 0 }, before: 30 } as const;
    const inner: DocxBlock = {
      type: "table",
      indent: 0,
      columns: [100],
      rows: [
        {
          cantSplit: true,
          cells: [{ col: 0, margins: { top: 0, right: 0, bottom: 0, left: 0 }, borders: {}, blocks: [p("x")] }],
        },
      ],
    };
    const cell = (blocks: DocxBlock[]) => ({
      col: 0,
      margins: { top: 0, right: 0, bottom: 0, left: 0 },
      borders: {},
      blocks,
    });
    const outer = (blocks: DocxBlock[]) =>
      parts(
        model([{ type: "table", indent: 0, columns: [200], rows: [{ cantSplit: true, cells: [cell(blocks)] }] }]),
      ).xml("word/document.xml");
    // The rule's shaded paragraph, then one a twentieth of a point tall, before the outer cell ends.
    expect(outer([p("Question"), inner, rule])).toMatch(
      /w:fill="787878".*?<\/w:p><w:p><w:pPr><w:spacing [^>]*w:line="1" w:lineRule="exact"\/>.*?<\/w:p><\/w:tc><\/w:tr><\/w:tbl><w:sectPr/,
    );
    // A rule after text is the cell's last paragraph, as before.
    expect(outer([p("Question"), rule])).toMatch(/w:fill="787878".*?<\/w:p><\/w:tc>/);
  });

  it("writes a tab stop's leader: an outline entry's dots", () => {
    const doc = parts(
      model([
        p("", {
          runs: [{ text: "Introduction", font: 0, size: 11 }, { tab: true }, { text: "1", font: 0, size: 11 }],
          tabs: [{ pos: 440, align: "end", leader: "dot" }],
        }),
      ]),
    ).xml("word/document.xml");
    expect(doc).toContain('<w:tabs><w:tab w:val="right" w:leader="dot" w:pos="8800"/></w:tabs>');
  });

  it("writes a row span as a merge restarted and continued in the rows below", () => {
    const cell = (col: number, extra = {}) => ({
      col,
      margins: { top: 0, right: 0, bottom: 0, left: 0 },
      borders: {},
      blocks: [p("c")],
      ...extra,
    });
    const doc = parts(
      model([
        {
          type: "table",
          indent: 0,
          columns: [100, 100],
          rows: [
            { cantSplit: true, cells: [cell(0, { rowSpan: 2 }), cell(1)] },
            { cantSplit: true, cells: [cell(1)] },
          ],
        },
      ]),
    ).xml("word/document.xml");
    expect(doc).toContain('<w:vMerge w:val="restart"/>');
    expect(doc).toContain("<w:vMerge/>");
    expect(doc.match(/<w:tc>/g)).toHaveLength(4);
    // Typst's widths, rounded up to twips; rows that don't split.
    expect(doc).toContain('<w:gridCol w:w="2000"/>');
    expect(doc).toContain("<w:cantSplit/>");
  });

  describe("pictures", () => {
    const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
    const data = (n: number): DocxPictureData[] =>
      Array.from({ length: n }, (_, i) => ({ svg: `<svg id="${i}"/>`, png: PNG }));
    const pictures = [
      { width: 100, height: 50, page: 0, x: 80, y: 120 },
      { width: 20, height: 12, page: 0, x: 200, y: 300 },
      { width: 40, height: 40, page: 0, x: 400, y: 600 },
    ];

    it("sets a drawing's picture in a single-spaced line of its own, the room's rest as space, with SVG and PNG", () => {
      const { files, xml } = parts(
        model(
          [{ type: "drawing", width: 99, height: 49, indent: 10, before: 6, picture: { index: 0, x: -0.5, y: -0.5 } }],
          { pictures },
        ),
        [FONT],
        data(1),
      );
      const doc = xml("word/document.xml");
      // Half a stroke past the room on every side: the picture starts half a point left and up, and the half point
      // past its bottom comes out of the space above, so the line and the space before it end where the room does.
      expect(doc).toContain(
        '<w:spacing w:before="100" w:after="0" w:line="240" w:lineRule="auto"/><w:ind w:left="190"/><w:rPr><w:sz w:val="2"/></w:rPr></w:pPr>' +
          '<w:r><w:rPr><w:position w:val="-1"/><w:sz w:val="2"/></w:rPr><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0">' +
          '<wp:extent cx="1270000" cy="635000"/>',
      );
      expect(doc).not.toContain("<wp:anchor");
      // The PNG is the picture, the SVG its extension; both in media, with their content types.
      const rels = xml("word/_rels/document.xml.rels");
      const png = /<a:blip r:embed="(\w+)">/.exec(doc)?.[1];
      const svg = /<asvg:svgBlip [^>]*r:embed="(\w+)"/.exec(doc)?.[1];
      expect(rels).toContain(
        `Id="${png}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/picture1.png"`,
      );
      expect(rels).toContain(
        `Id="${svg}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/picture1.svg"`,
      );
      expect(files["word/media/picture1.png"]).toEqual(PNG);
      expect(xml("word/media/picture1.svg")).toBe('<svg id="0"/>');
      const types = xml("[Content_Types].xml");
      expect(types).toContain('<Default Extension="png" ContentType="image/png"/>');
      expect(types).toContain('<Default Extension="svg" ContentType="image/svg+xml"/>');
    });

    it("leaves the space after a drawing whose picture is shorter than its room", () => {
      const doc = parts(
        model([{ type: "drawing", width: 100, height: 60, indent: 0, before: 6, picture: { index: 0, x: 0, y: 4 } }], {
          pictures,
        }),
        [FONT],
        data(1),
      ).xml("word/document.xml");
      // 4 pt down, 50 tall in a room of 60: 6 pt after it.
      expect(doc).toContain(
        '<w:spacing w:before="200" w:after="120" w:line="240" w:lineRule="auto"/><w:ind w:left="0"/>',
      );
      expect(doc).toContain("<wp:inline");
    });

    it("anchors a drawing's picture over a paragraph as tall as its room where a character couldn't be where Typst drew it", () => {
      const anchored = (d: Partial<DocxDrawing>) => {
        const doc = parts(
          model(
            [{ type: "drawing", width: 99, height: 49, indent: 0, before: 0, picture: { index: 0, x: 0, y: 0 }, ...d }],
            {
              pictures,
            },
          ),
          [FONT],
          data(1),
        ).xml("word/document.xml");
        expect(doc).not.toContain("<wp:inline");
        return doc;
      };
      // Starting left of its container (a cell's edge would clip it), from its anchor's character and line.
      const left = anchored({ indent: 0, before: 6, picture: { index: 0, x: -0.5, y: -0.5 } });
      expect(left).toContain('w:line="980" w:lineRule="exact"');
      // Its mark and run in 10.5 pt Arial, whose single line Google Docs makes 12 pt: the room it keeps as 980/240 lines.
      const room =
        '<w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/><w:sz w:val="21"/><w:szCs w:val="21"/></w:rPr>';
      expect(left).toContain(`${room}</w:pPr><w:r>${room}<w:drawing>`);
      expect(left).toMatch(
        /<wp:anchor [^>]*behindDoc="0"[^>]*><wp:simplePos x="0" y="0"\/><wp:positionH relativeFrom="character"><wp:posOffset>-6350<\/wp:posOffset><\/wp:positionH><wp:positionV relativeFrom="line"><wp:posOffset>-6350<\/wp:posOffset><\/wp:positionV><wp:extent cx="1270000" cy="635000"\/><wp:effectExtent l="0" t="0" r="0" b="0"\/><wp:wrapNone\/><wp:docPr id="1"/,
      );
      // Past its room by more than the space above it: its line would be taller than the room.
      expect(anchored({ indent: 10, picture: { index: 0, x: -0.5, y: -0.5 } })).toContain(
        'w:line="980" w:lineRule="exact"',
      );
    });

    it("anchors a drawing's picture that reaches past its cell's right margin, and sets one that fits as a character", () => {
      const inCell = (column: number) =>
        parts(
          model(
            [
              {
                type: "table",
                indent: 0,
                columns: [column],
                rows: [
                  {
                    cantSplit: true,
                    cells: [
                      {
                        col: 0,
                        margins: { top: 0, right: 0, bottom: 0, left: 0 },
                        borders: {},
                        blocks: [
                          { type: "drawing", width: 100, height: 50, indent: 0, picture: { index: 0, x: 0, y: 0 } },
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
            { pictures },
          ),
          [FONT],
          data(1),
        ).xml("word/document.xml");
      // The picture is 100 pt wide: past a 99 pt cell, in a 100 pt one.
      expect(inCell(99)).toContain("<wp:anchor");
      expect(inCell(99)).not.toContain("<wp:inline");
      expect(inCell(100)).toContain("<wp:inline");
    });

    it("sets a picture in a line as a character, its bottom raised to where Typst drew it", () => {
      const doc = parts(
        model(
          [
            p("", {
              runs: [
                { text: "Tick ", font: 0, size: 11 },
                { gap: 20, font: 0, size: 11, picture: { index: 1, y: -10 } },
              ],
            }),
          ],
          {
            pictures,
          },
        ),
        [FONT],
        data(2),
      ).xml("word/document.xml");
      // Its top 10 pt above the baseline, 12 pt tall: its bottom 2 pt below, 4 half points.
      expect(doc).toContain(
        '<w:r><w:rPr><w:position w:val="-4"/><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr><w:drawing><wp:inline',
      );
      expect(doc).toContain('<wp:extent cx="254000" cy="152400"/>');
      expect(doc).not.toContain("&#160;");
    });

    it("anchors a picture Typst lowered past the baseline to its line, in front of a gap as wide", () => {
      const doc = parts(
        model([p("", { runs: [{ gap: 20, font: 0, size: 11, picture: { index: 1, y: -9, line: 2.6 } }] })], {
          pictures,
        }),
        [FONT],
        data(2),
      ).xml("word/document.xml");
      // LibreOffice ignores a negative position on a drawing in the line.
      expect(doc).not.toContain("<wp:inline");
      expect(doc).toMatch(
        /<wp:positionH relativeFrom="character"><wp:posOffset>0<\/wp:posOffset><\/wp:positionH><wp:positionV relativeFrom="line"><wp:posOffset>33020<\/wp:posOffset>/,
      );
      expect(doc).toContain("&#160;");
    });

    it("anchors a placed picture to the page, in the paragraph after it or, when that is on a later page, before it", () => {
      const placed = (index: number, host?: "previous"): DocxBlock => ({
        type: "drawing",
        width: 40,
        height: 40,
        indent: 0,
        placed: true,
        host,
        picture: { index, x: 0, y: 0 },
      });
      const doc = parts(
        model([placed(2), p("After"), p("Last"), placed(0, "previous")], { pictures }),
        [FONT],
        data(3),
      ).xml("word/document.xml");
      // No paragraph of its own: it takes no room.
      expect(doc.match(/<w:p>/g)).toHaveLength(2);
      const [after, last] = doc.split("<w:p>").slice(1) as [string, string];
      expect(after).toMatch(/<wp:positionH relativeFrom="page"><wp:posOffset>5080000<\/wp:posOffset>.*>After</);
      expect(last).toMatch(/>Last<.*<wp:positionV relativeFrom="page"><wp:posOffset>1524000</);
    });

    it("draws a background's band behind the footer's text, and writes only the media a part shows", () => {
      // The band is a picture on each page in the model (docx-check finds each), one in the footer.
      const band: DocxBlock = {
        type: "drawing",
        width: 40,
        height: 40,
        indent: 0,
        placed: true,
        behind: true,
        picture: { index: 1, x: 0, y: 0 },
      };
      const m = model([p("Body")], { pictures });
      (m.sections[0] as DocxModel["sections"][number]).footer = [band, p("Page")];
      const { files, xml } = parts(m, [FONT], data(3));
      expect(xml("word/footer1.xml")).toContain('behindDoc="1"');
      expect(Object.keys(files).filter((f) => f.startsWith("word/media/"))).toEqual([
        "word/media/picture2.png",
        "word/media/picture2.svg",
      ]);
    });

    it("gives each part its own relationships to the pictures it shows, and numbers pictures across the document", () => {
      const m = model([{ type: "drawing", width: 100, height: 50, indent: 0, picture: { index: 0, x: 0, y: 0 } }], {
        pictures,
      });
      (m.sections[0] as DocxModel["sections"][number]).header = [
        { type: "drawing", width: 100, height: 50, indent: 0, picture: { index: 0, x: 0, y: 0 } },
      ];
      const { xml } = parts(m, [FONT], data(1));
      expect(xml("word/_rels/header1.xml.rels")).toContain('Target="media/picture1.png"');
      const ids = [...(xml("word/document.xml") + xml("word/header1.xml")).matchAll(/<wp:docPr id="(\d+)"/g)].map(
        (m) => m[1],
      );
      expect(new Set(ids).size).toBe(2);
    });

    it("holds the room without a picture when the model has no data for it", () => {
      const doc = parts(
        model([{ type: "drawing", width: 100, height: 50, indent: 0, picture: { index: 0, x: 0, y: 0 } }], {
          pictures,
        }),
      ).xml("word/document.xml");
      expect(doc).not.toContain("<w:drawing>");
      expect(doc).toContain('w:line="1000" w:lineRule="exact"');
      expect(doc).toContain('<w:rFonts w:ascii="Arial"');
    });
  });

  it("repeats the footer on a first page whose header differs, as titlePg switches both", () => {
    const m = model([p("x")]);
    const section = m.sections[0] as DocxModel["sections"][number];
    section.header = [p("Running head")];
    section.headerFirst = [];
    section.footer = [p("Page")];
    const { xml } = parts(m);
    const doc = xml("word/document.xml");
    expect(doc).toContain("<w:titlePg/>");
    expect(doc).toContain('<w:footerReference w:type="first"');
    const first = /<w:footerReference w:type="first" r:id="(\w+)"/.exec(doc)?.[1];
    const target = new RegExp(`Id="${first}"[^>]*Target="([^"]+)"`).exec(xml("word/_rels/document.xml.rels"))?.[1];
    expect(xml(`word/${target}`)).toContain(">Page<");
  });

  it("writes columns as a section of their own, continuous, with a column break between them", () => {
    const doc = parts(
      model([p("Before"), { type: "columns", gap: 20, columns: [[p("Left")], [p("Right")]] }, p("After")]),
    ).xml("word/document.xml");
    const sects = doc.match(/<w:sectPr>.*?<\/w:sectPr>/g) ?? [];
    // The text before (one column), the columns, and the rest (the body's own), all on the same page: the sections
    // after the first start where the one before ended.
    expect(sects).toHaveLength(3);
    for (const s of sects.slice(1)) expect(s).toContain('<w:type w:val="continuous"/>');
    expect(sects[1]).toContain('<w:cols w:num="2" w:space="400"/>');
    expect(doc.indexOf("Left")).toBeLessThan(doc.indexOf('<w:br w:type="column"/>'));
    expect(doc.indexOf('<w:br w:type="column"/>')).toBeLessThan(doc.indexOf("Right"));
    expect(doc).not.toContain("\u0001");
  });

  it("starts a section on a new page where the page numbering changes, numbered as Typst numbers it", () => {
    const m = model([p("Contents"), p("Introduction", { pageNumbering: { format: "decimal", start: 1 } })]);
    const section = m.sections[0] as DocxModel["sections"][number];
    section.pageNumbering = { format: "lowerRoman", start: 1 };
    section.footer = [p("", { runs: [{ text: "0", font: 0, size: 11, field: "PAGE" }] })];
    const doc = parts(m).xml("word/document.xml");
    const sects = doc.match(/<w:sectPr>.*?<\/w:sectPr>/g) ?? [];
    expect(sects).toHaveLength(2);
    // The front matter's section ends in its last paragraph, numbered in roman numerals.
    const contents = /<w:p>(?:(?!<w:p>).)*Contents<\/w:t><\/w:r><\/w:p>/.exec(doc)?.[0] ?? "";
    expect(contents).toContain("<w:sectPr>");
    expect(doc.match(/<w:p>/g)).toHaveLength(2);
    expect(sects[0]).toContain('<w:pgNumType w:fmt="lowerRoman" w:start="1"/>');
    expect(sects[1]).toContain('<w:type w:val="nextPage"/>');
    expect(sects[1]).toContain('<w:pgNumType w:fmt="decimal" w:start="1"/>');
    // Both sections show the footer: the same reference in each.
    for (const s of sects) expect(s).toContain('<w:footerReference w:type="default"');
  });

  it("writes a page number as a complex field whose runs keep the number's colour and size", () => {
    // LibreOffice set a `w:fldSimple`'s number in the paragraph's default colour and size.
    const m = model([p("Body")]);
    (m.sections[0] as DocxModel["sections"][number]).footer = [
      p("", { runs: [{ text: "0", font: 0, size: 8, color: "FFFFFF", field: "NUMPAGES" }] }),
    ];
    const footer = parts(m).xml("word/footer1.xml");
    expect(footer).not.toContain("fldSimple");
    const runs = footer.match(/<w:r>.*?<\/w:r>/g) ?? [];
    expect(runs.map((r) => /fldCharType="(\w+)"|<w:(instrText|t)[^>]*>([^<]*)/.exec(r)?.slice(1).join(""))).toEqual([
      "begin",
      "instrTextNUMPAGES \\* Arabic",
      "separate",
      "t0",
      "end",
    ]);
    for (const r of runs) expect(r).toContain('<w:color w:val="FFFFFF"/><w:sz w:val="16"/>');
  });

  it("writes placed text as a frame at its page position, in the schema's order", () => {
    const doc = parts(model([p("¶1", { frame: { x: 50, y: 120, width: 12, height: 10.4 } })])).xml("word/document.xml");
    expect(doc).toContain(
      '<w:framePr w:w="240" w:h="208" w:hRule="exact" w:wrap="through" w:hAnchor="page" w:vAnchor="page" w:x="1000" w:y="2400"/>',
    );
    const pPr = /<w:pPr>(.*?)<\/w:pPr>/.exec(doc)?.[1] as string;
    expect(pPr.indexOf("framePr")).toBeLessThan(pPr.indexOf("spacing"));
  });

  it("splits a table at a row that starts a page, repeating its header rows after the break", () => {
    const cell = (text: string) => ({
      col: 0,
      margins: { top: 0, right: 0, bottom: 0, left: 0 },
      borders: {},
      blocks: [p(text)],
    });
    const doc = parts(
      model([
        {
          type: "table",
          indent: 0,
          columns: [100],
          rows: [
            { cantSplit: true, header: true, cells: [cell("Head")] },
            { cantSplit: true, cells: [cell("One")] },
            { cantSplit: true, pageBreak: true, cells: [cell("Two")] },
          ],
        },
      ]),
    ).xml("word/document.xml");
    expect(doc.match(/<w:tbl>/g)).toHaveLength(2);
    expect(doc.match(/>Head</g)).toHaveLength(2);
    const second = doc.slice(doc.lastIndexOf("<w:tbl>"));
    expect(second.indexOf("Head")).toBeLessThan(second.indexOf("Two"));
    expect(doc.slice(doc.indexOf("One"), doc.lastIndexOf("<w:tbl>"))).toContain("<w:pageBreakBefore/>");
  });

  describe("for Pages, which reads no cell margins", () => {
    const cell = (
      col: number,
      blocks: DocxBlock[],
      margins = { top: 0, right: 0, bottom: 0, left: 0 },
      extra = {},
    ) => ({
      col,
      margins,
      borders: {},
      blocks,
      ...extra,
    });
    const table = (columns: number[], rows: Extract<DocxBlock, { type: "table" }>["rows"], extra = {}): DocxBlock => ({
      type: "table",
      indent: 0,
      columns,
      rows,
      ...extra,
    });

    it("holds the gap above a table in a paragraph of its own, not the paragraph before's space after", () => {
      const doc = parts(
        model([
          p("Question", { pageBreak: true, heading: 2, before: 10 }),
          table([100], [{ cantSplit: true, cells: [cell(0, [p("A")])] }], { before: 6 }),
        ]),
      ).xml("word/document.xml");
      const paragraphs = doc.slice(0, doc.indexOf("<w:tbl>")).match(/<w:p>.*?<\/w:p>/g) ?? [];
      expect(paragraphs).toHaveLength(2);
      // Pages would set the table in a paragraph like the one before it: its spacing, page break and keep with next.
      expect(paragraphs[0]).toContain('w:before="200" w:after="0"');
      expect(paragraphs[1]).toContain('w:before="0" w:after="0" w:line="120" w:lineRule="exact"');
      for (const property of ["<w:pageBreakBefore/>", "<w:keepNext/>"]) expect(paragraphs[1]).not.toContain(property);
    });

    it("writes a cell's margins past Pages' inset as its paragraphs' indents, its tab stops as much further", () => {
      const doc = parts(
        model([
          table(
            [200],
            [
              {
                cantSplit: true,
                cells: [
                  cell(0, [p("Two lines", { lines: 2, fit: 20, tabs: [{ pos: 50, align: "end" }] })], {
                    top: 0,
                    right: 9,
                    bottom: 0,
                    left: 10,
                  }),
                ],
              },
            ],
          ),
        ]),
      ).xml("word/document.xml");
      // 4 points of margin on each side (a point of the right one given back as slack), the rest in the indents.
      expect(doc).toContain('<w:left w:w="80" w:type="dxa"/>');
      expect(doc).toContain('<w:right w:w="80" w:type="dxa"/>');
      expect(doc).toContain('<w:ind w:left="120" w:right="80"/>');
      expect(doc).toContain('w:pos="1120"');
    });

    it("gives a row the height Typst gave it less its margins and borders, at least", () => {
      const doc = parts(
        model([
          table(
            [100],
            [
              {
                cantSplit: true,
                height: 30,
                cells: [
                  cell(
                    0,
                    [p("A")],
                    { top: 3, right: 0, bottom: 5, left: 0 },
                    { borders: { top: { width: 1, color: "000000" } } },
                  ),
                ],
              },
            ],
          ),
        ]),
      ).xml("word/document.xml");
      expect(doc).toContain('<w:trPr><w:cantSplit/><w:trHeight w:val="420" w:hRule="atLeast"/></w:trPr>');
    });

    it("starts a column whose one-line cells Pages would wrap further left, into what the cell before spares", () => {
      const blank = { type: "rule", thickness: 0.5, color: "787878", indent: { left: 0, right: 8 } } as const;
      const fields = (indent: number) =>
        parts(
          model([
            table(
              [40, 100, 40],
              [{ cantSplit: true, cells: [cell(0, [p("Name:")]), cell(1, [blank]), cell(2, [p("Date:")])] }],
              {
                indent,
              },
            ),
          ]),
        ).xml("word/document.xml");
      const doc = fields(0);
      // "Date:" fills its column: Pages needs its inset on each side and a point more, 9 points, of which the line
      // before it has 8 to spare. Its cell's left margin is as much wider, so Word sets it where it was.
      expect(doc).toContain('<w:gridCol w:w="800"/><w:gridCol w:w="1840"/><w:gridCol w:w="960"/>');
      expect(doc).toMatch(
        /<w:tcW w:w="960" w:type="dxa"\/><w:noWrap\/><w:tcMar><w:top w:w="0" w:type="dxa"\/><w:left w:w="160"/,
      );
      expect(doc).toContain('<w:ind w:left="0"/>');
      // "Name:" is first, at the area's left: LibreOffice won't start a table further left. Indented, it takes from
      // the indent.
      expect(doc).toContain('<w:tblInd w:w="0" w:type="dxa"/>');
      const indented = fields(20);
      expect(indented).toContain('<w:tblInd w:w="220" w:type="dxa"/>');
      expect(indented).toContain('<w:gridCol w:w="980"/><w:gridCol w:w="1840"/>');
    });

    it("leaves the cell before a widened column the slack on its right", () => {
      const insets = { top: 0, right: 3, bottom: 0, left: 3 };
      const doc = parts(
        model([
          table([40, 40], [{ cantSplit: true, cells: [cell(0, [p("Name:")], insets), cell(1, [p("Date:")], insets)] }]),
        ]),
      ).xml("word/document.xml");
      // "Name:" keeps its point of slack (40 - 3 - 3 + 1 = 35 points for its text): it gives 2 of its 3 points.
      expect(doc).toContain('<w:gridCol w:w="760"/><w:gridCol w:w="840"/>');
      expect(doc).toMatch(/<w:tcW w:w="760" w:type="dxa"\/>.*?<w:left w:w="60" w:type="dxa"\/>.*?<w:right w:w="0"/);
    });
  });

  it("numbers list paragraphs from the list's numbering, its number in the hanging indent", () => {
    const doc = parts(
      model([p("First", { list: { id: 0, label: "1." } })], {
        lists: [
          { format: "decimal", text: "%1.", start: 1, align: "start", labelLeft: 0, labelRight: 7, bodyLeft: 13 },
        ],
      }),
    );
    expect(doc.xml("word/numbering.xml")).toContain('<w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/>');
    expect(doc.xml("word/document.xml")).toContain('<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>');
    expect(doc.xml("word/document.xml")).toContain('<w:ind w:left="260" w:hanging="260"/>');
  });

  it("sets a list's numbers in the face, size and colour Typst set its labels in, not its first run's", () => {
    const bold = { name: "Libertinus Serif", bold: true, italic: false, nbsp: 0.25 };
    const doc = parts(
      model([p("", { list: { id: 0, label: "1." }, runs: [{ text: "T.", font: 1, size: 11 }] })], {
        fonts: [{ name: "Libertinus Serif", bold: false, italic: false, nbsp: 0.25 }, bold],
        lists: [
          {
            format: "decimal",
            ...{ text: "%1.", start: 1, align: "start", labelLeft: 0, labelRight: 7, bodyLeft: 13 },
            ...{ labelFont: 0, labelSize: 11, labelColor: "4F4F4F" },
          },
        ],
      }),
      [FONT, FONT],
    );
    // The paragraph's mark is the bold run's (Word would number in bold); its level says regular.
    expect(doc.xml("word/numbering.xml")).toContain(
      '<w:rPr><w:rFonts w:ascii="Libertinus Serif" w:hAnsi="Libertinus Serif" w:cs="Libertinus Serif"/>' +
        '<w:b w:val="0"/><w:bCs w:val="0"/><w:i w:val="0"/><w:iCs w:val="0"/><w:color w:val="4F4F4F"/><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr>',
    );
  });

  describe("equations (#132)", () => {
    const MATH_FONT = { name: "New Computer Modern Math", bold: false, italic: false, nbsp: 0.25 };
    const r = (text: string, sty: "p" | "i" = "i"): DocxMath => ({ t: "r", text, sty });
    const equation = (math: DocxMath[], extra: Partial<DocxMathRun> = {}): DocxMathRun => ({
      math,
      font: 1,
      size: 11,
      ...extra,
    });
    const doc = (blocks: DocxBlock[]) => {
      const m = model(blocks);
      m.fonts.push(MATH_FONT);
      return parts(m, [FONT, FONT]);
    };
    const body = (math: DocxMath[]) =>
      (
        /<m:oMath>(.*)<\/m:oMath>/.exec(
          doc([p("", { runs: [{ text: "x ", font: 0, size: 11 }, equation(math)] })]).xml("word/document.xml"),
        )?.[1] ?? ""
      ).replace(/<w:rPr>.*?<\/w:rPr>/g, "");

    it("writes an inline equation in its line, in the math font, which the settings declare", () => {
      const { xml } = doc([p("", { runs: [{ text: "Area ", font: 0, size: 11 }, equation([r("x")])] })]);
      const document = xml("word/document.xml");
      expect(document).toContain('xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"');
      expect(document).toMatch(
        /<m:oMath><m:r><m:rPr><m:sty m:val="i"\/><\/m:rPr><w:rPr><w:rFonts w:ascii="New Computer Modern Math"/,
      );
      expect(xml("word/settings.xml")).toContain(
        '</w:compat><m:mathPr><m:mathFont m:val="New Computer Modern Math"/></m:mathPr>',
      );
    });

    it("writes an equation's colour on every run, as Word reads it (LibreOffice's import drops it)", () => {
      const document = doc([
        p("", { runs: [equation([r("x"), { t: "f", num: [r("1", "p")], den: [r("2", "p")] }], { color: "C0392B" })] }),
      ]).xml("word/document.xml");
      const runs = /<m:oMath>(.*)<\/m:oMath>/.exec(document)?.[1]?.match(/<m:r>.*?<\/m:r>/g) ?? [];
      expect(runs).toHaveLength(3);
      for (const run of runs) expect(run).toMatch(/<w:rPr>.*<w:color w:val="C0392B"\/>.*<\/w:rPr>/);
    });

    it("writes a display equation in a paragraph of its own, aligned as the paragraph", () => {
      const document = doc([p("", { align: "center", runs: [equation([r("x")], { display: true })] })]).xml(
        "word/document.xml",
      );
      expect(document).toContain('<m:oMathPara><m:oMathParaPr><m:jc m:val="center"/></m:oMathParaPr><m:oMath>');
      expect(document).not.toContain("\u200b");
    });

    it("keeps an inline equation alone in its paragraph inline with a zero-width space", () => {
      const document = doc([p("", { runs: [equation([r("x")])] })]).xml("word/document.xml");
      expect(document).toContain("</m:oMath><w:r>");
      expect(document).toContain("\u200b</w:t>");
    });

    it("writes each structure's properties first and its arguments in the schema's order", () => {
      expect(body([{ t: "f", type: "noBar", num: [r("n")], den: [r("k")] }])).toBe(
        '<m:f><m:fPr><m:type m:val="noBar"/></m:fPr><m:num><m:r><m:rPr><m:sty m:val="i"/></m:rPr><m:t xml:space="preserve">n</m:t></m:r></m:num>' +
          '<m:den><m:r><m:rPr><m:sty m:val="i"/></m:rPr><m:t xml:space="preserve">k</m:t></m:r></m:den></m:f>',
      );
      expect(body([{ t: "s", e: [r("x")], sub: [r("1", "p")], sup: [r("2", "p")] }])).toMatch(
        /^<m:sSubSup><m:e>.*<\/m:e><m:sub>.*<\/m:sub><m:sup>.*<\/m:sup><\/m:sSubSup>$/,
      );
      expect(body([{ t: "s", pre: true, e: [r("C")], sub: [r("6", "p")], sup: [r("14", "p")] }])).toMatch(
        /^<m:sPre><m:sub>.*<\/m:sub><m:sup>.*<\/m:sup><m:e>.*<\/m:e><\/m:sPre>$/,
      );
      expect(body([{ t: "nary", chr: "∑", limits: true, sub: [r("i")], e: [r("i")] }])).toMatch(
        /^<m:nary><m:naryPr><m:chr m:val="∑"\/><m:limLoc m:val="undOvr"\/><m:supHide m:val="1"\/><\/m:naryPr><m:sub>.*<\/m:sub><m:sup><\/m:sup><m:e>.*<\/m:e><\/m:nary>$/,
      );
      expect(
        body([{ t: "func", name: [{ t: "lim", below: true, e: [r("lim", "p")], lim: [r("x")] }], e: [r("x")] }]),
      ).toMatch(
        /^<m:func><m:fName><m:limLow><m:e>.*<\/m:e><m:lim>.*<\/m:lim><\/m:limLow><\/m:fName><m:e>.*<\/m:e><\/m:func>$/,
      );
      // A square root's degree is there, hidden.
      expect(body([{ t: "rad", e: [r("2", "p")] }])).toMatch(
        /^<m:rad><m:radPr><m:degHide m:val="1"\/><\/m:radPr><m:deg><\/m:deg><m:e>.*<\/m:e><\/m:rad>$/,
      );
      expect(body([{ t: "d", open: "{", close: "", e: [r("x")] }])).toMatch(
        /^<m:d><m:dPr><m:begChr m:val="\{"\/><m:endChr m:val=""\/><\/m:dPr><m:e>.*<\/m:e><\/m:d>$/,
      );
      expect(body([{ t: "acc", chr: "\u0302", e: [r("x")] }])).toMatch(
        /^<m:acc><m:accPr><m:chr m:val="\u0302"\/><\/m:accPr>/,
      );
      expect(body([{ t: "bar", top: true, e: [r("z")] }])).toMatch(/^<m:bar><m:barPr><m:pos m:val="top"\/><\/m:barPr>/);
      expect(body([{ t: "groupChr", chr: "⏞", top: true, e: [r("a")] }])).toMatch(
        /^<m:groupChr><m:groupChrPr><m:chr m:val="⏞"\/><m:pos m:val="top"\/><m:vertJc m:val="bot"\/><\/m:groupChrPr>/,
      );
      expect(body([{ t: "box", strike: "bltr", e: [r("x")] }])).toMatch(
        /^<m:borderBox><m:borderBoxPr><m:hideTop m:val="1"\/><m:hideBot m:val="1"\/><m:hideLeft m:val="1"\/><m:hideRight m:val="1"\/><m:strikeBLTR m:val="1"\/><\/m:borderBoxPr>/,
      );
    });

    it("writes a matrix's columns, its gap, and empty cells LibreOffice keeps", () => {
      const m = body([
        {
          t: "m",
          rows: [
            [[r("a")], [r("=b", "p")]],
            [[], [r("=c", "p")]],
          ],
          align: ["right", "left"],
          gap: 0,
        },
      ]);
      expect(m).toContain(
        '<m:mPr><m:cGpRule m:val="3"/><m:cGp m:val="0"/><m:mcs><m:mc><m:mcPr><m:count m:val="1"/><m:mcJc m:val="right"/></m:mcPr></m:mc>' +
          '<m:mc><m:mcPr><m:count m:val="1"/><m:mcJc m:val="left"/></m:mcPr></m:mc></m:mcs></m:mPr>',
      );
      expect(m.match(/<m:mr>/g)).toHaveLength(2);
      expect(m).toContain('<m:t xml:space="preserve">\u200b</m:t>');
    });

    it("writes an operator with nothing on one side with a zero-width space there, which LibreOffice reads as the operand", () => {
      const f: DocxMath = { t: "f", num: [r("1", "p")], den: [r("5", "p")] };
      const texts = (math: DocxMath[]) =>
        [...body(math).matchAll(/<m:t xml:space="preserve">([^<]*)</g)].map((m) => m[1]);
      // `$1/5 + 2/5 =$`: the `=` ends the equation, the `+` between fractions doesn't.
      expect(texts([f, r("+", "p"), f, r("=", "p")])).toEqual(["1", "5", "+", "1", "5", "=\u200b"]);
      // `$7 times 8 =$`: an operator ending a run of other text too (LibreOffice 24.2 draws "¿" there).
      expect(texts([r("7×8=", "p")])).toEqual(["7×8=\u200b"]);
      // A leading `+`, which LibreOffice would put in the fraction's numerator, a leading `=`, and a cell's.
      expect(texts([r("+", "p"), f])).toEqual(["\u200b+", "1", "5"]);
      expect(texts([r("=5", "p")])).toEqual(["\u200b=5"]);
      expect(texts([{ t: "m", rows: [[[r("x")], [r("=", "p"), r("y")]]], align: ["right", "left"] }])).toEqual([
        "x",
        "\u200b=",
        "y",
      ]);
      // An aligned equation's cell, which starts with the space Typst sets before its relation.
      expect(texts([{ t: "m", rows: [[[r("3x")], [r(" =22", "p")]]], align: ["right", "left"] }])).toEqual([
        "3x",
        "\u200b =22",
      ]);
      expect(texts([r("7×8= ", "p")])).toEqual(["7×8= \u200b"]);
      // An equation of operators alone (`$->$` between boxes) is normal text: no operands, no spacing, as in Typst.
      expect(texts([r("→", "p")])).toEqual(["→"]);
      expect(body([r("→", "p")])).toContain("<m:rPr><m:nor/></m:rPr>");
      // Absolute value bars are normal text, which LibreOffice 24.2 would read as "or" (and the `=` after one with it).
      const abs = body([r("|2", "p"), r("x"), r("−3|=7", "p")]);
      expect([...abs.matchAll(/<m:r>(.*?)<\/m:r>/g)].map((m) => m[1]?.replace(/<w:rPr>.*?<\/w:rPr>/, ""))).toEqual([
        '<m:rPr><m:nor/></m:rPr><m:t xml:space="preserve">|</m:t>',
        '<m:rPr><m:sty m:val="p"/></m:rPr><m:t xml:space="preserve">2</m:t>',
        '<m:rPr><m:sty m:val="i"/></m:rPr><m:t xml:space="preserve">x</m:t>',
        '<m:rPr><m:sty m:val="p"/></m:rPr><m:t xml:space="preserve">−3</m:t>',
        '<m:rPr><m:nor/></m:rPr><m:t xml:space="preserve">|</m:t>',
        '<m:rPr><m:sty m:val="p"/></m:rPr><m:t xml:space="preserve">=7</m:t>',
      ]);
      // Operators inside, and other characters at the edges, are as written.
      expect(texts([r("7−3", "p")])).toEqual(["7−3"]);
      expect(texts([r("x"), r("(", "p")])).toEqual(["x", "("]);
    });

    it("writes normal text and Word's alphabets as run properties", () => {
      expect(body([{ t: "r", text: "if", nor: true }])).toContain("<m:rPr><m:nor/></m:rPr>");
      expect(body([{ t: "r", text: "R", sty: "p", scr: "double-struck" }])).toContain(
        '<m:rPr><m:scr m:val="double-struck"/><m:sty m:val="p"/></m:rPr>',
      );
    });
  });
});
