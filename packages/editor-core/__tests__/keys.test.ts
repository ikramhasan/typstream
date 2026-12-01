// The editor's keys as commands (keymap.ts), where the caret needs a placeholder to be drawn
// (`caretAnchor`), and how plugins' bindings are ordered and matched, checked with Typst's parser.
import { hasErrors, parse } from "@typstream/syntax";
import { beforeAll, describe, expect, it } from "vitest";
import {
  baseKeymap,
  caretAnchor,
  DEFAULT_SCHEMA,
  deleteChar,
  deleteSelection,
  deleteWord,
  type EditorPlugin,
  enterArg,
  indentItems,
  insertText,
  keysPlugin,
  moveArg,
  moveCell,
  moveChar,
  removeArg,
  schemaOf,
  snap,
  splitBlock,
} from "../src/index";
import { byPriority, matchesShortcut } from "../src/plugin";
import { load, run, state } from "./support";

beforeAll(load);

const s = DEFAULT_SCHEMA;

/** The document with the placeholder (`·`) where `caretAnchor` puts it, or as it is. */
const anchored = (marked: string): string => {
  const st = state(marked);
  const at = caretAnchor(st, s);
  return at === null ? st.text : `${st.text.slice(0, at)}·${st.text.slice(at)}`;
};

describe("caretAnchor: where Typst lays out nothing beside the caret", () => {
  it("after a space ending a paragraph", () => {
    expect(anchored("Hello ‸")).toBe("Hello ·");
    expect(anchored("Hello ‸\n\nNext")).toBe("Hello ·\n\nNext");
    expect(anchored("- item ‸\n- next")).toBe("- item ·\n- next");
    expect(anchored("= Title ‸")).toBe("= Title ·");
  });

  it("after a space ending a heading, an item or a paragraph whatever the next line is", () => {
    // A heading ends with its line.
    expect(anchored("= Title ‸\nText")).toBe("= Title ·\nText");
    expect(anchored("#question[\n  = Head ‸\n  Text\n]")).toBe("#question[\n  = Head ·\n  Text\n]");
    // An item, where the next line isn't further in than its marker.
    expect(anchored("- item ‸\nText")).toBe("- item ·\nText");
    expect(anchored("  - inner ‸\n- outer")).toBe("  - inner ·\n- outer");
    expect(anchored("- item ‸\n  more")).toBe("- item \n  more");
    // A paragraph, before a component or an equation on display; not before what goes on with it.
    expect(anchored("Text ‸\n#question[Q]")).toBe("Text ·\n#question[Q]");
    expect(anchored("Text ‸\n$ x + 1 $")).toBe("Text ·\n$ x + 1 $");
    expect(anchored("Text ‸\n$x$ more")).toBe("Text \n$x$ more");
    expect(anchored("Text ‸\n#strong[more]")).toBe("Text \n#strong[more]");
  });

  it("after a term's last space, before its colon", () => {
    expect(anchored("/ Term ‸: text")).toBe("/ Term ·: text");
    expect(anchored("/ Term: text ‸: more")).toBe("/ Term: text : more");
  });

  it("in empty paragraphs, items, headings and cells", () => {
    expect(anchored("‸")).toBe("·");
    expect(anchored("A\n\n‸\n\nB")).toBe("A\n\n·\n\nB");
    expect(anchored("A\n\n‸")).toBe("A\n\n·");
    expect(anchored("- a\n- ‸")).toBe("- a\n- ·");
    expect(anchored("= ‸")).toBe("= ·");
    expect(anchored("#table(columns: 2, [a], [‸])")).toBe("#table(columns: 2, [a], [·])");
    expect(anchored("#question[\n  Text\n\n  ‸\n]")).toBe("#question[\n  Text\n\n  ·\n]");
  });

  it("after a line break ending a paragraph", () => {
    expect(anchored("Line \\ ‸")).toBe("Line \\ ·");
  });

  it("not beside text, inside a space between words, or outside markup", () => {
    expect(anchored("Hel‸lo")).toBe("Hello");
    expect(anchored("Hello‸")).toBe("Hello");
    expect(anchored("Hello ‸world")).toBe("Hello world");
    expect(anchored("‸Hello")).toBe("Hello");
    expect(anchored("*bold*‸ ")).toBe("*bold* ");
    expect(anchored("Hello ‸\nworld")).toBe("Hello \nworld");
    expect(anchored("#question[‸\n  Text\n]")).toBe("#question[\n  Text\n]");
    expect(anchored("#let x = ‸1")).toBe("#let x = 1");
    expect(anchored("$x + ‸$")).toBe("$x + $");
    expect(anchored("```\ncode ‸\n```")).toBe("```\ncode \n```");
    expect(anchored("Hello «world»")).toBe("Hello world");
  });

  it("not before a block's marker or a call on the caret's line", () => {
    expect(anchored("A\n\n‸= Title")).toBe("A\n\n= Title");
    expect(anchored("‸= Title\n\nText")).toBe("= Title\n\nText");
    expect(anchored("A\n\n‸- item")).toBe("A\n\n- item");
    expect(anchored("A\n\n‸+ item")).toBe("A\n\n+ item");
    expect(anchored("A\n\n‸1. item")).toBe("A\n\n1. item");
    expect(anchored("A\n\n‸/ Term: text")).toBe("A\n\n/ Term: text");
    expect(anchored("A\n- one\n‸- two")).toBe("A\n- one\n- two");
    expect(anchored("A\n\n‸#question[Q]")).toBe("A\n\n#question[Q]");
    expect(anchored("A\n\n‸#line(length: 100%)")).toBe("A\n\n#line(length: 100%)");
    // What closes the caret's own content, or a line break, may follow it.
    expect(anchored("#strong[‸]")).toBe("#strong[·]");
    expect(anchored("A\n\n‸\\\nB")).toBe("A\n\n·\\\nB");
  });

  it("leaves the document parsing as it did", () => {
    for (const doc of ["Hello ‸", "- a\n- ‸", "#table(columns: 2, [a], [‸])", "= ‸", "*bold ‸*", "_it ‸_"]) {
      const placed = anchored(doc).replace("·", " ");
      expect(hasErrors(parse(placed)), doc).toBe(false);
    }
  });

  it("leaves every block what it was", () => {
    // The kinds of the document's top-level nodes, with a glyph where the placeholder goes.
    const blocks = (text: string) =>
      parse(text)
        .children.map((c) => c.kind)
        .filter((k) => k !== "Text" && k !== "Space" && k !== "Parbreak");
    for (const doc of [
      "A\n\n‸= Title",
      "‸= Title\n\nText",
      "A\n\n‸- item",
      "A\n\n‸+ item",
      "A\n- one\n‸- two",
      "A\n\n‸#question[Q]",
      "A\n\n‸\n\n= Title",
      "- a\n- ‸\n- c",
      "= ‸\n\n- item",
    ]) {
      const placed = anchored(doc).replace("·", "x");
      expect(blocks(placed), doc).toEqual(blocks(state(doc).text));
    }
  });
});

