// The clipboard writer on hand-made models. What Google Docs and LibreOffice keep of a paste was measured in
// spikes/clipboard; the engine's tests copy real documents through the worker.

import { describe, expect, it } from "vitest";
import type { DocxBlock, DocxCell, DocxMath, DocxModel, DocxParagraph, DocxPictureData, DocxTable } from "../src";
import { writeClipboard } from "../src/clipboard";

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
  fonts: [
    { name: "Libertinus Serif", bold: false, italic: false, nbsp: 0.25 },
    { name: "Libertinus Serif", bold: true, italic: false, nbsp: 0.25 },
    { name: "DejaVu Sans Mono", bold: false, italic: false, nbsp: 0.6 },
    { name: "Lora", bold: false, italic: true, nbsp: 0.25 },
  ],
  lists: [],
  sections: [
    { width: 595.28, height: 841.89, margin: { top: 70.87, right: 70.87, bottom: 70.87, left: 70.87 }, blocks },
  ],
  ...extra,
});

const cell = (col: number, blocks: DocxBlock[], extra: Partial<DocxCell> = {}): DocxCell => ({
  col,
  margins: { top: 5, right: 5, bottom: 5, left: 5 },
  borders: { top: { width: 1, color: "000000" } },
  blocks,
  ...extra,
});

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 250, 251]);
const picture: DocxPictureData = { svg: "<svg/>", png: PNG };
const dataUrl = `data:image/png;base64,${Buffer.from(PNG).toString("base64")}`;

