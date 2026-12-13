// The DOCX export's document model (`compile_docx_model`, #131): what tools/docx-check measures for the Latin corpus
// (layout against Typst's PDF), here for every script and for what that check can't see.
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { Engine, newEngine } from "./support/engine.js";

const engine = newEngine();
const dist = new URL("../dist/", import.meta.url);
for (const f of readdirSync(new URL("fonts/", dist)))
  if (f.startsWith("Noto")) Engine.add_font(readFileSync(new URL(`fonts/${f}`, dist)));

const model = (source: string) => {
  engine.set_source("/main.typ", source + Engine.docx_margin_probe());
  const result = engine.compile_docx_model();
  expect(result.ok, result.diagnostics.map((d) => d.message).join("; ")).toBe(true);
  return JSON.parse(result.model as string);
};

/** Whether a TrueType font's cmap (format 4 or 12 subtables) maps `char`. */
const maps = (font: Uint8Array, char: string): boolean => {
  const view = new DataView(font.buffer, font.byteOffset, font.byteLength);
  const code = char.codePointAt(0) as number;
  let cmap = 0;
  for (let i = 0; i < view.getUint16(4); i++)
    if (String.fromCharCode(...font.subarray(12 + 16 * i, 16 + 16 * i)) === "cmap") cmap = view.getUint32(20 + 16 * i);
  for (let i = 0; i < view.getUint16(cmap + 2); i++) {
    const at = cmap + view.getUint32(cmap + 8 + 8 * i);
    if (view.getUint16(at) === 12)
      for (let g = 0; g < view.getUint32(at + 12); g++) {
        const r = at + 16 + 12 * g;
        if (code >= view.getUint32(r) && code <= view.getUint32(r + 4)) return true;
      }
    if (view.getUint16(at) === 4 && code <= 0xffff) {
      const segs = view.getUint16(at + 6) / 2;
      for (let k = 0; k < segs; k++)
        if (code <= view.getUint16(at + 14 + 2 * k) && code >= view.getUint16(at + 16 + 2 * segs + 2 * k)) return true;
    }
  }
  return false;
};

