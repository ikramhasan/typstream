/// <reference lib="dom" />
// A typed space moves the caret, wherever it's typed: Typst drops a space ending a paragraph, a
// heading, a list's item or a term, so the view compiles a placeholder after it (`caretAnchor`),
// and a centred or right-aligned line isn't made wider by it. On the real engine worker's pages,
// with edu's components, in Chromium, Firefox and WebKit.

import { edu } from "@typstream/edu";
import { createEngine, type DocumentState, type Engine, type EngineDocument, fromWorker } from "@typstream/engine";
import { htmlCompat } from "@typstream/html-compat";
import { loadSyntax } from "@typstream/syntax";
import { afterAll, beforeAll, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { basicPlugins, createEditor, type EditorView, fromTypstreamPlugin } from "../../src/index";

let engine: Engine;
beforeAll(async () => {
  await loadSyntax();
  engine = createEngine({
    spawn: fromWorker(() => new Worker(new URL("../../../engine/src/worker.ts", import.meta.url), { type: "module" })),
  });
});
afterAll(() => engine.dispose());

const until = (doc: EngineDocument, done: (s: DocumentState) => boolean, ms = 60_000): Promise<DocumentState> =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timed out: ${JSON.stringify(doc.getState().failure)}`)), ms);
    const check = (s: DocumentState) => {
      if (!done(s)) return;
      clearTimeout(timer);
      stop();
      resolve(s);
    };
    const stop = doc.subscribe(check);
    check(doc.getState());
  });

const settled = async (view: EditorView, doc: EngineDocument) => {
  await until(doc, (s) => s.status === "done" && view.laidOut);
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
};

/** Documents with the caret (`‸`) where a space is typed. */
const CASES = [
  // Headings: before a blank line, at the end, or with a line of text right under them.
  "= Part A: Practice‸\n\nSome text.",
  "= Part A: Practice‸\nSome text.",
  "= Part A: Practice‸",
  "== Part A‸\n\nSome text.",
  "#student-info()\n\n= Section A‸\n\n#question(points: 1)[Q]",
  "#question(points: 2)[\n  = Head‸\n  Text\n]",
  "#title[The quiz‸]\n\nText.",
  // The AI SDK example's replay: headings with a line under them.
  "= The Pythagorean theorem‸\n_Grade 8 · Worksheet 4 · 30 minutes_\n\n== Warm-up\nIn a right triangle the side.",
  "= The Pythagorean theorem\n_Grade 8 · Worksheet 4 · 30 minutes‸_\n\n== Warm-up\nIn a right triangle the side.",
  "= The Pythagorean theorem\n_Grade 8 · Worksheet 4 · 30 minutes_\n\n== Warm-up‸\nIn a right triangle the side.",
  "== Warm-up\nIn a right triangle the‸\nsquare on the hypotenuse.",
  // Paragraphs: at their end, before a block, or on a line that goes on with them.
  "Some text‸\n\nMore.",
  "Some text‸\nmore lines.",
  "Some text‸",
  "Text‸\n#question(points: 1)[Q]",
  "Text‸\n#table(columns: 2, [a], [b])",
  "Text‸\n$ x + 1 $",
  "Text‸\n#strong[more]",
  "Hello‸\\\nNext",
  "Line \\\nSecond‸\n\nNext.",
  // Lists and terms.
  "- one‸\n- two",
  "+ one‸\n+ two",
  "- one‸\nnext paragraph",
  "- one‸\n  continued",
  "  - nested‸\n- outer",
  "/ Term‸: def",
  // Marks, equations, cells, components.
  "A *bold‸* word",
  "A *bold*‸ word",
  "A *bold*‸",
  "A _it‸_",
  "Text with $x$‸ math",
  "Text with $x$‸",
  "#table(columns: 2, [a‸], [b])",
  "#question(points: 2)[What is 2 + 2?‸]",
  "#question(points: 2)[\n  What is‸\n]",
  "#callout[Note‸]",
  "#callout[\n  A note‸\n]",
  "#mcq([Water‸], [Salt], answer: 0)",
  // Aligned lines: centred, the line centred again about the space; right-aligned, the text moves left by it.
  "#align(center)[Centered‸]",
  "#align(center)[= Centred head‸]",
  "#align(right)[Right‸]",
];

it("moves the caret as far as a space when a space is typed, everywhere", async () => {
  const failures: string[] = [];
  for (const marked of CASES) {
    const at = marked.indexOf("‸");
    const text = marked.replace("‸", "");
    const doc = engine.open({
      target: "paged",
      plugins: [htmlCompat, edu],
      text,
      positions: true,
      pageFormat: "drawing",
    });
    const el = document.createElement("div");
    el.style.width = "820px";
    document.body.append(el);
    const view = createEditor(el, {
      doc,
      text,
      layout: "fixed",
      plugins: [...basicPlugins, fromTypstreamPlugin(edu) as NonNullable<ReturnType<typeof fromTypstreamPlugin>>],
    });
    try {
      await settled(view, doc);
      view.select({ anchor: at, head: at });
      view.focus();
      await settled(view, doc);
      // On the page: the window is narrower than the pages, and WebKit scrolls to the editor's input.
      const caret = () => {
        const c = view.element.querySelector(".typstream-editor-caret")?.getBoundingClientRect() as DOMRect;
        const page = view.element.querySelector(".typstream-page")?.getBoundingClientRect() as DOMRect;
        return { left: c.left - page.left, top: c.top - page.top };
      };
      const firstX = () => view.layout?.glyphs.find((g) => g.from >= 0)?.x ?? 0;
      const before = { caret: caret(), x: firstX() };
      await userEvent.keyboard(" ");
      await settled(view, doc);
      expect(view.state.text).toBe(`${text.slice(0, at)} ${text.slice(at)}`);
      // Right-aligned, the caret stays at the edge, where the next character goes: the text moves.
      const moved = marked.includes("align(right)") ? before.x - firstX() : caret().left - before.caret.left;
      const min = marked.includes("align(center)") ? 1 : 1.5;
      const down = caret().top - before.caret.top;
      if (!(moved > min && moved < 12) || Math.abs(down) >= 2)
        failures.push(`${JSON.stringify(marked)}: moved ${moved.toFixed(1)}, down ${down.toFixed(1)}`);
      // The placeholder never reaches the source, and the document compiles.
      await userEvent.keyboard("x");
      await settled(view, doc);
      expect(view.state.text).toBe(`${text.slice(0, at)} x${text.slice(at)}`);
      expect(doc.getState().diagnostics.filter((d) => d.severity === "error")).toEqual([]);
    } finally {
      view.destroy();
      el.remove();
      doc.dispose();
    }
  }
  expect(failures).toEqual([]);
}, 300_000);