describe("Enter out of a list, and in an empty paragraph", () => {
  it("ends a list with a paragraph of its own", () => {
    expect(run("- a\n- ‸", splitBlock)).toBe("- a\n\n‸~");
    // A line of text right after would run into the new paragraph: a blank line between.
    expect(run("- a\n- ‸\nNext line", splitBlock)).toBe("- a\n\n‸~\n\nNext line");
    // A heading or another item after starts a block anyway.
    expect(run("+ a\n+ ‸\n= Next", splitBlock)).toBe("+ a\n\n‸~\n= Next");
    expect(run("#question[\n  + a\n  + ‸\n]", splitBlock)).toBe("#question[\n  + a\n\n  ‸~\n]");
  });

  it("writes empty lines Typst would show as nothing: Enter after Enter adds lines", () => {
    expect(run("A‸", splitBlock)).toBe("A\n\n‸~");
    expect(run("A\n\n‸~", splitBlock)).toBe("A\n\n~\n\n‸~");
    expect(run("‸A", splitBlock)).toBe("~\n\n‸A");
    expect(run("Hel‸lo", splitBlock)).toBe("Hel\n\n‸lo");
    // An empty paragraph without one (the end of the text after a deletion) gets one too.
    expect(run("A\n\n‸\n\nB", splitBlock)).toBe("A\n\n~\n\n‸~\n\nB");
    expect(run("‸", splitBlock)).toBe("~\n\n‸~");
    // In a component's content block.
    expect(run("#question[\n  What?‸\n]", splitBlock)).toBe("#question[\n  What?\n\n  ‸~\n]");
    // Not a blank line of its own: a paragraph is split as usual.
    expect(run("A\n‸\nB", splitBlock)).toBe("A\n\n\n‸\nB");
  });
});

