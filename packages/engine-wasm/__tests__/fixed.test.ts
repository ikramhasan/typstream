// A free layout's DOCX model (src/fixed.rs): what is on a page, at its place.
import { describe, expect, it } from "vitest";
import { newEngine } from "./support/engine.js";

const engine = newEngine();
// biome-ignore lint/suspicious/noExplicitAny: the model's JSON, read field by field
type Any = any;
const model = (source: string) => {
  engine.set_source("/main.typ", source);
  const r = engine.compile_docx_model(false, false, true);
  expect(r.ok).toBe(true);
  const m = JSON.parse(r.model ?? "{}") as Any;
  return { ...m, data: r, objects: m.fixed[0].objects as Any[] };
};
const PAGE = "#set page(width: 300pt, height: 300pt, margin: 20pt)\n";
const text = (o: Any): string =>
  o.paragraphs.map((p: Any) => p.runs.map((r: Any) => (r.break ? "|" : r.text)).join("")).join("¶");
const WORDS = "The harbour opened late and the ferries waited outside in the fog for hours. ".repeat(3).trim();

describe("free layout DOCX model", () => {
  it("makes a justified story one box with its paragraphs, their lines free to wrap", () => {
    const m = model(
      `${PAGE}#set par(justify: true, first-line-indent: 1em)\n#block(width: 160pt)[${WORDS}\n\nA second paragraph that is long enough to wrap onto another line of it.]`,
    );
    expect(m.objects).toHaveLength(1);
    const [box] = m.objects;
    expect(box.type).toBe("text");
    expect(box.x).toBeCloseTo(20, 1);
    expect(box.width).toBeCloseTo(160.3, 0);
    expect(box.paragraphs.map((p: Any) => p.align)).toEqual(["justify", "justify"]);
    expect(box.paragraphs[1].firstLine).toBeCloseTo(11, 0);
    // The words as they are written, whatever breaks and hyphens hold the lines.
    expect(
      text(box)
        .replace(/\u00ad/g, "")
        .replace(/-?\|/g, " ")
        .replace(/ +/g, " "),
    ).toContain("the ferries waited outside");
  });

  it("goes on in the next column's box, its last line full", () => {
    const m = model(
      `#set page(width: 300pt, height: 80pt, margin: 10pt, columns: 2)\n#set par(justify: true)\n${WORDS}`,
    );
    expect(m.objects.map((o: Any) => o.type)).toEqual(["text", "text"]);
    expect(text(m.objects[0]).endsWith("|")).toBe(true);
    expect(text(m.objects[1]).endsWith("|")).toBe(false);
    expect(m.objects[1].x).toBeGreaterThan(150);
  });

  it("keeps rules, panels and curves as shapes, in paint order with the text on them", () => {
    const m = model(
      `${PAGE}#place(rect(width: 100pt, height: 40pt, fill: red))#place(dx: 5pt, dy: 5pt)[On it]\n#place(dy: 60pt, line(length: 50pt, stroke: 2pt))#place(dy: 80pt, circle(radius: 10pt, stroke: blue))`,
    );
    expect(m.objects.map((o: Any) => o.type)).toEqual(["shape", "text", "shape", "shape"]);
    expect(m.objects[0]).toMatchObject({ x: 20, y: 20, width: 100, height: 40, fill: "FF4136" });
    expect(m.objects[2]).toMatchObject({ x: 20, y: 79, width: 50, height: 2, fill: "000000" });
    expect(m.objects[3].path[0]).toBe("M");
    expect(m.objects[3].stroke).toBe("0074D9");
  });

  it("holds sizes, spacing, links and turned text", () => {
    const m = model(
      `${PAGE}#text(9.2pt)[Nine point two]\n\n#text(tracking: 1pt)[SPACED]\n\n#link("https://example.com")[A link]\n\n#rotate(-20deg, reflow: true, text(8pt)[A longer note set at an angle on the page, too long for a label])`,
    );
    const runs = m.objects.flatMap((o: Any) => o.paragraphs?.flatMap((p: Any) => p.runs) ?? []);
    expect(runs[0]).toMatchObject({ size: 9, scale: 102 });
    expect(runs.find((r: Any) => r.text === "SPACED").tracking).toBeCloseTo(1, 1);
    expect(runs.find((r: Any) => r.text === "A link").link).toBe("https://example.com");
    expect(m.objects.find((o: Any) => o.rotate)?.rotate).toBeCloseTo(340, 0);
  });

  it("draws what Word can't, and says so", () => {
    const m = model(`${PAGE}#text(30pt, fill: gradient.linear(red, blue))[Gradient]`);
    expect(m.objects.map((o: Any) => o.type)).toEqual(["picture"]);
    expect(m.data.diagnostics.map((d: Any) => d.code)).toEqual(["docx/fallback"]);
  });

  it("keeps a paragraph whole across underlined, struck and boxed words", () => {
    const m = model(
      `${PAGE}A sentence with an #underline[underlined] word and a #strike[struck] one, then #box(fill: aqua, inset: 2pt)[boxed] ones until it wraps onto another line.`,
    );
    const boxes = m.objects.filter((o: Any) => o.type === "text");
    expect(boxes).toHaveLength(1);
    expect(boxes[0].paragraphs).toHaveLength(1);
    expect(text(boxes[0]).replace(/\|/g, " ").replace(/ +/g, " ")).toBe(
      "A sentence with an underlined word and a struck one, then boxed ones until it wraps onto another line.",
    );
  });

  it("paints a highlight on a later line under the words, not over them", () => {
    const m = model(`${PAGE}First line \\\n#highlight(fill: yellow)[Second line] goes on.`);
    expect(m.objects.map((o: Any) => o.type)).toEqual(["shape", "text"]);
    // A panel between paragraphs still parts them.
    const p = model(`${PAGE}Above.\n\n#block(fill: aqua, inset: 12pt)[In a panel]\n\nBelow.`);
    expect(p.objects.map((o: Any) => o.type)).toEqual(["text", "shape", "text", "text"]);
  });

  it("pictures things far apart one by one, and a page's gradient small", () => {
    const far = model(
      `#set page(paper: "a2", margin: 2cm)\n#place(top, text(60pt, fill: gradient.linear(red, blue))[Top])\n#place(bottom, skew(ax: -12deg, text(30pt)[Bottom]))`,
    );
    expect(far.objects.map((o: Any) => o.type)).toEqual(["picture", "picture"]);
    for (const o of far.objects) expect(o.height).toBeLessThan(120);
    // Scattered bits are one drawing.
    const bits = model(
      `${PAGE}#for i in range(12) { place(dx: 20pt * i, dy: 20pt * calc.rem(i * 5, 12), rect(width: 2pt, height: 2pt, fill: gradient.linear(red, blue))) }`,
    );
    expect(bits.objects.map((o: Any) => o.type)).toEqual(["picture"]);
    const page = model(`#set page(paper: "a2", fill: gradient.linear(red, blue))\nHello`);
    expect(page.objects.map((o: Any) => o.type)).toEqual(["picture", "text"]);
    const png = page.data.pictures?.[0]?.png ?? page.data.take_pictures?.()[0]?.png;
    if (png) expect(new DataView(png.buffer, png.byteOffset).getUint32(16)).toBeLessThan(1200);
  });

  it("sets an equation on one line as text, and pictures a built-up one whole", () => {
    const m = model(`${PAGE}So $x + 1 = y$ holds and $a_1 < b^2$ too.`);
    expect(m.objects.map((o: Any) => o.type)).toEqual(["text"]);
    expect(text(m.objects[0]).normalize("NFKC")).toMatch(/^So x\+1=y holds and a1<b2 too\.$/);
    // The room around a sign is its letter's spacing.
    const runs = m.objects[0].paragraphs[0].runs;
    expect(runs.find((r: Any) => r.text.normalize("NFKC") === "+").tracking).toBeGreaterThan(1.5);
    const big = model(`${PAGE}Above.\n$ sum_(i=1)^n i = (n(n+1))/2 $\nBelow.`);
    expect(big.objects.map((o: Any) => o.type)).toEqual(["text", "picture", "text"]);
    expect(big.data.diagnostics.map((d: Any) => [d.code, d.hints.length])).toEqual([["docx/fallback", 0]]);
    // Its text goes with it: what the check leaves out of the lines.
    expect(big.pictures[0].text.normalize("NFKC")).toContain("=");
  });

  it("leaves the footer and the next page's header out of an equation that ends a page", () => {
    const m = model(
      `#set page(width: 300pt, height: 100pt, margin: 25pt, numbering: "1", header: [Head], background: rect(width: 100%, height: 10pt, fill: aqua))\nText\n\n$ E = m c^2 $\n\nNext page`,
    );
    expect(m.pictures).toEqual([]);
    const words = m.fixed.map((p: Any) =>
      p.objects.map((o: Any) => (o.type === "text" ? text(o).normalize("NFKC") : o.type)),
    );
    expect(words).toEqual([
      ["shape", "Head¶Text", "E=mc2", "1"],
      ["shape", "Head¶Next page", "2"],
    ]);
    // One that ends a column over a footnote ends in the next column: the pages after it are text.
    const columns = model(
      `#set page(width: 300pt, height: 120pt, margin: 25pt, columns: 2, numbering: "1")\nFirst#footnote[A note.]\n\n$ E = m c^2 $\n#colbreak()\nSecond\n#pagebreak()\nThird\n#pagebreak()\nFourth`,
    );
    expect(columns.pictures).toEqual([]);
    const natural = model(
      `#set page(width: 300pt, height: 120pt, margin: 25pt, columns: 2, numbering: "1")\nFirst#footnote[A note.]\n\n$ E = m c^2 $\n\n${"Words that fill the pages after it. ".repeat(20)}`,
    );
    expect(natural.fixed.length).toBeGreaterThan(2);
    expect(natural.pictures).toEqual([]);
    // Built up, it is the only picture.
    const big = model(
      `#set page(width: 300pt, height: 100pt, margin: 25pt, numbering: "1", header: [Head])\n$ x = 1/2 $\n\nNext\n\npage\n\nhere`,
    );
    expect(big.pictures).toHaveLength(1);
    expect(big.pictures[0].text).not.toContain("Head");
  });

  it("keeps the words of neighbouring cells apart", () => {
    const m = model(`${PAGE}#table(columns: 3, inset: 2pt, [Mon], [Tue], [Wed])`);
    const boxes = m.objects.filter((o: Any) => o.type === "text");
    expect(boxes.map(text)).toEqual(["Mon", "Tue", "Wed"]);
    expect(boxes[1].x).toBeGreaterThan(boxes[0].x + 15);
    // A script (the font's own small 2, which is Word's subscript) or a box in a paragraph is its line's.
    const p = model(`${PAGE}H#sub[2]O and #box(inset: 2pt)[boxed].`);
    expect(p.objects.map((o: Any) => o.type)).toEqual(["text"]);
    const runs = p.objects[0].paragraphs[0].runs;
    expect(runs.filter((r: Any) => r.script).map((r: Any) => [r.text, r.script])).toEqual([["2", "subscript"]]);
    // So are they in no paragraph, as in a `place`; two of those are apart.
    const placed = model(
      `${PAGE}#place[area $A = pi r$, #box(inset: 2pt)[boxed].]#place(dy: 50pt)[Jazz#h(4pt)Night]#place(dx: 60pt, dy: 50pt)[Next]`,
    );
    expect(placed.objects.map((o: Any) => text(o).normalize("NFKC"))).toEqual([
      "area A=πr, boxed.",
      "JazzNight",
      "Next",
    ]);
  });

  it("says which page a picture is on", () => {
    const m = model(`${PAGE}One #pagebreak() #text(30pt, fill: gradient.linear(red, blue))[Two]`);
    expect(m.pictures.map((p: Any) => [p.page, p.text])).toEqual([[1, "Two"]]);
  });

  it("names its fonts apart from installed ones, a subset of each", () => {
    const m = model(`${PAGE}Plain *bold* _italic_`);
    expect(m.fonts.map((f: Any) => [f.name, f.bold, f.italic, f.subset])).toEqual([
      ["Libertinus Serif E", false, false, true],
      ["Libertinus Serif E", true, false, true],
      ["Libertinus Serif E", false, true, true],
    ]);
  });

  it("scales a page bigger than Word's down to 22 inches", () => {
    engine.set_source("/main.typ", "#set page(width: 3168pt, height: 1000pt)\nBig");
    const { fixed } = JSON.parse(engine.compile_docx_model(false, false, true).model ?? "{}");
    expect([fixed[0].width, fixed[0].height]).toEqual([1584, 500]);
  });
});