describe("compile_docx_model", () => {
  it("reads every edu corpus document that compiles, in every script", () => {
    const corpus = new URL("../../../corpus/edu/", import.meta.url);
    for (const f of readdirSync(new URL("assets/", corpus)))
      engine.set_file(`/assets/${f}`, readFileSync(new URL(`assets/${f}`, corpus)));
    let read = 0;
    for (const name of readdirSync(corpus).filter((n) => n.endsWith(".typ"))) {
      const source = readFileSync(new URL(name, corpus), "utf8");
      engine.set_source("/main.typ", source);
      if (!engine.check_paged().ok) continue;
      expect(model(source).sections, name).toHaveLength(1);
      read++;
    }
    expect(read).toBeGreaterThan(20);
  });

  it("orders a line's pieces whose baselines creep apart (a sort by baselines within a tolerance panicked)", () => {
    // Each box sits 0.3 pt lower than the one before: neighbours share a line, the first and the third don't.
    const boxes = Array.from({ length: 60 }, (_, i) => `#box(baseline: ${(i % 7) * 0.3}pt)[w${i}]`).join(" ");
    const runs = model(`${boxes}\n`).sections[0].blocks.flatMap((b: { runs?: { text?: string }[] }) => b.runs ?? []);
    expect(runs.map((r: { text?: string }) => r.text ?? "").join("")).toContain("w0");
  });

  describe("scripts (#134)", () => {
    type Run = { text?: string; rtl?: boolean; lang?: string; gap?: number };
    type Block = { type: string; rtl?: boolean; runs?: Run[]; list?: { id: number; label: string }; rows?: unknown[] };
    const blocks = (source: string): Block[] => model(source).sections[0].blocks;
    const text = (b?: Block) => (b?.runs ?? []).map((r) => r.text ?? "").join("");

    it("writes Arabic in logical order, right to left, with a left-to-right word in place", () => {
      const sentence = "لماذا تبدو الشمس أكبر؟ استخدم كلمة distance (المسافة) في إجابتك.";
      const [title, line] = blocks(`#set text(lang: "ar")\n= اختبار قصير: الجهاز الشمسي\n\n${sentence}\n`);
      // Its dots are items of their own in Typst's frames, each repeating its letter: they are drawn, not written.
      expect(text(title)).toBe("اختبار قصير: الجهاز الشمسي");
      expect(title?.rtl).toBe(true);
      expect(text(line)).toBe(sentence);
      expect(line?.runs?.find((r) => r.text === "distance")).not.toHaveProperty("rtl");
      expect(
        line?.runs?.filter((r) => /[\u0600-\u06ff]/.test(r.text ?? "")).every((r) => r.rtl && r.lang === "ar"),
      ).toBe(true);
    });

    it("writes a left-to-right paragraph in a right-to-left document left to right", () => {
      const note = "Teacher note (left to right): answers 1-ب، 2-ب. Jupiter is 5th.";
      const [p] = blocks(`#set text(lang: "ar")\n#text(dir: ltr)[${note}]\n`);
      expect(text(p)).toBe(note);
      expect(p?.rtl).toBeUndefined();
    });

    it("writes Bengali and Devanagari once, though Typst draws vowel signs apart", () => {
      for (const words of ["গুণের অনুশীলনী: তৃতীয় শ্রেণি", "विज्ञान कार्यपत्रक: पदार्थ की अवस्थाएँ"])
        expect(text(blocks(`${words}\n`)[0])).toBe(words);
    });

    it("measures a right-to-left list's labels from the right", () => {
      const out = blocks(`#set text(lang: "ar")\n- الزهرة\n- عطارد\n`);
      expect(out.map(text)).toEqual(["الزهرة", "عطارد"]);
      expect(out.every((b) => b.rtl && b.list?.label === "•")).toBe(true);
      const list = model(`#set text(lang: "ar")\n- الزهرة\n`).lists[0];
      expect(list.labelLeft).toBeCloseTo(0, 0);
      expect(list.bodyLeft).toBeGreaterThan(list.labelRight);
    });

    it("numbers a right-to-left table's columns as drawn, left to right", () => {
      const [table] = blocks(`#set text(lang: "ar")\n#table(columns: 3, [أ], [ب], [ج])\n`);
      const cells = (table?.rows?.[0] as { cells: { col: number; blocks: Block[] }[] }).cells;
      expect(cells.map((c) => [c.col, text(c.blocks[0])]).sort()).toEqual([
        [0, "ج"],
        [1, "ب"],
        [2, "أ"],
      ]);
    });

    it("writes labels Word has no numbering for as text, and Devanagari page numbers as Word's Hindi numbers", () => {
      const out = model(`#set page(numbering: "१")\n#set enum(numbering: "১.")\n+ এক\n+ দুই\n`);
      expect(out.lists[0].format).toBe("none");
      expect(out.sections[0].pageNumbering).toEqual({ format: "hindiNumbers", start: 1 });
    });
  });

  describe("rules, borders and blanks where Typst draws them (tools/conformance's ink check)", () => {
    type Run = { text?: string; gap?: number; underline?: boolean; raise?: number; tab?: boolean; picture?: Picture };
    type Picture = { index: number; y: number; line?: number };
    type Cell = { margins: Record<string, number>; borders: Record<string, unknown>; blocks: Block[] };
    type Block = {
      type: string;
      before?: number;
      runs?: Run[];
      rows?: { pageBreak?: boolean; cells: Cell[] }[];
      indent?: number;
      height?: number;
      breakable?: boolean;
    };
    // The layout profile's lines (packages/engine's LAYOUT_PROFILE): the line boxes the model measures from.
    const PROFILE =
      "#show text: set text(top-edge: 1.054em, bottom-edge: -0.246em)\n#set par(leading: 0pt, spacing: 0.56em)\n";
    const blocks = (source: string): Block[] => model(source).sections[0].blocks;

    it("raises a blank drawn on the baseline so its underline lands there, and leaves edu's at the underline", () => {
      const [own, edu] = blocks(
        "I #box(width: 3cm, stroke: (bottom: 0.5pt)) went.\n\nI #box(width: 3cm, height: 0.3em, baseline: 0.078em, stroke: (bottom: 0.5pt)) went.\n",
      );
      // Libertinus Serif's underline is 0.078em below the baseline (its post table): 0.86 pt at 11 pt.
      expect(own?.runs?.[1]).toMatchObject({ gap: 85.04, underline: true, raise: 0.86 });
      expect(edu?.runs?.[1]).toMatchObject({ gap: 85.04, underline: true });
      expect(edu?.runs?.[1]).not.toHaveProperty("raise");
    });

    it("keeps a blank next to h(1fr) underlined, and the room after it a tab", () => {
      const [line] = blocks(
        "Name: #box(width: 4cm, stroke: (bottom: 0.5pt)) #h(1fr) Date: #box(width: 2cm, stroke: (bottom: 0.5pt))\n",
      );
      expect(
        line?.runs?.map((r) => (r.tab ? "tab" : r.gap ? `gap ${r.gap}${r.underline ? " underlined" : ""}` : r.text)),
      ).toEqual(["Name: ", "gap 113.39 underlined", "tab", "Date: ", "gap 56.69 underlined"]);
    });

    it("takes the half of a rule's stroke Typst draws in the gap after it off the next gap", () => {
      const out = blocks(
        `${PROFILE}#set enum(spacing: 0pt)\n${[1, 2, 3].map((i) => `+ Item ${i}. #line(length: 3cm, stroke: 2pt)\n`).join("")}+ Last.\n`,
      );
      const rules = out.filter((b) => b.type === "rule");
      // Typst's line has no height, the rule is as tall as the stroke: the item after it starts half of it higher.
      expect(rules.map((r) => r.before)).toEqual([5.16, 4.16, 4.16]);
    });

    it("gives a table's cells their borders where it goes on to another page", () => {
      const [table] = blocks(
        "#set page(height: 200pt)\n#v(80pt)\n#table(columns: 2, ..range(16).map(i => [Row #i]))\n",
      );
      const rows = table?.rows ?? [];
      // Its strokes there start half their thickness above the top margin: they aren't the page header's.
      expect(rows.some((r) => r.pageBreak)).toBe(true);
      for (const row of rows)
        for (const cell of row.cells)
          expect(Object.keys(cell.borders).sort()).toEqual(["bottom", "left", "right", "top"]);
    });

    it("holds the room a cell's block left on a page when Typst moved the block on whole", () => {
      const [grid] = blocks(
        "#set page(height: 200pt)\n#v(110pt)\n#grid(columns: (1cm, 1fr), [5.], [Write about your weekend.\n  #block(breakable: false)[#for i in range(4) { block(above: 10pt, line(length: 100%)) }]])\n",
      );
      const cell = grid?.rows?.[0]?.cells[1]?.blocks ?? [];
      expect(cell.map((b) => b.type)).toEqual(["p", "drawing", "rule", "rule", "rule", "rule"]);
      expect(cell[1]).toMatchObject({ breakable: true });
      expect(cell[1]?.height).toBeGreaterThan(20);
    });

    it("makes a picture of a box stroked on its sides, anchored to its line where Typst lowered it", () => {
      const runs = blocks(
        `${PROFILE}#box(width: 0.8em, height: 0.8em, stroke: 0.5pt) Claim. #box(width: 0.9em, height: 0.9em, stroke: 0.6pt, baseline: 0.2em) Two.\n`,
      )[0]?.runs;
      const [first, second] = (runs ?? []).filter((r) => r.picture);
      // With its stroke's outer half; the second's top 8 pt above the baseline, 3.59 pt below the line's top.
      expect(first).toMatchObject({ gap: 9.3, picture: { y: -9.05 } });
      expect(first?.picture).not.toHaveProperty("line");
      expect(second).toMatchObject({ gap: 10.5, picture: { y: -8, line: 3.59 } });
    });

    it("measures a box's insets from the boxes in it, not their text", () => {
      const [outer] = blocks(
        "#rect(width: 7cm, inset: 0pt)[#rect(width: 100%, height: 1cm)[#align(center + horizon)[Upper]] #rect(width: 100%, height: 1cm)[#align(center + horizon)[Lower]]]\n",
      );
      const cell = outer?.rows?.[0]?.cells[0];
      expect(cell?.margins.left).toBe(0);
      expect(cell?.blocks.map((b) => b.indent)).toEqual([0, 0]);
    });

    it("gives columns filling the page the room above them in full", () => {
      const out = blocks(
        `${PROFILE}#set page(columns: 2)\n#place(top + center, scope: "parent", float: true)[Title]\n== A\nText.\n#colbreak()\n== B\nText.\n`,
      );
      // The float's clearance, 1.5em: not a point less, as for a block pushed to its page's bottom.
      expect(out.map((b) => [b.type, b.before])).toEqual([
        ["p", 0],
        ["columns", 16.5],
      ]);
    });
  });

  describe("lines as Typst set them, which the line comparison alone passed", () => {
    type Run = {
      text?: string;
      gap?: number;
      underline?: boolean;
      fill?: string;
      break?: boolean;
      strike?: boolean;
      picture?: { index: number };
    };
    type Block = {
      type: string;
      align?: string;
      placed?: boolean;
      width?: number;
      heading?: number;
      before?: number;
      writable?: number;
      indent?: { left: number; firstLine: number } | number;
      list?: { id: number; label: string };
      runs?: Run[];
      picture?: { index: number };
      rows?: {
        cells: { margins: Record<string, number>; borders: Record<string, { style?: string }>; blocks: Block[] }[];
      }[];
    };
    const PROFILE =
      "#show text: set text(overhang: false, top-edge: 1.054em, bottom-edge: -0.246em)\n#set par(leading: 0pt, spacing: 0.56em)\n";
    const blocks = (source: string): Block[] => model(PROFILE + source).sections[0].blocks;
    const show = (r: Run) =>
      r.break
        ? "\\"
        : r.gap !== undefined
          ? `[${r.gap}${r.underline ? " u" : ""}${r.fill ? ` ${r.fill}` : ""}]`
          : r.text;

    it("keeps a blank that is a list item's whole body on its label's line, not a rule under it", () => {
      // `1. ` starts a cell's list: a matching exercise's numbered blank.
      const [table] = blocks(
        "#table(columns: 2, stroke: none, [1. #box(width: 2em, stroke: (bottom: 0.6pt), height: 1em)], [la manzana])\n",
      );
      const cell = table?.rows?.[0]?.cells[0]?.blocks ?? [];
      expect(cell.map((b) => b.type)).toEqual(["p"]);
      expect(cell[0]?.list?.label).toBe("1.");
      expect(cell[0]?.runs?.map(show)).toEqual(["[22 u]"]);
    });

    it("underlines a blank after room: a term's whole description, a line's start", () => {
      const [term, line] = blocks(
        "/ Reason: #box(width: 5em, stroke: (bottom: 0.5pt))\n\n#box(width: 4em, stroke: (bottom: 0.5pt)) is the capital.\n",
      );
      expect(term?.runs?.map(show)).toEqual(["Reason", "[6.6]", "[55 u]"]);
      expect(line?.runs?.map(show)).toEqual(["[44 u]", " is the capital."]);
    });

    it("keeps the label of a list item Typst centred where Typst set it, its body after it", () => {
      const [table] = blocks("#table(columns: (4cm, 4cm), align: center, [1. run], [10. write])\n");
      const [one, ten] = (table?.rows?.[0]?.cells ?? []).map((c) => c.blocks[0]);
      // Word would centre the number with the word: the paragraphs start where Typst set the words.
      for (const p of [one, ten]) expect(p).toMatchObject({ align: "start" });
      expect(one?.list?.label).toBe("1.");
      expect((one?.indent as { left: number }).left).toBeGreaterThan(40);
    });

    it("breaks a line where a `\\` did, though Typst would have broken there too", () => {
      const [card] = blocks("#block(width: 150pt)[#set text(14pt)\nWhat is the capital of \\ *France*?]\n");
      // Not joined as "ofFrance" (the `\\` took the space Typst keeps where it breaks).
      expect(card?.runs?.map(show)).toEqual(["What is the capital of", "\\", "France", "?"]);
    });

    it("starts a paragraph after an empty line between lines broken on purpose, the room above it its space", () => {
      const out = blocks(
        "If in some smothering dreams \\\nBehind the wagon \\\n\\\nMy friend, you would not tell \\\nTo children ardent\n",
      );
      expect(out.map((b) => b.runs?.filter((r) => r.text).length)).toEqual([2, 2]);
      expect(out[1]?.before).toBeGreaterThan(5);
    });

    it("shades a highlight and a filled box's words, a highlight starting a list item in its line", () => {
      const [item, line] = blocks(
        `- #highlight(fill: rgb("#bbf7d0"))[water] and light\n\nThe #box(fill: luma(225), inset: (x: 3pt))[key] term.\n`,
      );
      expect(item?.list).toBeDefined();
      expect(item?.runs?.map(show)).toEqual(["water", " and light"]);
      expect(item?.runs?.[0]?.fill).toBe("BBF7D0");
      expect(line?.runs?.map(show)).toEqual(["The ", "[3 E1E1E1]", "key", "[3 E1E1E1]", " term."]);
      expect(line?.runs?.[2]?.fill).toBe("E1E1E1");
    });

    it("draws a dashed rule as a picture, and a dotted frame's sides as Word's dotted borders", () => {
      const [rule, frame] = blocks(
        '#line(length: 100%, stroke: (dash: "dashed"))\n\n#rect(stroke: (dash: "dotted"))[Cut here]\n',
      );
      expect(rule).toMatchObject({ type: "drawing", picture: { index: 0 } });
      const borders = frame?.rows?.[0]?.cells[0]?.borders ?? {};
      expect(Object.values(borders).map((b) => b.style)).toEqual(["dotted", "dotted", "dotted", "dotted"]);
    });

    it("draws a gradient as a picture whose SVG gradient has its stops, which LibreOffice draws", () => {
      engine.set_source(
        "/main.typ",
        `#rect(width: 4cm, height: 1cm, fill: gradient.linear(red, blue))${Engine.docx_margin_probe()}`,
      );
      const result = engine.compile_docx_model();
      const [b] = JSON.parse(result.model as string).sections[0].blocks;
      expect(b).toMatchObject({ type: "drawing", picture: { index: 0 } });
      // typst-svg fills the shape with a gradient that takes its stops from another: copied in.
      expect(result.pictures?.[0]?.svg).toMatch(/<linearGradient gradientTransform="[^"]*" id="[^"]*"[^/>]*><stop /);
    });

    it("numbers a list that starts at v in Roman numerals, not from the letter v", () => {
      const out = model('#enum(numbering: "i.", start: 5)[Five][Six][Seven]\n');
      expect(out.lists[0]).toMatchObject({ format: "lowerRoman", start: 5 });
    });

    it("strikes words through, as Word's strike, without a rule for the stroke", () => {
      const [line] = blocks("Cross out the wrong word: the cat #strike[run] ran home.\n");
      expect(line?.runs?.map(show)).toEqual(["Cross out the wrong word: the cat ", "run", " ran home."]);
      expect(line?.runs?.[1]).toMatchObject({ strike: true });
    });

    it("gives a list's numbers its labels' face, not the bold run starting an item", () => {
      const out = model(`${PROFILE}+ *T.* The membrane controls what enters.\n+ *F.* Ribosomes make lipids.\n`);
      const bold = out.fonts.findIndex((f: { bold: boolean }) => f.bold);
      expect(out.lists[0]).toMatchObject({ labelSize: 11 });
      expect(out.lists[0].labelFont).not.toBe(bold);
    });

    it("starts a line after a `\\` with the room Typst left before it", () => {
      const [q] = blocks("*1.* What is the capital of France? \\\n#h(1.5em) A) Paris #h(1.2em) B) Lyon\n");
      const after = q?.runs?.findIndex((r) => r.break) ?? -1;
      expect(q?.runs?.[after + 1]?.gap).toBe(16.5);
    });

    it("centres a framed block's centred lines, its inset what the block leaves on the right", () => {
      const [card] = blocks(
        "#rect(width: 6cm, inset: 5pt)[#align(center)[What is the capital of \\ *France*?] #place(bottom + right)[q]]\n",
      );
      const cell = card?.rows?.[0]?.cells[0];
      // The 5 pt inset less half the 1 pt stroke, which Word adds: not the 30-odd points the first line is centred by.
      expect(cell?.margins.left).toBe(4.5);
      expect(cell?.blocks[0]).toMatchObject({ align: "center" });
    });

    it("gives the line of an empty box ruled underneath the box's room above it, to type on, and a rule none", () => {
      const out = blocks(
        "Explain.\n\n#block(width: 100%, height: 2em, stroke: (bottom: 0.4pt))\n\n#line(length: 100%)\n\n" +
          "#grid(columns: (auto, 3cm), align: bottom, [Name:], box(width: 100%, stroke: (bottom: 0.5pt), sym.wj))\n",
      );
      const rules = out.filter((b) => b.type === "rule");
      // 2em at 11 pt less the stroke; then `line`, a rule alone.
      expect(rules.map((r) => r.writable)).toEqual([21.6, undefined]);
      const grid = out.find((b) => b.type === "table");
      const line = grid?.rows?.[0]?.cells[1]?.blocks[0];
      // As tall as its label's line (the profile's 1.3em), less the stroke.
      expect(line).toMatchObject({ type: "rule", writable: 13.8 });
    });

    it("gives back the stroke under text that reaches a box's bottom edge from its last line, as engines add the border", () => {
      // A filled-in line: the value's line box is the box, the stroke half over it. Word's border goes below the line.
      const out = blocks(
        "#grid(columns: (auto, 3cm), align: bottom, [Name:], box(width: 100%, stroke: (bottom: 0.5pt))[Ikram])\n",
      );
      const framed = out[0]?.rows?.[0]?.cells[1]?.blocks[0];
      const line = framed?.rows?.[0]?.cells[0]?.blocks[0] as (Block & { pitch?: number }) | undefined;
      expect(line?.runs?.map(show)).toEqual(["Ikram"]);
      // The profile's 1.3em at 11 pt, less the 0.5 pt stroke.
      expect(line?.pitch).toBe(13.8);
    });

    it("doesn't underline the space Typst keeps after a blank that ends a line", () => {
      // A blank with its answer shown ends the first line: Typst keeps the space after it there, of no width, where
      // its stroke ends. Underlined, LibreOffice carried it to the next line's start.
      const [para] = blocks(
        "#set page(width: 8cm, margin: 0pt)\nWords #box(width: 6.8cm, stroke: (bottom: 0.5pt), inset: (x: 0.3em))[#align(center)[merit]] after it.\n",
      );
      expect(para?.runs?.map((r) => (r.underline ? `${show(r)}_` : show(r)))).toEqual([
        "Words ",
        "[84.3 u]_",
        "merit_",
        "[84.3 u]_",
        " ",
        "after it.",
      ]);
    });

    it("anchors a picture a heading's show rule places, out of the heading's lines, as Typst leaves it", () => {
      // A logo beside a title: `place` in a heading's show rule takes no room in Typst. As a picture in the heading's
      // first line, the line grew to the logo's height and pushed the page down.
      const logo = `<svg xmlns="http://www.w3.org/2000/svg" width="60" height="60"><rect width="60" height="60" fill="#29408f"/></svg>`;
      const out = blocks(
        `#show heading.where(level: 1): it => {\n  place(top + right, image(bytes("${logo.replaceAll('"', '\\"')}"), width: 22mm))\n  block(inset: (right: 30mm), text(size: 8pt)[KICKER] + linebreak() + it.body)\n}\n= A title\n\nThe text.\n`,
      );
      const placed = out.filter((b) => b.placed);
      expect(placed).toHaveLength(1);
      expect(placed[0]).toMatchObject({ type: "drawing" });
      // 22 mm wide, as Typst drew it.
      expect(placed[0]?.width).toBeCloseTo(62.36, 1);
      for (const b of out) expect(b.runs?.some((r) => r.picture) ?? false).toBe(false);
      expect(out.filter((b) => b.type === "p").map((b) => b.runs?.map(show).join(""))).toEqual([
        "KICKER",
        "A title",
        "The text.",
      ]);
    });

    it("lays out a grid a heading's show rule makes as a table, the logo in its column, not in the heading's lines", () => {
      const logo = `<svg xmlns="http://www.w3.org/2000/svg" width="60" height="60"><rect width="60" height="60" fill="#29408f"/></svg>`;
      const out = blocks(
        `#show heading.where(level: 1): it => grid(columns: (1fr, 24mm), text(size: 8pt)[KICKER] + linebreak() + it.body, image(bytes("${logo.replaceAll('"', '\\"')}"), width: 22mm))\n= A title\n\nThe text.\n`,
      );
      expect(out.map((b) => b.type)).toEqual(["table", "p"]);
      const [title, picture] = out[0]?.rows?.[0]?.cells ?? [];
      expect(title?.blocks.map((b) => b.runs?.map(show).join(""))).toEqual(["KICKER", "A title"]);
      // Still the heading's lines: its style, outline level and keep-with-next.
      expect(title?.blocks.map((b) => b.heading)).toEqual([1, 1]);
      expect(title?.blocks.some((b) => b.runs?.some((r) => r.picture))).toBe(false);
      expect(picture?.blocks.map((b) => b.type)).toEqual(["drawing"]);
    });

    it("keeps a heading's grid of text only (a hanging number) the heading's line, a box's fill around it", () => {
      const hanging = blocks(
        '#set heading(numbering: "1.")\n#show heading: it => grid(columns: (2em, 1fr), counter(heading).display(), it.body)\n= First title\n\nThe text.\n',
      );
      expect(hanging.map((b) => [b.type, b.heading])).toEqual([
        ["p", 1],
        ["p", undefined],
      ]);
      // A box around the grid: its fill on the title's words, as at the flow's top level. (Under the layout profile
      // the words lose it, here and on main alike: the source's own, without the profile, has it.)
      const source =
        '#show heading.where(level: 1): it => block(fill: rgb("#1f3a7a"), inset: 10pt, width: 100%, grid(columns: (1fr, auto), text(fill: white, it.body), text(fill: white, size: 9pt)[Spring term]))\n= A title\n\nThe text.\n';
      expect(blocks(source).map((b) => [b.type, b.heading])).toEqual([
        ["p", 1],
        ["p", 1],
        ["p", undefined],
      ]);
      const banner: Block[] = model(source).sections[0].blocks;
      const words = banner.filter((b) => b.heading === 1).flatMap((b) => b.runs ?? []);
      expect(words.filter((r) => r.text?.trim()).map((r) => [r.text, r.fill])).toEqual([
        ["Spring term", "1F3A7A"],
        ["A title", "1F3A7A"],
      ]);
    });

    it("leaves no empty heading after a heading's grid with a picture, a rule under it", () => {
      const logo = `<svg xmlns="http://www.w3.org/2000/svg" width="60" height="60"><rect width="60" height="60" fill="#29408f"/></svg>`;
      const out = blocks(
        `#show heading.where(level: 1): it => { grid(columns: (1fr, 24mm), it.body, image(bytes("${logo.replaceAll('"', '\\"')}"), width: 22mm)); line(length: 100%) }\n= A title\n\nThe text.\n`,
      );
      for (const b of out.filter((b) => b.heading !== undefined))
        expect(
          b.runs?.some((r) => r.text?.trim()),
          JSON.stringify(b),
        ).toBe(true);
      // A heading drawn whole as a picture (Word has no rounded box) is still a heading.
      const rounded = blocks(
        '#show heading: it => block(radius: 4pt, fill: rgb("#1f3a7a"), inset: 8pt, width: 100%, text(fill: white, it.body))\n= A title\n\nThe text.\n',
      );
      expect(rounded[0]?.heading).toBe(1);
    });
  });

  it("makes a picture of a drawing, SVG and PNG, with a stroke outside its view box for LibreOffice", () => {
    engine.set_source(
      "/main.typ",
      `#box(width: 2cm, height: 1cm, place(circle(radius: 0.4cm, stroke: 1pt)))${Engine.docx_margin_probe()}`,
    );
    const result = engine.compile_docx_model();
    const pictures = result.pictures ?? [];
    expect(pictures).toHaveLength(1);
    expect(pictures[0]?.svg).toMatch(
      /^<svg [^>]*><path fill="none" stroke="#000000" stroke-width="0.01" d="M -1 -1 h 0.01"\/>/,
    );
    expect([...(pictures[0]?.png ?? []).slice(1, 4)]).toEqual([0x50, 0x4e, 0x47]);
    // As big as the box (2 by 1 cm), and half the 1 pt stroke more at the top and left, where the circle touches it.
    const [p] = JSON.parse(result.model as string).pictures;
    expect(p.width).toBeCloseTo(56.69 + 0.5, 1);
    expect(p.height).toBeCloseTo(28.35 + 0.5, 1);
  });

  it("records the text a picture draws, in reading order, for static HTML's alternative text", () => {
    const pictures = (source: string) => {
      engine.set_source("/main.typ", source + Engine.docx_margin_probe());
      const result = engine.compile_docx_model();
      return (JSON.parse(result.model as string).pictures ?? []) as { alt?: string; text?: string }[];
    };
    // A group drawn whole (a rotated box): its lines top to bottom, each left to right.
    expect(pictures("#rotate(10deg)[#box[Top line \\ second #h(1em) line]]")[0]?.text).toBe("Top line second line");
    // Text taken apart in a box Typst drew with rounded corners.
    expect(pictures("#rect(radius: 6pt)[Rounded *words*]")[0]?.text).toBe("Rounded words");
    // Nothing to read: no `text`.
    expect(pictures("#box(width: 2cm, height: 1cm, place(circle(radius: 0.4cm)))")[0]).not.toHaveProperty("text");
    // A description and the text drawn are separate.
    const [image] = pictures(
      '#image(bytes("<svg xmlns=\\"http://www.w3.org/2000/svg\\" width=\\"10\\" height=\\"10\\"/>"), alt: "A square")',
    );
    expect(image).toMatchObject({ alt: "A square" });
    expect(image).not.toHaveProperty("text");
  });

  describe("a table going on to the next page", () => {
    type Row = {
      header?: boolean;
      pageBreak?: boolean;
      height?: number;
      cells: { margins: Record<string, number>; blocks: { type: string; runs?: { text?: string }[] }[] }[];
    };
    type Block = { type: string; rows?: Row[]; runs?: { text?: string }[] };
    // A page with a header or footer lays its body out in a frame of its own, which the table's rows there are
    // inlined into; a repeated header's cells come first there. Either was taken for the grid's frame, so the last
    // row came out a page tall (Word moves such a row to a page of its own) or none.
    const doc = (o: { room: number; header: boolean; marginals: boolean; stroke: boolean; more?: number }) =>
      // The layout profile's line boxes (packages/engine's LAYOUT_PROFILE), which the model measures from.
      "#show text: set text(top-edge: 1.054em, bottom-edge: -0.246em)\n" +
      `#set page(height: 220pt${o.marginals ? ", header: [Head], footer: [Foot]" : ""})\n` +
      `#show table: set table.cell(breakable: false)\n#v(${o.room}pt)\n` +
      `#table(columns: 2, inset: 6pt${o.stroke ? "" : ", stroke: none"}, ` +
      `${o.header ? "table.header([Ward], [Exposed])" : "[Ward], [Exposed]"}, ` +
      "[Auki], [4,120], [Langa Langa], [3,380], [Lau], [2,950]" +
      `${o.more ? `, ..range(5, ${5 + o.more}).map(i => ([R#i], [#i])).flatten()` : ""})\nAfter the table.\n`;
    const more = (n: number) => Array.from({ length: n }, (_, i) => `R${i + 5}`);
    const text = (r: Row) => r.cells[0]?.blocks[0]?.runs?.[0]?.text;
    const rowsOf = (source: string, extra = 0) => {
      const out: Block[] = model(source).sections[0].blocks;
      expect(out.at(-1)?.runs?.[0]?.text).toBe("After the table.");
      const rows = out.find((b) => b.type === "table")?.rows ?? [];
      expect(rows.map(text)).toEqual(["Ward", "Auki", "Langa Langa", "Lau", ...more(extra)]);
      // One line and its insets each: no row reaching a frame's bottom, or ending at its top.
      for (const row of rows) {
        expect(row.height, text(row)).toBeCloseTo(rows[0]?.height ?? 0, 1);
        for (const cell of row.cells) expect(cell.margins.bottom, text(row)).toBeLessThanOrEqual(6);
      }
      return rows;
    };

    for (const header of [false, true])
      for (const marginals of [false, true])
        for (const stroke of [true, false])
          it(`keeps its rows as tall as Typst made them (${[header ? "a repeated header" : "no header", marginals ? "a page header and footer" : "no page header", stroke ? "strokes" : "no strokes"].join(", ")})`, () => {
            const rows = rowsOf(doc({ room: 100, header, marginals, stroke }));
            // Langa Langa starts page 2, the page before having room left; the header once (Word repeats it).
            expect(rows.filter((r) => r.pageBreak).map(text)).toEqual(["Langa Langa"]);
            expect(rows.map((r) => r.header ?? false)).toEqual([header, false, false, false]);
          });

    for (const header of [false, true])
      for (const marginals of [false, true])
        for (const stroke of [true, false])
          it(`keeps its rows as tall as Typst made them over three pages (${[header ? "a repeated header" : "no header", marginals ? "a page header and footer" : "no page header", stroke ? "strokes" : "no strokes"].join(", ")})`, () => {
            // The page in the middle is the table's only: with a page header or footer, its body is a group that opens
            // and closes among the table's items, and it isn't the grid's frame either.
            // Each page's first row, as in Typst's PDF: a repeated header leaves a row less room on page 2. Without
            // it, R9 is alone on page 3: a row of no group, and without strokes nothing drawn at its bottom.
            const rows = rowsOf(doc({ room: 100, header, marginals, stroke, more: 5 }), 5);
            expect(rows.filter((r) => r.pageBreak).map(text)).toEqual(["Langa Langa", header ? "R8" : "R9"]);
          });

    it("keeps its last row as tall as Typst made it where the table ends a page with a footer", () => {
      // The table's end tag goes on to the next page, inside that page's body: its frame isn't the table's.
      const rows = rowsOf(doc({ room: 60, header: false, marginals: true, stroke: true }));
      expect(rows.some((r) => r.pageBreak)).toBe(false);
    });

    it("ends the row before the break on its page where the repeated header's cells are frames (edu's rubric)", () => {
      // A repeated header's cells are left out, their frames (`layout`'s) not: they went to the row above them.
      const source = doc({ room: 100, header: true, marginals: true, stroke: true }).replace(
        "table.header([Ward], [Exposed])",
        "table.header(..([Ward], [Exposed]).map(c => layout(_ => c)))",
      );
      expect(
        rowsOf(source)
          .filter((r) => r.pageBreak)
          .map(text),
      ).toEqual(["Langa Langa"]);
    });

    it("keeps a grid's row breakable where its cell goes on to a page with a header (edu's question)", () => {
      const out: Block[] = model(
        "#set page(height: 220pt, header: [Head], footer: [Foot])\n#v(100pt)\n" +
          "#block(width: 100%, grid(columns: (2em, 1fr), column-gutter: 0.4em, [*5.*], [Read the passage.\n\n" +
          "Then write two sentences about it.\n\nSay what you liked.\n\nSay what you would change.\n\nGive one reason.]))\n" +
          "After the question.\n",
      ).sections[0].blocks;
      const [row] = out.find((b) => b.type === "table")?.rows ?? [];
      // Engines break the row where Typst did: no height to hold it together, no margin under each part.
      expect(row?.height).toBeUndefined();
      expect(row?.cells.map((c) => c.margins.bottom)).toEqual([0, 0]);
      expect(row?.cells[1]?.blocks.map((b) => b.type)).toEqual(["p", "p", "p", "drawing", "p", "p"]);
      expect(out.at(-1)?.runs?.[0]?.text).toBe("After the question.");
    });

    it("keeps the room of an empty answer space Typst moved to a page with a footer (edu's question)", () => {
      // On the next page, the grid's frame holds the space and the grid's end tag: it closes after the grid's items.
      const out: Block[] = model(
        "#set page(height: 220pt, footer: [Foot])\n#v(130pt)\n" +
          "#block(width: 100%, grid(columns: (2em, 1fr), column-gutter: 0.4em, [*8.*], [Solve $2x = 4$.\n" +
          "  #block(height: 60pt, breakable: false)[]]))\nAfter the question.\n",
      ).sections[0].blocks;
      const [row] = out.find((b) => b.type === "table")?.rows ?? [];
      expect(row?.height).toBeUndefined();
      expect(row?.cells.map((c) => c.margins.bottom)).toEqual([0, 0]);
      // The room left on the first page, then the space, which engines break between.
      const room = row?.cells[1]?.blocks as { type: string; height?: number }[];
      expect(room.map((b) => b.type)).toEqual(["p", "drawing", "drawing"]);
      expect(room[2]?.height).toBe(60);
    });
  });

  describe("a page's background in a margin (a letterhead's band)", () => {
    // Every run in blocks, tables' cells included, in order.
    type Json = { [key: string]: unknown };
    const runs = (blocks: Json[]): Json[] =>
      blocks.flatMap((b) => [
        ...((b.runs as Json[] | undefined) ?? []),
        ...((b.rows as { cells: { blocks: Json[] }[] }[] | undefined) ?? []).flatMap((r) =>
          r.cells.flatMap((c) => runs(c.blocks)),
        ),
      ]);
    const numbers =
      "grid(columns: (1fr, auto, 1fr), [Fund], [Page #here().page() of #counter(page).final().first()], [fund.org])";
    const body = "Body one.\n#pagebreak()\nBody two.\n#pagebreak()\nBody three.\n";

    it("numbers its pages with fields where the band's grid has them", () => {
      // The band's grid is a table in the footer: its numbers were page 1's text on every page.
      const section = model(
        `#set page(height: 200pt, margin: (bottom: 50pt), background: context place(bottom, block(width: 100%, height: 30pt, fill: navy, inset: (x: 20pt), {
  set text(8pt, fill: white)
  set align(horizon)
  ${numbers}
})))\n${body}`,
      ).sections[0];
      const footer = runs(section.footer);
      expect(footer.filter((r) => r.field).map((r) => r.field)).toEqual(["PAGE", "NUMPAGES"]);
      expect(footer.map((r) => r.text).join("")).toBe("FundPage 0 of 0fund.org");
      expect(section.footerFirst).toBeUndefined();
      expect(runs(section.blocks).map((r) => r.text)).toEqual(["Body one.", "Body two.", "Body three."]);
    });

    const band = (pages: number, logo = "") =>
      model(
        `#set page(height: 200pt, margin: (bottom: 50pt), numbering: "i", footer: none, background: context place(bottom, block(width: 100%, height: 30pt, fill: navy, inset: (x: 20pt), {
  set text(8pt, fill: white)
  set align(left + horizon)
  grid(columns: (1fr, auto, 1fr), [${logo}Fund], [Page #counter(page).display() of #counter(page).final().first()], align(right)[fund.org])
})))\n${Array.from({ length: pages }, (_, i) => `Body ${i}.`).join("\n#pagebreak()\n")}\n`,
      ).sections[0];
    const columns = (section: { footer: Json[] }) =>
      ((section.footer[0]?.rows as { cells: { blocks: Json[] }[] }[])[0]?.cells[0]?.blocks[0]?.columns as number[]) ??
      [];

    it("sizes the numbers' column for the widest page's, and a little more", () => {
      // An `auto` column is as wide as each page's number: footers compared by their widths differed by page, and
      // every page got page 1's, where "iii" wrapped. Engines rounding glyphs' advances need a hair more.
      const one = columns(band(1));
      const three = band(3);
      expect(three.footerFirst).toBeUndefined();
      // "Page iii of 3" against "Page i of 1", and 2 pt from the column after.
      expect(columns(three)[1]).toBeGreaterThan((one[1] as number) + 4);
      expect(columns(three).reduce((a, b) => a + b)).toBeCloseTo(
        one.reduce((a, b) => a + b),
        1,
      );
    });

    it("sizes the numbers' column for the widest page's with a picture in the band's grid", () => {
      // Each page's copy of the logo is a picture of its own: the footers differed by it, and got page 1's column.
      const logo = "#box(circle(radius: 3pt, fill: white)) ";
      const one = columns(band(1, logo));
      const three = band(3, logo);
      expect(three.footerFirst).toBeUndefined();
      expect(columns(three)[1]).toBeGreaterThan((one[1] as number) + 4);
    });

    it("draws a footer's own placed shape behind the footer's text", () => {
      // Typst draws the footer's text over the band it places first: in front, the band covered it.
      const section = model(
        `#set page(height: 200pt, margin: (bottom: 50pt), footer-descent: 0pt, footer: context {
  place(top + left, dx: -23.81pt, rect(width: 595.28pt, height: 30pt, fill: navy))
  set text(8pt, fill: white)
  ${numbers}
})\n${body}`,
      ).sections[0];
      const band = section.footer.filter((b: Json) => b.placed);
      expect(band).toHaveLength(1);
      expect(band[0]).toMatchObject({ behind: true });
    });

    it("makes a band every page but a cover page draws the footer, the cover's empty", () => {
      const section = model(
        `#set page(width: 300pt, height: 200pt, margin: (bottom: 50pt, rest: 30pt), footer: none, background: context if here().page() > 1 { place(bottom, block(width: 100%, height: 30pt, fill: navy, inset: (x: 20pt), {
  set text(8pt, fill: white)
  set align(left + horizon)
  ${numbers}
})) })\nCover.\n#pagebreak()\n= Summary\n#lorem(200)\n\nAfter.\n`,
      ).sections[0];
      expect(
        runs(section.footer)
          .filter((r) => r.field)
          .map((r) => r.field),
      ).toEqual(["PAGE", "NUMPAGES"]);
      expect(section.footerFirst).toEqual([]);
      expect(section.blocks.filter((b: Json) => b.placed)).toHaveLength(0);
      // On the page's edge, as a band every page draws: the cover's empty background had left no distance.
      expect(section.footerDistance).toBe(0);
    });

    it("draws a background every page draws alike from the header, on pages text runs onto", () => {
      // In the text, each page's strip went in the paragraph or list it interrupted: all on the page that starts it.
      for (const text of ["#lorem(260)\n\nAfter.", "#for i in range(30) [- Item #i\n]"]) {
        const section = model(
          `#set page(width: 300pt, height: 200pt, margin: (left: 50pt, rest: 30pt), background: place(left, rect(width: 30pt, height: 100%, fill: navy)))\n${text}\n`,
        ).sections[0];
        expect(
          section.blocks.filter((b: Json) => b.placed),
          text,
        ).toHaveLength(0);
        const strip = section.header.filter((b: Json) => b.placed);
        expect(strip, text).toHaveLength(1);
        expect(strip[0]).toMatchObject({ behind: true, width: 30, height: 200 });
        expect(section.headerFirst).toBeUndefined();
      }
    });

    it("draws any background every page draws alike as one picture behind the text, placed or not", () => {
      // Not in a `place`, it flowed in the header as blocks as tall as the page; in bold, its tags' locations made
      // the pages differ, and it stayed in the text.
      for (const background of [
        `rect(width: 100%, height: 100%, fill: rgb("#fff8e7"))`,
        `text(40pt, fill: luma(220))[DRAFT]`,
        `rotate(24deg, text(18pt, fill: rgb("FFCBC4"))[*CONFIDENTIAL*])`,
        `place(center + horizon, rotate(-30deg, text(40pt, fill: luma(220))[*DRAFT* _copy_]))`,
      ]) {
        const section = model(
          `#set page(width: 300pt, height: 200pt, margin: 30pt, background: ${background})\n#lorem(260)\n\nAfter.\n`,
        ).sections[0];
        expect(
          section.blocks.filter((b: Json) => b.placed),
          background,
        ).toHaveLength(0);
        expect(section.header, background).toHaveLength(1);
        expect(section.header[0], background).toMatchObject({ type: "drawing", placed: true, behind: true });
        expect(section.headerFirst, background).toBeUndefined();
      }
    });

    it("numbers the pages after a cover page whose footer says something else", () => {
      // Page 1's words, lined up with the others' by index, hid the numbers: every page got page 1's footer.
      const draft = model(
        `#set page(height: 200pt, footer: context if here().page() == 1 [Confidential draft] else [Page #here().page() of #counter(page).final().first()])\n${body}`,
      ).sections[0];
      expect(
        runs(draft.footer)
          .filter((r) => r.field)
          .map((r) => r.field),
      ).toEqual(["PAGE", "NUMPAGES"]);
      expect(runs(draft.footerFirst).map((r) => r.text)).toEqual(["Confidential draft"]);
      // And a band the background draws after it.
      const band = model(
        `#set page(height: 200pt, margin: (bottom: 50pt), footer: [Confidential draft], background: context if here().page() > 1 { place(bottom, block(width: 100%, height: 30pt, fill: navy, inset: (x: 20pt), {
  set text(8pt, fill: white)
  set align(left + horizon)
  ${numbers}
})) })\n${body}`,
      ).sections[0];
      expect(
        runs(band.footer)
          .filter((r) => r.field)
          .map((r) => r.field),
      ).toEqual(["PAGE", "NUMPAGES"]);
      expect(runs(band.footerFirst).map((r) => r.text)).toEqual(["Confidential draft"]);
    });

    it("numbers both pages of a two-page document with fields, and leaves a cover's other words as they are", () => {
      // Page 2 read alone is "2 of 2": the page or the count. Read with page 1's, it is the page.
      for (const footer of [
        `numbering: "1"`,
        `numbering: "1 / 1"`,
        `footer: context [Page #here().page() of #counter(page).final().first()]`,
      ]) {
        const section = model(`#set page(height: 200pt, ${footer})\nBody one.\n#pagebreak()\nBody two.\n`).sections[0];
        expect(runs(section.footer).filter((r) => r.field).length, footer).toBeGreaterThan(0);
        expect(section.footerFirst, footer).toBeUndefined();
      }
      // "Paper 1" on every page, "Grade 3" on a three-page document's cover: words, not numbers.
      const paper = model(`#set page(height: 200pt, header: [Paper 1])\n${body}`).sections[0];
      expect(runs(paper.header).filter((r) => r.field)).toEqual([]);
      expect(paper.headerFirst).toBeUndefined();
      const grade = model(
        `#set page(height: 200pt, footer: context if here().page() == 1 [Grade 3 Mathematics] else [Page #here().page()])\n${body}`,
      ).sections[0];
      expect(runs(grade.footerFirst).filter((r) => r.field)).toEqual([]);
      expect(
        runs(grade.footer)
          .filter((r) => r.field)
          .map((r) => r.field),
      ).toEqual(["PAGE"]);
    });

    it("keeps a band only some pages draw in their text, where it isn't lost", () => {
      // Page 2's footer alone would have the band, and the footer all pages get is page 1's.
      const section = model(
        `#set page(height: 200pt, margin: (bottom: 50pt))\nBody one.\n#page(background: place(bottom, rect(width: 100%, height: 30pt, fill: navy)))[Body two.]\nBody three.\n`,
      ).sections[0];
      expect(JSON.stringify(section.footer)).not.toContain('"placed"');
      expect(section.blocks.filter((b: Json) => b.placed)).toHaveLength(1);
    });

    it("draws a background shape in the bottom margin behind the footer, not in the text", () => {
      // A footer lowered into a band the background draws: the band was a table in the body, first on every page.
      const section = model(
        `#set page(height: 200pt, margin: (bottom: 50pt), footer-descent: 35pt, footer: context {
  set text(8pt, fill: white)
  set align(horizon)
  ${numbers}
}, background: place(bottom, rect(width: 100%, height: 30pt, fill: navy)))\n${body}`,
      ).sections[0];
      expect(section.blocks.map((b: Json) => b.type)).toEqual(["p", "p", "p"]);
      const band = section.footer.filter((b: Json) => b.placed);
      expect(band).toHaveLength(1);
      expect(band[0]).toMatchObject({ type: "drawing", behind: true, width: 595.28, height: 30 });
      expect(
        runs(section.footer)
          .filter((r) => r.field)
          .map((r) => r.field),
      ).toEqual(["PAGE", "NUMPAGES"]);
      expect(section.footerFirst).toBeUndefined();
    });
  });

  it("subsets fonts with the glyphs the pages draw, not only the characters the runs hold", () => {
    // The pages draw `$x$` as the math italic 𝑥 (U+1D465); the model's math run says `x`.
    engine.set_source("/main.typ", `An equation: $x + y$.${Engine.docx_margin_probe()}`);
    const subset = engine.compile_docx_model(true);
    const whole = engine.compile_docx_model();
    const model = JSON.parse(subset.model as string);
    const math = model.fonts.findIndex((f: { name: string }) => /Math/.test(f.name));
    expect(math).toBeGreaterThanOrEqual(0);
    expect(model.fonts[math].subset).toBe(true);
    const font = (subset.fonts as Uint8Array[])[math] as Uint8Array;
    expect(maps(font, "\u{1d465}")).toBe(true);
    expect(maps(font, "\u{1d466}")).toBe(true);
    // Not a character the document uses.
    expect(maps(font, "\u{1d467}")).toBe(false);
    expect(font.length * 4).toBeLessThan(((whole.fonts as Uint8Array[])[math] as Uint8Array).length);
  });

  it("pictures equations for clipboard HTML with equation_pictures, a display equation's number left out", () => {
    type Run = { math?: unknown; display?: boolean; picture?: { index: number; y: number } };
    const equations = (source: string, pictures?: boolean) => {
      engine.set_source("/main.typ", source + Engine.docx_margin_probe());
      const result = engine.compile_docx_model(false, pictures);
      const model = JSON.parse(result.model as string);
      const runs: Run[] = [];
      const walk = (blocks: { runs?: Run[]; rows?: { cells: { blocks: unknown[] }[] }[] }[]) => {
        for (const b of blocks) {
          runs.push(...(b.runs ?? []).filter((r) => r.math));
          for (const row of b.rows ?? []) for (const cell of row.cells) walk(cell.blocks as typeof blocks);
        }
      };
      walk(model.sections[0].blocks);
      return { runs, pictures: model.pictures as { width: number; height: number }[], data: result.pictures };
    };
    const source = "Inline $a/b$ here.\n\n$ x + y = z $";
    expect(equations(source).runs.every((r) => r.picture === undefined)).toBe(true);
    const plain = equations(source, true);
    expect(plain.runs).toHaveLength(2);
    for (const r of plain.runs) expect(plain.data?.[r.picture?.index as number]?.png.length).toBeGreaterThan(100);
    // The inline fraction's picture reaches below the baseline (its top is above it).
    expect((plain.runs[0] as Run).picture?.y).toBeLessThan(0);
    const numbered = equations(`#set math.equation(numbering: "(1)")\n${source}`, true);
    const width = (e: typeof plain) => e.pictures[(e.runs[1] as Run).picture?.index as number]?.width as number;
    expect(Math.abs(width(numbered) - width(plain))).toBeLessThan(1);
    // An inline equation Typst breaks over lines has none: a picture of its first line would show only part of it.
    const terms = Array.from({ length: 30 }, (_, i) => `${i + 1}/${i + 2}`).join(" + ");
    const broken = equations(`Sum: $${terms}$.`, true);
    expect(broken.runs).toHaveLength(1);
    expect((broken.runs[0] as Run).picture).toBeUndefined();
  });

  it("subsets a list label Word has no numbering for with the face its paragraph starts in", () => {
    // Bengali digits are text labels, set in the first run's face: here the bold one.
    engine.set_source(
      "/main.typ",
      `#set text(lang: "bn")\n#set enum(numbering: "১.")\n+ *গাছ* পাতা\n+ *ফুল* ফল\n${Engine.docx_margin_probe()}`,
    );
    const result = engine.compile_docx_model(true);
    const model = JSON.parse(result.model as string);
    const bold = model.fonts.findIndex((f: { name: string; bold: boolean }) => /Bengali/.test(f.name) && f.bold);
    expect(bold).toBeGreaterThanOrEqual(0);
    expect(maps((result.fonts as Uint8Array[])[bold] as Uint8Array, "১")).toBe(true);
    expect(maps((result.fonts as Uint8Array[])[bold] as Uint8Array, "২")).toBe(true);
  });

  describe("superscripts and subscripts", () => {
    type Run = { text?: string; size?: number; script?: string };
    const runs = (source: string): Run[] => {
      const out: Run[] = [];
      const walk = (blocks: { runs?: Run[]; rows?: { cells: { blocks: unknown[] }[] }[] }[]) => {
        for (const b of blocks) {
          out.push(...(b.runs ?? []));
          for (const row of b.rows ?? []) for (const cell of row.cells) walk(cell.blocks as typeof blocks);
        }
      };
      walk(model(source).sections[0].blocks);
      return out;
    };
    const run = (source: string, text: string) => runs(source).find((r) => r.text === text);

    it("raises a script set with the font's own glyphs after smaller text (a source marker in a key-number tile)", () => {
      // Typst sets `super[1]` at the size around it (11 pt), with the font's superscript glyphs, after the label's
      // 8.5 pt words: the marker was taken for a script Typst synthesized, so Word drew a full-size 1 on the baseline.
      const tile = (marker: string) =>
        `#grid(columns: 2, block(fill: luma(230), inset: 10pt)[#text(20pt)[16,050] #text(8.5pt)[people in the zone]#h(0.2em)${marker}], [x])\n`;
      expect(run(tile("#super[1]"), "1")).toMatchObject({ size: 11, script: "superscript" });
      expect(run(tile("#sub[2]"), "2")).toMatchObject({ size: 11, script: "subscript" });
      // After bigger text too.
      expect(run("#text(14pt)[Big]#super[3]\n", "3")).toMatchObject({ size: 11, script: "superscript" });
      // A footnote's marker is a `super` too (a stat card's note).
      const card = runs(
        `#block(fill: luma(230), inset: 10pt)[#text(20pt)[42] #text(8pt)[schools]#footnote[2023 count.]]\n`,
      );
      expect(card.filter((r) => r.text === "1")).toEqual([
        expect.objectContaining({ size: 11, script: "superscript" }),
        expect.objectContaining({ script: "superscript" }),
      ]);
    });

    it("keeps a script in a paragraph a script, and leaves one Typst synthesized as Typst drew it", () => {
      expect(run("Flooded#super[1] and H#sub[2]O.\n", "1")).toMatchObject({ script: "superscript" });
      expect(run("Flooded#super[1] and H#sub[2]O.\n", "2")).toMatchObject({ script: "subscript" });
      // Not the font's glyphs: smaller and raised already, so not a script again in Word.
      const synthesized = run(
        "Flooded#super(typographic: false)[4] and #text(8pt)[small]#super(typographic: false)[5]\n",
        "4",
      );
      expect(synthesized).not.toHaveProperty("script");
      expect(synthesized?.size).toBeLessThan(11);
      expect(run("#text(8pt)[small]#super(typographic: false)[5]\n", "5")).not.toHaveProperty("script");
    });
  });
});