describe("writeClipboard", () => {
  it("writes Word's clipboard HTML: namespaces for its math, the fragment marked", () => {
    const { html } = writeClipboard(model([p("Hello")]), []);
    expect(html).toMatch(/^<html [^>]*xmlns:m="http:\/\/schemas\.microsoft\.com\/office\/2004\/12\/omml"/);
    expect(html).toContain("<!--StartFragment--><p ");
    expect(html).toContain("<!--EndFragment--></body></html>");
  });

  it("styles runs inline, each family followed by one Google Docs knows", () => {
    const { html } = writeClipboard(
      model([
        p("", {
          runs: [
            { text: "Serif <b>", font: 0, size: 11, color: "ff0000" },
            { text: "bold", font: 1, size: 12 },
            { text: "code", font: 2, size: 9 },
            { text: "lora", font: 3, size: 11, underline: true, strike: true },
            { text: "2", font: 0, size: 8, script: "superscript" },
            { text: "site", font: 0, size: 11, link: "https://example.com/?a=1&b=2" },
          ],
        }),
      ]),
      [],
    );
    expect(html).toContain(
      `<span style="font-family:'Libertinus Serif', 'Times New Roman', serif;font-size:11pt;font-weight:400;font-style:normal;color:#ff0000">Serif &lt;b&gt;</span>`,
    );
    expect(html).toContain("font-size:12pt;font-weight:700");
    expect(html).toContain("font-family:'DejaVu Sans Mono', 'Courier New', monospace");
    expect(html).toMatch(
      /font-family:'Lora', 'Times New Roman', serif;[^"]*font-style:italic;text-decoration:underline line-through/,
    );
    expect(html).toMatch(/<sup><span [^>]*>2<\/span><\/sup>/);
    expect(html).toMatch(/<a href="https:\/\/example\.com\/\?a=1&amp;b=2"><span [^>]*>site<\/span><\/a>/);
  });

  it("writes gaps as no-break spaces, a blank's with a word joiner Google Docs keeps at a line's end", () => {
    const { html, text } = writeClipboard(
      model([
        p("", {
          runs: [
            { text: "Name:", font: 0, size: 10 },
            { gap: 25, font: 0, size: 10 },
            { gap: 50, font: 0, size: 10, underline: true },
          ],
        }),
      ]),
      [],
    );
    expect(html).toContain(`">${"&nbsp;".repeat(10)}</span>`);
    expect(html).toContain(`text-decoration:underline">${"&nbsp;".repeat(20)}&#x2060;</span>`);
    expect(text).toBe(`Name: ${"_".repeat(10)}`);
  });

  it("writes paragraphs' spacing, alignment, pitch and indents, headings as headings", () => {
    const { html } = writeClipboard(
      model([
        p("Title", { heading: 1, align: "center", pitch: 20, before: 3 }),
        p("Body", { indent: { left: 10, firstLine: -5, right: 4 }, pageBreak: true }),
        p("Tall", {
          pitch: 40,
          atLeast: true,
          runs: [{ text: "a", font: 0, size: 11 }, { tab: true }, { text: "b", font: 0, size: 11 }],
        }),
      ]),
      [],
    );
    // A line at least its pitch high: its content's height, not a multiple of the font's in Google Docs.
    expect(html).toMatch(
      /<p style="margin:0;margin-top:0pt;text-align:left"><span [^>]*>a<\/span> <span [^>]*>b<\/span><\/p>/,
    );
    expect(html).toContain('<h1 style="margin:0;margin-top:3pt;text-align:center;line-height:20pt">');
    expect(html).toContain(
      '<p style="margin:0;margin-top:0pt;text-align:left;line-height:14.3pt;margin-left:10pt;margin-right:4pt;text-indent:-5pt;page-break-before:always">',
    );
  });

  it("makes lists Word can number <ol>s and <ul>s, the paragraphs indented between items inside them", () => {
    const lists: DocxModel["lists"] = [
      { format: "lowerLetter", text: "%1)", start: 3, align: "start", labelLeft: 0, labelRight: 10, bodyLeft: 18 },
      { format: "bullet", text: "•", start: 1, align: "start", labelLeft: 0, labelRight: 6, bodyLeft: 12 },
      { format: "none", text: "", start: 1, align: "start", labelLeft: 0, labelRight: 12, bodyLeft: 18, labelFont: 1 },
    ];
    const { html, text } = writeClipboard(
      model(
        [
          p("one", { list: { id: 0, label: "c)" } }),
          p("more of one", { indent: { left: 18, firstLine: 0 } }),
          p("two", { list: { id: 0, label: "d)" } }),
          p("dot", { list: { id: 1, label: "•" } }),
          p("গাছ", { list: { id: 2, label: "১." } }),
        ],
        { lists },
      ),
      [],
    );
    expect(html).toMatch(/<ol start="3" type="a" style="list-style-type:lower-alpha;[^"]*padding-left:18pt">/);
    expect(html).toMatch(/<li [^>]*><span [^>]*>one<\/span><p [^>]*><span [^>]*>more of one<\/span><\/p><\/li><li /);
    expect(html).toMatch(/<\/ol><ul style="list-style-type:disc;[^"]*"><li [^>]*><span [^>]*>dot<\/span><\/li><\/ul>/);
    // Labels no list numbers: written out, then a gap to the body.
    expect(html).toMatch(
      /margin-left:18pt;text-indent:-18pt"><span [^>]*font-weight:700[^>]*>১\.<\/span>(&nbsp;)+<span/,
    );
    expect(text).toBe("c) one\nmore of one\nd) two\n• dot\n১. গাছ");
  });

  it("numbers a list's items on after an item's nested list or table, which end its <ol>", () => {
    const lists: DocxModel["lists"] = [
      { format: "decimal", text: "%1.", start: 1, align: "start", labelLeft: 0, labelRight: 10, bodyLeft: 18 },
      { format: "bullet", text: "•", start: 1, align: "start", labelLeft: 18, labelRight: 24, bodyLeft: 30 },
    ];
    const t: DocxTable = {
      type: "table",
      indent: 18,
      columns: [50],
      rows: [{ cantSplit: true, cells: [cell(0, [p("t")])] }],
    };
    const { html } = writeClipboard(
      model(
        [
          p("First", { list: { id: 0, label: "1." } }),
          p("nested", { list: { id: 1, label: "•" } }),
          p("Second", { list: { id: 0, label: "2." } }),
          t,
          p("Third", { list: { id: 0, label: "3." } }),
          p("Fourth", { list: { id: 0, label: "4." } }),
        ],
        { lists },
      ),
      [],
    );
    expect(html.match(/<ol start="(\d+)"/g)).toEqual(['<ol start="1"', '<ol start="2"', '<ol start="3"']);
  });

  it("keeps links that open a page or a mail, and drops other schemes", () => {
    const { html } = writeClipboard(
      model([
        p("", {
          runs: [
            { text: "web", font: 0, size: 11, link: "https://example.com" },
            { text: "mail", font: 0, size: 11, link: "mailto:a@example.com" },
            { text: "script", font: 0, size: 11, link: "javascript:alert(1)" },
          ],
        }),
      ]),
      [],
    );
    expect(html.match(/<a href="([^"]*)"/g)).toEqual([
      '<a href="https://example.com"',
      '<a href="mailto:a@example.com"',
    ]);
    expect(html).toMatch(/<span [^>]*>script<\/span>/);
  });

  it("follows each family with one Google Docs knows, by its kind", () => {
    const fonts = ["Encode Sans", "Source Code Pro", "Inconsolata", "Poppins", "Lora"].map((name) => ({
      name,
      bold: false,
      italic: false,
      nbsp: 0.25,
    }));
    const { html } = writeClipboard(
      model([p("", { runs: fonts.map((_, i) => ({ text: String(i), font: i, size: 11 })) })], { fonts }),
      [],
    );
    for (const stack of [
      "'Encode Sans', Arial, sans-serif",
      "'Source Code Pro', 'Courier New', monospace",
      "'Inconsolata', 'Courier New', monospace",
      "'Poppins', Arial, sans-serif",
      "'Lora', 'Times New Roman', serif",
    ])
      expect(html).toContain(`font-family:${stack};`);
  });

  it("gives a table one cell padding, its cells' margins above and below their content's spacing", () => {
    const t: DocxTable = {
      type: "table",
      indent: 0,
      columns: [100, 200],
      rows: [
        {
          cantSplit: true,
          cells: [
            cell(0, [p("a"), p("b")], { margins: { top: 12, right: 6, bottom: 8, left: 4 }, fill: "eeeeee" }),
            cell(1, [p("c")], { valign: "center", span: 1 }),
          ],
        },
      ],
    };
    const { html, text } = writeClipboard(model([t]), []);
    expect(html).toContain(
      '<table width="400" cellspacing="0" cellpadding="0" style="border-collapse:collapse;width:300pt;',
    );
    expect(html).toContain('<col width="133" style="width:100pt">');
    expect(html.match(/padding:4pt;/g)).toHaveLength(2);
    expect(html).toContain("border-top:1pt solid #000000;border-right:none");
    expect(html).toContain("background-color:#eeeeee");
    expect(html).toContain("vertical-align:middle");
    expect(html).toMatch(/<p style="margin:0;margin-top:8pt;[^"]*"><span [^>]*>a<\/span><\/p>/);
    expect(html).toMatch(/<p style="margin:0;margin-top:0pt;text-align:left;margin-bottom:4pt;[^"]*"><span [^>]*>b</);
    expect(html).toMatch(/<p style="margin:0;margin-top:1pt;text-align:left;margin-bottom:1pt;[^"]*"><span [^>]*>c</);
    expect(text).toBe("a b\tc");
  });

  it("sizes a table in a cell as a share of the cell, which Google Docs keeps", () => {
    const inner: DocxTable = {
      type: "table",
      indent: 0,
      columns: [45],
      rows: [{ cantSplit: true, cells: [cell(0, [p("x")])] }],
    };
    const outer: DocxTable = {
      type: "table",
      indent: 0,
      columns: [100],
      rows: [{ cantSplit: true, cells: [cell(0, [inner])] }],
    };
    const { html } = writeClipboard(model([outer]), []);
    // 45 of the cell's 90 points between its paddings.
    expect(html).toContain(
      '<table width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;width:50%;',
    );
  });

  it("writes equations as Word's OMML, a picture of Typst's for every other program", () => {
    const pictures: DocxModel["pictures"] = [{ width: 12, height: 20, page: 0, x: 0, y: 0 }];
    const { html, text } = writeClipboard(
      model(
        [
          p("", {
            runs: [
              { text: "Half: ", font: 0, size: 11 },
              {
                math: [{ t: "f", num: [{ t: "r", text: "1" }], den: [{ t: "r", text: "2" }] }],
                font: 0,
                size: 11,
                picture: { index: 0, y: -12 },
              },
            ],
          }),
          p("", {
            runs: [
              {
                math: [{ t: "s", e: [{ t: "r", text: "x" }], sup: [{ t: "r", text: "2" }] }],
                font: 0,
                size: 11,
                display: true,
              },
            ],
          }),
        ],
        { pictures },
      ),
      [picture],
    );
    expect(html).toContain(
      `<!--[if gte msEquation 12]><m:oMath><m:f><m:num><m:r><m:t xml:space="preserve">1</m:t></m:r></m:num><m:den><m:r><m:t xml:space="preserve">2</m:t></m:r></m:den></m:f></m:oMath><![endif]--><![if !msEquation]><img src="${dataUrl}" width="16" height="27" style="vertical-align:-8pt;width:12pt;height:20pt" alt="1/2"><![endif]>`,
    );
    // Without a picture, its text; a display equation is Word's own paragraph.
    expect(html).toMatch(
      /<!--\[if gte msEquation 12\]><m:oMathPara><m:oMath>.*<\/m:oMath><\/m:oMathPara><!\[endif\]--><!\[if !msEquation\]><span style="[^"]*font-size:11pt">x\^2<\/span><!\[endif\]>/,
    );
    expect(text).toBe("Half: 1/2\nx^2");
  });

  it("writes an inline equation of letters, numbers and scripts as text, which sits on the line", () => {
    const pictures: DocxModel["pictures"] = [{ width: 30, height: 12, page: 0, x: 0, y: 0 }];
    const math = (nodes: DocxMath[]): DocxParagraph =>
      p("", { runs: [{ math: nodes, font: 0, size: 11, color: "222222", picture: { index: 0, y: -9 } }] });
    const { html, text } = writeClipboard(
      model(
        [
          math([
            { t: "s", e: [{ t: "r", text: "a" }], sup: [{ t: "r", text: "2" }] },
            { t: "r", text: "+" },
            { t: "s", e: [{ t: "r", text: "x" }], sub: [{ t: "r", text: "1" }] },
            { t: "r", text: "=-3" },
          ]),
          math([{ t: "d", open: "(", close: ")", e: [{ t: "r", text: "-mn,2" }] }]),
          math([{ t: "r", text: "sin", sty: "p" }]),
          // A unit after a space Typst set: `5 "cm"`.
          math([
            { t: "r", text: "5" },
            { t: "r", text: " " },
            { t: "r", text: "cm", nor: true },
          ]),
          // A sign after a relation, as the model splits `x = −3`.
          math([
            { t: "r", text: "x" },
            { t: "r", text: "=−3" },
          ]),
        ],
        { pictures },
      ),
      [picture],
    );
    expect(html).not.toContain("<img");
    expect(html).toContain(
      `<![if !msEquation]><span style="font-family:'Libertinus Serif', 'Times New Roman', serif;font-size:11pt;color:#222222"><i>a</i><sup>2</sup> + <i>x</i><sub>1</sub> = -3</span><![endif]>`,
    );
    expect(html).toContain('">(-<i>m</i><i>n</i>, 2)</span>');
    expect(html).toContain('">sin</span>');
    expect(html).toContain('">5 cm</span>');
    expect(html).toContain('"><i>x</i> = −3</span>');
    expect(text).toBe("a^2+x_1=-3\n(-mn,2)\nsin\n5 cm\nx=−3");
  });

  it("writes drawings and pictures in a line as data: PNGs, and leaves out what isn't in the flow", () => {
    const pictures: DocxModel["pictures"] = [
      { width: 100, height: 50, page: 0, x: 0, y: 0, alt: "A triangle" },
      { width: 10, height: 10, page: 0, x: 0, y: 0 },
    ];
    const { html, text } = writeClipboard(
      model(
        [
          { type: "drawing", width: 100, height: 50, indent: 20, picture: { index: 0, x: -1, y: 0 } },
          {
            type: "drawing",
            width: 595,
            height: 40,
            indent: 0,
            picture: { index: 1, x: 0, y: 0 },
            placed: true,
            behind: true,
          },
          p("", { runs: [{ gap: 10, font: 0, size: 11, picture: { index: 1, y: -8 } }] }),
          { type: "rule", thickness: 0.5, color: "333333", indent: { left: 0, right: 0 }, writable: 14 },
        ],
        { pictures },
      ),
      [picture, picture],
    );
    expect(html).toContain(
      `margin-left:19pt"><img src="${dataUrl}" width="133" height="67" style="width:100pt;height:50pt" alt="A triangle"></p>`,
    );
    expect(html.match(/<img /g)).toHaveLength(2);
    expect(html).toContain('style="vertical-align:-2pt;width:10pt;height:10pt"');
    expect(html).toContain(
      '<hr style="margin:0;margin-top:14pt;margin-left:0pt;margin-right:0pt;border:none;border-top:0.5pt solid #333333;height:0">',
    );
    expect(text).toBe(`A triangle\n\n${"_".repeat(40)}`);
  });

  it("encodes pictures as base64 of every length", () => {
    for (const n of [0, 1, 2, 3, 4, 5, 255]) {
      const png = new Uint8Array(Array.from({ length: n }, (_, i) => (i * 37) % 256));
      const { html } = writeClipboard(
        model([{ type: "drawing", width: 1, height: 1, indent: 0, picture: { index: 0, x: 0, y: 0 } }], {
          pictures: [{ width: 1, height: 1, page: 0, x: 0, y: 0 }],
        }),
        [{ svg: "", png }],
      );
      expect(html).toContain(`base64,${Buffer.from(png).toString("base64")}"`);
    }
  });

  it("puts Typst's columns side by side in a table, and their text one after the other", () => {
    const { html, text } = writeClipboard(
      model([{ type: "columns", gap: 20, columns: [[p("left")], [p("right")]] }]),
      [],
    );
    expect(html).toMatch(
      /<table width="100%"[^>]*><tbody><tr><td style="vertical-align:top;padding:0">.*left.*<\/td><td style="vertical-align:top;padding:0;padding-left:20pt">.*right/,
    );
    expect(text).toBe("left\nright");
  });
});
