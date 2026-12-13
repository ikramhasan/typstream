// The static HTML writer on hand-made models, held to the allowlist static HTML must keep (corpus/src/safe-html.ts):
// whatever the model holds (it comes from a model-written document), nothing reaches the page but typstream's tags.
// @typstream/node's tests write real documents with it, hostile ones included.

import { staticHtmlProblems } from "@typstream/corpus/safe-html";
import { describe, expect, it } from "vitest";
import type { DocxBlock, DocxMath, DocxModel, DocxParagraph, DocxPictureData } from "../src";
import { writeClipboard } from "../src/clipboard";
import { writeStaticHtml } from "../src/static";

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
  ],
  lists: [],
  sections: [
    { width: 595.28, height: 841.89, margin: { top: 70.87, right: 70.87, bottom: 70.87, left: 70.87 }, blocks },
  ],
  ...extra,
});

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
const picture: DocxPictureData = { svg: "<svg/>", png: PNG };
const math = (nodes: DocxMath[], display = false) => p("", { runs: [{ math: nodes, font: 0, size: 11, display }] });

describe("writeStaticHtml", () => {
  it("writes a page per section: white, the document's width, its margins as padding", () => {
    const { html } = writeStaticHtml(model([p("Hello")]), []);
    expect(html).toMatch(
      /^<div style="box-sizing:border-box;max-width:595\.28pt;margin:0 auto;padding:70\.87pt min\(70\.87pt,5vw\)/,
    );
    expect(html).toContain("background:#fff;color:#000");
    expect(html).not.toMatch(/<html|<head|<body|<!--/);
    expect(staticHtmlProblems(html)).toEqual([]);
  });

  it("escapes the model's text and attribute values, and keeps only hex colours and safe links", () => {
    const hostile = model(
      [
        p("", {
          runs: [
            { text: '<script>alert(1)</script> & "quotes"', font: 2, size: 11, color: 'ff0000;background:url(x)"' },
            { text: "js", font: 0, size: 11, link: "javascript:alert(1)" },
            { text: "data", font: 0, size: 11, link: "data:text/html,<script>alert(1)</script>" },
            { text: "web", font: 0, size: 11, link: 'https://example.com/?q=<b>&x="' },
            { text: "mail", font: 0, size: 11, link: "mailto:a@example.com", fill: "zzzzzz" },
          ],
        }),
      ],
      {
        fonts: [
          { name: "Libertinus Serif", bold: false, italic: false, nbsp: 0.25 },
          { name: "Libertinus Serif", bold: true, italic: false, nbsp: 0.25 },
          { name: `Evil"><script>alert(1)</script>'\\`, bold: false, italic: false, nbsp: 0.25 },
        ],
      },
    );
    const { html, text } = writeStaticHtml(hostile, []);
    expect(staticHtmlProblems(html)).toEqual([]);
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;quotes&quot;");
    expect(html).not.toContain("url(");
    expect(html).toContain("font-family:'Evilscriptalert1script', 'Times New Roman', serif");
    expect(html).not.toContain("javascript:");
    expect(html).not.toContain("data:text");
    expect(html).toContain('<a href="https://example.com/?q=&lt;b&gt;&amp;x=&quot;">');
    expect(html).toContain('<a href="mailto:a@example.com">');
    expect(html).not.toContain("zzzzzz");
    expect(text).toContain('<script>alert(1)</script> & "quotes"');
    // The clipboard's writer shares the flow, and the same escaping.
    expect(writeClipboard(hostile, []).html).not.toMatch(/<script|url\(|javascript:/);
  });

  it("marks languages and right-to-left text for browsers and screen readers", () => {
    const { html } = writeStaticHtml(
      model([
        p("", {
          rtl: true,
          runs: [
            { text: "مرحبا", font: 0, size: 11, rtl: true, lang: "ar" },
            { text: "x", font: 0, size: 11, lang: 'en"><script>' },
          ],
        }),
      ]),
      [],
    );
    expect(html).toMatch(/<p dir="rtl" style="[^"]*direction:rtl"><span lang="ar" dir="rtl" /);
    expect(html).not.toContain("<script");
    expect(staticHtmlProblems(html)).toEqual([]);
  });

  it("writes equations as MathML, labelled with their linear text", () => {
    const { html, text } = writeStaticHtml(
      model([
        math(
          [
            { t: "r", text: "x" },
            { t: "s", e: [{ t: "r", text: "y" }], sup: [{ t: "r", text: "2" }] },
            { t: "r", text: "=" },
            { t: "f", num: [{ t: "r", text: "1" }], den: [{ t: "r", text: "2" }] },
            { t: "r", text: "sin", sty: "p" },
            { t: "rad", e: [{ t: "r", text: "a+b" }] },
            { t: "d", open: "(", close: ")", e: [{ t: "r", text: "<" }] },
            { t: "nary", chr: "∑", limits: true, sub: [{ t: "r", text: "i" }], sup: [{ t: "r", text: "n" }], e: [] },
            { t: "acc", chr: "\u0302", e: [{ t: "r", text: "v" }] },
            { t: "m", rows: [[[{ t: "r", text: "1" }], []]], align: ["left", "center"] },
            { t: "r", text: "speed", nor: true },
          ],
          true,
        ),
      ]),
      [],
    );
    expect(staticHtmlProblems(html)).toEqual([]);
    expect(html).toContain('<math display="block" aria-label="xy^2=1/2sin√(a+b)(&lt;)∑_i^n v(1, )speed"');
    expect(html).toContain("<mi>x</mi><msup><mrow><mi>y</mi></mrow><mrow><mn>2</mn></mrow></msup><mo>=</mo>");
    expect(html).toContain("<mfrac><mrow><mn>1</mn></mrow><mrow><mn>2</mn></mrow></mfrac>");
    expect(html).toContain('<mi mathvariant="normal">sin</mi>');
    expect(html).toContain("<msqrt><mi>a</mi><mo>+</mo><mi>b</mi></msqrt>");
    expect(html).toContain('<mo fence="true">(</mo><mo>&lt;</mo><mo fence="true">)</mo>');
    expect(html).toContain('<munderover><mo largeop="true" movablelimits="false">∑</mo>');
    expect(html).toContain('<mover accent="true"><mrow><mi>v</mi></mrow><mo>ˆ</mo></mover>');
    expect(html).toContain('<mtable><mtr><mtd style="text-align:left"><mn>1</mn></mtd><mtd></mtd></mtr></mtable>');
    expect(html).toContain("<mtext>speed</mtext>");
    // No font-family: browsers' math font draws it.
    expect(html).toMatch(/<math display="block" aria-label="[^"]*" style="font-size:11pt">/);
    expect(text).toContain("1/2");
  });

  it("puts pictures in as data URLs, or as the URLs a resolver gives, their alternative the text drawn in them", () => {
    const m = model(
      [
        { type: "drawing", width: 100, height: 50, indent: 40, picture: { index: 0, x: 0, y: 0 } },
        { type: "drawing", width: 100, height: 50, indent: 0, picture: { index: 1, x: 0, y: 0 } },
        { type: "drawing", width: 100, height: 50, indent: 0, placed: true, picture: { index: 2, x: 0, y: 0 } },
      ],
      {
        pictures: [
          { width: 100, height: 50, page: 0, x: 0, y: 0, text: "Hello circle" },
          { width: 100, height: 50, page: 0, x: 0, y: 0, alt: "A cell", text: "nucleus" },
          { width: 100, height: 50, page: 0, x: 0, y: 0, text: "background" },
        ],
      },
    );
    const inline = writeStaticHtml(m, [picture, picture, picture]);
    expect(staticHtmlProblems(inline.html)).toEqual([]);
    expect(inline.html).toContain(`src="data:image/png;base64,${Buffer.from(PNG).toString("base64")}"`);
    expect(inline.html).toContain('alt="Hello circle"');
    expect(inline.html).toContain('alt="A cell"');
    // A placed picture (a page's background, a logo) isn't in the flow.
    expect(inline.html.match(/<img/g)).toHaveLength(2);
    // Shrinks to fit a narrow screen; a picture Typst indented stays on it.
    expect(inline.html).toContain("max-width:100%;height:auto");
    expect(inline.html).toContain("margin-left:max(0px,min(40pt,calc(100% - 100pt)))");
    expect(inline.text).toBe("Hello circle\nA cell");

    const asked: number[] = [];
    const hosted = writeStaticHtml(m, [picture, picture, picture], {
      picture: (pic) => {
        asked.push(pic.index);
        expect(pic).toMatchObject({ width: 100, height: 50, svg: "<svg/>" });
        return pic.index === 0 ? `https://cdn.example/a.png?x="1"` : null;
      },
    });
    expect(asked).toEqual([0, 1]);
    expect(hosted.html).toContain('src="https://cdn.example/a.png?x=&quot;1&quot;"');
    expect(hosted.html.match(/<img/g)).toHaveLength(1);
  });

  it("titles the document with its first top-level heading and describes it with the text after it", () => {
    const long = "Read the passage and answer the questions that follow it, in full sentences. ".repeat(4);
    const r = writeStaticHtml(
      model([p("Unit 3", { heading: 2 }), p("The Water Cycle", { heading: 1 }), p("Part A", { heading: 2 }), p(long)]),
      [],
    );
    expect(r.title).toBe("The Water Cycle");
    expect(r.description.length).toBeLessThanOrEqual(160);
    expect(r.description.startsWith("Read the passage")).toBe(true);
    expect(r.description.endsWith("…")).toBe(true);
    expect(r.description).not.toMatch(/\s…$/);
  });

  it("titles a document without headings by its larger first line, or not at all", () => {
    const big = (text: string) => p("", { runs: [{ text, font: 1, size: 20 }] });
    expect(writeStaticHtml(model([big("Spelling Test"), p("Write each word.")]), []).title).toBe("Spelling Test");
    expect(writeStaticHtml(model([p("Just text."), p("More.")]), [])).toMatchObject({
      title: null,
      description: "Just text. More.",
    });
    expect(writeStaticHtml(model([]), [])).toMatchObject({ title: null, description: "", text: "" });
  });

  it("makes a heading deeper than HTML's six an <h6>", () => {
    const { html } = writeStaticHtml(model([p("Deep", { heading: 9 })]), []);
    expect(html).toContain("<h6 ");
  });

  it("keeps a table Typst centred on a narrow screen", () => {
    const { html } = writeStaticHtml(
      model([
        {
          type: "table",
          indent: 120,
          columns: [100, 100],
          rows: [
            {
              cantSplit: true,
              cells: [
                { col: 0, margins: { top: 2, right: 2, bottom: 2, left: 2 }, borders: {}, blocks: [p("a")] },
                { col: 1, margins: { top: 2, right: 2, bottom: 2, left: 2 }, borders: {}, blocks: [p("b")] },
              ],
            },
          ],
        },
      ]),
      [],
    );
    expect(html).toContain("margin-left:max(0px,min(120pt,calc(100% - 200pt)));max-width:100%");
    expect(staticHtmlProblems(html)).toEqual([]);
  });
});