describe("empty lines", () => {
  it("are replaced by what is typed", () => {
    expect(run("A\n\n‸~\n\nB", (st) => insertText("x")(st, s))).toBe("A\n\nx‸\n\nB");
    expect(run("A\n\n~‸", (st) => insertText("x")(st, s))).toBe("A\n\nx‸");
    expect(run("#table(columns: 2, [‸~], [b])", (st) => insertText("x")(st, s))).toBe("#table(columns: 2, [x‸], [b])");
    // A `~` in text is a non-breaking space, not an empty line.
    expect(run("a~‸b", (st) => insertText("x")(st, s))).toBe("a~x‸b");
  });

  it("go whole with Backspace and Delete; a cell keeps its own", () => {
    expect(run("A\n\n‸~", deleteChar(-1))).toBe("A‸");
    expect(run("A\n\n‸~\n\nB", deleteChar(-1))).toBe("A‸\n\nB");
    expect(run("A\n\n‸~\n\nB", deleteChar(1))).toBe("A‸\n\nB");
    expect(run("‸~\n\nB", deleteChar(-1))).toBe("‸B");
    // Across the break: the empty line goes, not joined into the text.
    expect(run("A\n\n~\n\n‸B", deleteChar(-1))).toBe("A‸\n\nB");
    expect(run("A‸\n\n~\n\nB", deleteChar(1))).toBe("A‸\n\nB");
    expect(run("#table(columns: 2, [‸~], [b])", deleteChar(-1))).toBe("#table(columns: 2, [‸~], [b])");
  });

  it("are one place for the caret", () => {
    expect(snap(state("A\n\n~‸"), 4, s)).toBe(3);
    expect(moveChar(state("A\n\n‸~\n\nB"), 3, 1, s)).toBeGreaterThan(4);
  });
});

describe("deleting leaves what it doesn't reach", () => {
  it("keeps components before and after the range", () => {
    expect(run("#line(length: 100%)\n\nYour na‸me\n\n#answer-lines(count: 3)", deleteChar(-1))).toBe(
      "#line(length: 100%)\n\nYour n‸me\n\n#answer-lines(count: 3)",
    );
    expect(run('#question[\n  Which?‸\n  #mcq(ce("H2"), ce("O2"), answer: 1)\n]', deleteChar(-1))).toBe(
      '#question[\n  Which‸\n  #mcq(ce("H2"), ce("O2"), answer: 1)\n]',
    );
    expect(run("#v(1em) He«ll»o #pagebreak()", deleteChar(1))).toBe("#v(1em) He‸o #pagebreak()");
  });
});

describe("more of what the QA pass found", () => {
  it("Backspace after a paragraph's last space deletes the space", () => {
    expect(run("given. ‸\n\nNext", deleteChar(-1))).toBe("given.‸\n\nNext");
    expect(run("given. ‸", deleteChar(-1))).toBe("given.‸");
  });

  it("Backspace or Delete across the break to a component selects it", () => {
    expect(run("#question[What?]\n\n‸After", deleteChar(-1))).toBe("[[#question[What?]]]\n\nAfter");
    expect(run("Before‸\n\n#number-line(from: 0, to: 5)", deleteChar(1))).toBe(
      "Before\n\n[[#number-line(from: 0, to: 5)]]",
    );
  });

  it("text typed beside a component on its own line is a paragraph of its own", () => {
    expect(run("#number-line(from: 0, to: 5)‸", (st) => insertText("After")(st, s))).toBe(
      "#number-line(from: 0, to: 5)\n\nAfter‸",
    );
    expect(run("‸#pagebreak()", (st) => insertText("Before")(st, s))).toBe("Before‸\n\n#pagebreak()");
    // In the text, an inline call takes text beside it as it is.
    expect(run("A #blank(answer: [x])‸ b", (st) => insertText("c")(st, s))).toBe("A #blank(answer: [x])c‸ b");
  });

  it("an empty line out of a list's middle is one", () => {
    expect(run("- a\n- ‸\n- b", splitBlock)).toBe("- a\n\n‸~\n- b");
    expect(run("- a\n\n‸~\n- b", (st) => insertText("Out")(st, s))).toBe("- a\n\nOut‸\n- b");
  });

  it("Backspace at a heading's start removes the empty line above it", () => {
    expect(run("~\n\n= ‸Title", deleteChar(-1))).toBe("= ‸Title");
  });

  it("Tab doesn't indent a list's first item", () => {
    expect(run("- fi‸rst\n- second", (st) => indentItems(1)(st, s))).toBe(null);
    expect(run("- first\n- sec‸ond", (st) => indentItems(1)(st, s))).toBe("- first\n  - sec‸ond");
  });
});

