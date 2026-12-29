// check_paged's `layout`: what is wrong with a page that compiled (src/layout.rs), and compile_png.
import { describe, expect, it } from "vitest";
import { benchDoc, SMOKE } from "./support/documents.js";
import { newEngine } from "./support/engine.js";

const engine = newEngine();
const PAGE = "#set page(width: 200pt, height: 200pt, margin: 10pt)\n";
const check = (source: string) => {
  engine.set_source("/main.typ", source);
  const r = engine.check_paged(true);
  expect(r.ok).toBe(true);
  return (r.layout ?? []).map((d) => ({
    code: d.code,
    message: d.message,
    at: d.span && source.slice(d.span.from, d.span.to),
  }));
};

describe("layout checks", () => {
  it.each([
    ["layout/overlap", "Hello world there\n#place(top + left)[Another title here]", "Another title here"],
    ["layout/off-page", "#place(dx: 120pt)[Wide words running away]", "Wide words running away"],
    [
      "layout/clipped-text",
      "#box(height: 8pt, width: 60pt, clip: true)[Some words that go on]",
      "Some words that go on",
    ],
    [
      "layout/hidden-text",
      "Buried words here\n#place(top + left, rect(width: 180pt, height: 50pt, fill: red))",
      "Buried words here",
    ],
    ["layout/low-contrast", '#text(fill: rgb("#fefefe"))[Nearly invisible]', "Nearly invisible"],
    ["layout/low-contrast", "#rect(fill: navy)[#text(fill: navy.lighten(5%))[Lost on its panel]]", "Lost on its panel"],
  ])("%s: %s", (code, body, at) => {
    expect(check(PAGE + body)).toMatchObject([{ code, at }]);
  });

  it("finds a descender in the line below, where the lines' boxes only touch", () => {
    const body =
      '#set text(top-edge: "x-height", bottom-edge: "baseline", size: 20pt)\n#stack(spacing: 1pt)[gypsy joggy][hill birds]';
    expect(check(PAGE + body)).toMatchObject([{ code: "layout/overlap" }]);
  });

  it("finds tiny text once there is enough of it", () => {
    expect(check(`${PAGE}#text(3pt)[${"small print goes on ".repeat(8)}]`)).toMatchObject([
      { code: "layout/tiny-text" },
    ]);
    expect(check(`${PAGE}E = mc#super[2] #text(4pt)[a credit]`)).toEqual([]);
  });

  it("finds nothing in what is meant", () => {
    for (const body of [
      "= Fine\n#rect(fill: black)[#text(white)[White on black]]",
      // A shadow, a watermark, cut-out letters, a poster's type off the paper, text on a picture's panel.
      "#place(dx: 1pt, dy: 1pt, text(gray)[Shadowed title])#place(text(black)[Shadowed title])",
      '#place(center + horizon, rotate(-30deg, text(40pt, fill: rgb("#f4f4f4"))[DRAFT]))\nThe body of the page.',
      "#place(rect(width: 20pt, height: 20pt, fill: yellow))#place(dx: 3pt, dy: 3pt)[Z]#place(dx: 9pt, dy: 4pt)[A]",
      "#place(dx: 60pt, dy: 40pt, text(90pt)[BIGGER])",
      "#place(rect(width: 100%, height: 60pt, fill: navy))#place(dx: 8pt, dy: 8pt, text(white)[Over the panel])",
    ])
      expect(check(PAGE + body), body).toEqual([]);
    expect(check(SMOKE)).toEqual([]);
    expect(check(benchDoc())).toEqual([]);
  });

  it("is only there when asked for, and not for a document that fails", () => {
    engine.set_source("/main.typ", SMOKE);
    expect(engine.check_paged().layout).toBeUndefined();
    engine.set_source("/main.typ", "#nope");
    expect(engine.check_paged(true).layout).toBeUndefined();
  });
});

describe("compile_png", () => {
  it("draws the first pages, their longer side as asked", () => {
    engine.set_source("/main.typ", "#set page(width: 100pt, height: 200pt)\nOne #pagebreak() Two #pagebreak() Three");
    const r = engine.compile_png(400, 2);
    expect(r.ok).toBe(true);
    expect(r.pageCount).toBe(3);
    expect(r.png).toHaveLength(2);
    const png = r.png?.[0] as Uint8Array;
    expect([...png.slice(1, 4)].map((b) => String.fromCharCode(b)).join("")).toBe("PNG");
    const size = new DataView(png.buffer, png.byteOffset);
    expect([size.getUint32(16), size.getUint32(20)]).toEqual([200, 400]);
  });
});