describe("deleting a component", () => {
  const del = (marked: string) => run(marked, (st) => deleteSelection(st, s));
  it("takes its line and leaves one blank line between its neighbours", () => {
    expect(del("A\n\n[[#pagebreak()]]\n\nB")).toBe("A\n\n‸B");
    expect(del("A\n\n[[#table(columns: 1, [x])]]\n\n\n\nB")).toBe("A\n\n‸B");
    expect(del("[[#line(length: 100%)]]\n\nB")).toBe("‸B");
    expect(del("A\n\n[[#line(length: 100%)]]\n")).toBe("A‸");
    expect(del("#question[\n  Text\n\n  [[#answer-lines(count: 2)]]\n]")).toBe("#question[\n  Text‸\n]");
    // In a line of text: only itself.
    expect(del("a [[$x$]] b")).toBe("a ‸ b");
  });
});

describe("second QA pass", () => {
  const edu = schemaOf([
    {
      key: "t",
      components: [
        { name: "mcq", label: "Multiple choice", list: true },
        { name: "true-false", label: "True or false" },
        { name: "rubric", label: "Rubric" },
      ],
    },
  ]);
  const enter = (st: ReturnType<typeof state>) => enterArg(st, edu) ?? splitBlock(st, edu);
  const back = (st: ReturnType<typeof state>) => removeArg(st, edu) ?? deleteChar(-1)(st, edu);

  it("Backspace on a line left empty removes the line, not text above", () => {
    expect(run("given.\n\n‸\n\n== Warm-up", deleteChar(-1))).toBe("given.‸\n\n== Warm-up");
    expect(run("#question[\n  Balance.\n\n  ‸\n  + one\n]", deleteChar(-1))).toBe(
      "#question[\n  Balance.‸\n  + one\n]",
    );
  });

  it("joining takes a list item's marker, and an empty item above goes whole", () => {
    expect(run("Things you need:‸\n\n- a pencil\n- a ruler", deleteChar(1))).toBe(
      "Things you need:‸a pencil\n- a ruler",
    );
    expect(run("+ What?\n+ \n‸Shade it.", deleteChar(-1))).toBe("+ What?\n‸Shade it.");
  });

  it("a multiple choice gets and loses options with Enter and Backspace, and Tab goes through them", () => {
    expect(run("#mcq([Root], [Stem‸], answer: 1)", enter)).toBe("#mcq([Root], [Stem], [‸~], answer: 1)");
    expect(run("#mcq([Root], [Stem], [‸~], answer: 1)", back)).toBe("#mcq([Root], [Stem‸], answer: 1)");
    expect(run("#mcq([Ro‸ot], [Stem], answer: 1)", (st) => moveArg(1)(st, edu))).toBe(
      "#mcq([Root], [«Stem»], answer: 1)",
    );
    expect(run("#mcq([Root], [St‸em], answer: 1)", (st) => moveArg(1)(st, edu))).toBe(
      "#mcq([Root], [Stem], [‸~], answer: 1)",
    );
  });

  it("Enter at the end of a one-line statement leaves the component; in a cell it breaks the line", () => {
    expect(run("#true-false(answer: true)[Typed‸]", enter)).toBe("#true-false(answer: true)[Typed]\n\n‸~");
    expect(run("#rubric(([Content], [Good‸]))", enter)).toBe("#rubric(([Content], [Good\\ ‸]))");
    expect(run("#rubric(([Con‸tent], [Good]))", (st) => moveArg(1)(st, edu))).toBe("#rubric(([Content], [«Good»]))");
    // Not a plugin's component: a paragraph as usual.
    expect(run("#align(center)[Para‸]", enter)).toBe("#align(center)[Para\n\n‸~]");
  });
});

describe("keys", () => {
  it("deletes words back and forth", () => {
    expect(run("Hello world‸", (st) => deleteWord(-1)(st, s))).toBe("Hello ‸");
    expect(run("‸Hello world", (st) => deleteWord(1)(st, s))).toBe("‸ world");
    expect(run("Hello «wor»ld", (st) => deleteWord(-1)(st, s))).toBe("Hello ‸ld");
    expect(run("‸", (st) => deleteWord(-1)(st, s))).toBe(null);
  });

  it("moves through a table's cells, and adds a row after the last", () => {
    const table = "#table(columns: 2, [a‸], [bb], [c], [])";
    expect(run(table, (st) => moveCell(1)(st, s))).toBe("#table(columns: 2, [a], [«bb»], [c], [])");
    expect(run("#table(columns: 2, [a], [bb], [c‸], [])", (st) => moveCell(1)(st, s))).toBe(
      "#table(columns: 2, [a], [bb], [c], [‸])",
    );
    expect(run("#table(columns: 2, [a], [bb‸], [c], [])", (st) => moveCell(-1)(st, s))).toBe(
      "#table(columns: 2, [«a»], [bb], [c], [])",
    );
    expect(run("#table(columns: 2, [a], [b‸])", (st) => moveCell(1)(st, s))).toContain("[‸~], [~]");
    expect(run("Not a table‸", (st) => moveCell(1)(st, s))).toBe(null);
  });

  it("keeps Tab in the editor where nothing else applies", () => {
    const tab = baseKeymap.Tab as readonly ((st: ReturnType<typeof state>, sc: typeof s) => unknown)[];
    const first = tab.map((c) => c(state("Hello‸"), s)).find((tr) => tr !== null);
    expect(first).toEqual({ edits: [], selection: { anchor: 5, head: 5 } });
  });
});

describe("plugins' bindings", () => {
  const key = (init: Partial<KeyboardEventInit> & { key: string; code?: string }) =>
    ({ ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, code: "", ...init }) as KeyboardEvent;

  it("matches Mod and Word on both platforms", () => {
    expect(matchesShortcut("Mod-b", key({ key: "b", ctrlKey: true }), false)).toBe(true);
    expect(matchesShortcut("Mod-b", key({ key: "b", metaKey: true }), true)).toBe(true);
    expect(matchesShortcut("Mod-b", key({ key: "b", ctrlKey: true }), true)).toBe(false);
    expect(matchesShortcut("Word-Backspace", key({ key: "Backspace", ctrlKey: true }), false)).toBe(true);
    expect(matchesShortcut("Word-Backspace", key({ key: "Backspace", altKey: true }), true)).toBe(true);
    expect(matchesShortcut("Word-Backspace", key({ key: "Backspace", ctrlKey: true }), true)).toBe(false);
    expect(matchesShortcut("Backspace", key({ key: "Backspace", ctrlKey: true }), false)).toBe(false);
    expect(matchesShortcut("Enter", key({ key: "Enter" }), false)).toBe(true);
    expect(matchesShortcut("Shift-Enter", key({ key: "Enter" }), false)).toBe(false);
    expect(matchesShortcut("Mod-Alt-1", key({ key: "¡", code: "Digit1", metaKey: true, altKey: true }), true)).toBe(
      true,
    );
  });

  it("orders plugins by priority, then as given; the editor's keys last", () => {
    const a: EditorPlugin = { key: "a" };
    const b: EditorPlugin = { key: "b", priority: 10 };
    const c: EditorPlugin = { key: "c" };
    expect(byPriority([keysPlugin, a, b, c]).map((p) => p.key)).toEqual(["b", "a", "c", "keys"]);
  });
});
