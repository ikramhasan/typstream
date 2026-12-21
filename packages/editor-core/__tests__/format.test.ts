// The word processor's toolbar commands on Typst sources, checked with Typst's parser: text styles
// (Normal text, Title, Heading 1–6), find and replace over the text the pages show, and copying
// and clearing formatting.
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyFormat,
  changeCase,
  clearFormatting,
  DEFAULT_SCHEMA,
  findMatches,
  formatAt,
  marksPlugin,
  replaceAll,
  replaceMatch,
  setTextStyle,
  sortBlocks,
  textStyleAt,
} from "../src/index";
import { load, run, state } from "./support";

beforeAll(load);

describe("text styles", () => {
  it("reads the style at the caret", () => {
    expect(textStyleAt(state("Some ‸text"))).toBe("normal");
    expect(textStyleAt(state("=== A ‸head"))).toBe(3);
    expect(textStyleAt(state("#title[The ‸quiz]"))).toBe("title");
    expect(textStyleAt(state("- an ‸item"))).toBeNull();
  });

  it("makes a paragraph a title, and a title a heading or text again", () => {
    expect(run("Fractions ‸quiz\n\nText.", setTextStyle("title"))).toBe("#title[Fractions ‸quiz]\n\nText.");
    expect(run("== Fractions ‸quiz", setTextStyle("title"))).toBe("#title[Fractions ‸quiz]");
    expect(run("#title[Fractions ‸quiz]\n\nText.", setTextStyle("normal"))).toBe("Fractions ‸quiz\n\nText.");
    expect(run("#title[Fractions ‸quiz]", setTextStyle(2))).toBe("== Fractions ‸quiz");
    // A title already, or a list's item: nothing to do.
    expect(run("#title[Fractions ‸quiz]", setTextStyle("title"))).toBeNull();
    expect(run("- an ‸item\n- another", setTextStyle("title"))).toBe("#title[an ‸item]\n\n- another");
  });

  it("goes down to Heading 6, and back to normal text", () => {
    expect(run("Small ‸print", setTextStyle(6))).toBe("====== Small ‸print");
    expect(run("====== Small ‸print", setTextStyle(5))).toBe("===== Small ‸print");
    expect(run("====== Small ‸print", setTextStyle("normal"))).toBe("Small ‸print");
    // The style it already has: no change.
    expect(run("===== Small ‸print", setTextStyle(5))).toBeNull();
  });
});

describe("find and replace", () => {
  const ranges = (marked: string, query: string, options = {}) => {
    const s = state(marked);
    return findMatches(s, query, options).map((m) => s.text.slice(m.from, m.to));
  };

  it("finds the text the pages show, through marks, escapes and case", () => {
    expect(ranges("A #strong[wor]d, a Word, words‸", "word")).toEqual(["wor]d", "Word", "word"]);
    expect(ranges("A #strong[wor]d, a Word, words‸", "word", { matchCase: true })).toEqual(["wor]d", "word"]);
    expect(ranges("A #strong[wor]d, a Word, words‸", "word", { wholeWord: true })).toEqual(["wor]d", "Word"]);
    expect(ranges("Costs \\$5 \\#1‸", "$5")).toEqual(["\\$5"]);
    expect(ranges("Nothing here‸", "zebra")).toEqual([]);
    expect(ranges("Nothing here‸", "")).toEqual([]);
  });

  it("doesn't find text inside an equation, nor across one", () => {
    expect(ranges("a $x$ b and x‸", "x")).toEqual(["x"]);
    expect(ranges("a $x$ b‸", "a  b")).toEqual([]);
  });

  it("replaces one match as typed text, escaped", () => {
    const s = state("Cats and cats‸");
    const [, second] = findMatches(s, "cats");
    expect(run("Cats and cats‸", replaceMatch(second as { from: number; to: number }, "#dogs"))).toBe(
      "Cats and \\#dogs‸",
    );
  });

  it("replaces every match in one change, through the marks around them", () => {
    expect(run("Cats, #strong[cats] and cats‸", replaceAll("cats", "dogs"))).toBe("dogs, #strong[dogs] and dogs‸");
    expect(run("Cats, cats‸", replaceAll("cats", "dogs", { matchCase: true }))).toBe("Cats, dogs‸");
    expect(run("Cats, cats‸", replaceAll("zebra", "dogs"))).toBeNull();
    expect(run("Cats, cats‸", replaceAll("cats", ""))).toBe(", ‸");
  });

  it("replaces with nothing as Backspace deletes, the marks a match only partly covers kept whole", () => {
    // `run` checks each result parses: a mark's delimiter deleted alone wouldn't.
    expect(run("A *bold* word‸", replaceAll("bold word", ""))).not.toBeNull();
    expect(run("A *bold* word‸", replaceAll("d w", ""))).not.toBeNull();
    expect(run("A #strong[wor]d here‸", replaceAll("word", ""))).not.toBeNull();
    expect(run("area in m#super[2] here‸", replaceAll("m2", ""))).not.toBeNull();
    expect(run('See #link("https://a.b")[the si]te now‸', replaceAll("site", ""))).not.toBeNull();
    expect(run("A *bold* word‸", replaceAll("bold word", ""))?.replace("‸", "")).not.toContain("word");
  });
});

describe("paint format and clear formatting", () => {
  it("copies the marks at the selection with their values", () => {
    const format = formatAt(state('#text(fill: rgb("#dc2626"))[#strong[«red»]] text'));
    expect(format).toEqual([
      { mark: { name: "strong" }, value: true },
      { mark: { name: "text", arg: "fill" }, value: 'rgb("#dc2626")' },
    ]);
    expect(formatAt(state("plain ‸text"))).toEqual([]);
  });

  it("gives a selection the format copied, its own formatting first taken off", () => {
    const format = formatAt(state("#strong[«bold»] and _italic_"));
    expect(run("#strong[bold] and _«italic»_", applyFormat(format))).toBe("#strong[bold] and *«italic»*");
  });

  it("gives the word at the caret the format, as a click with the brush does", () => {
    const format = formatAt(state("#emph[«it»] plain words"));
    expect(run("#emph[it] plain wo‸rds", applyFormat(format))).toBe("#emph[it] plain _wo‸rds_");
  });

  it("clears the formatting of a selection, or of the word at the caret, and keeps links", () => {
    expect(run("#strong[«bold _and_ more»] text", clearFormatting)).toBe("«bold and more» text");
    expect(run("#text(size: 14pt)[big wo‸rd] end", clearFormatting)).toBe("#text(size: 14pt)[big ]wo‸rd end");
    expect(run('#link("https://typst.app")[#strong[«guide»]]', clearFormatting)).toBe(
      '#link("https://typst.app")[«guide»]',
    );
    expect(run("plain ‸text", clearFormatting)).toBeNull();
  });
});

describe("the colour pickers", () => {
  const highlight = marksPlugin.toolbar?.find((i) => i.key === "highlight")?.picker;

  it("takes off a highlight written without its colour, Typst's yellow", () => {
    const picker = highlight as NonNullable<typeof highlight>;
    expect(picker.value(state("A #highlight[«word»] here"), DEFAULT_SCHEMA)).toBe("#fffd11");
    expect(run("A #highlight[«word»] here", (s) => picker.apply(null)(s, DEFAULT_SCHEMA))).toBe("A «word» here");
    expect(run('A #highlight(fill: rgb("#d9ead3"))[«word»] here', (s) => picker.apply(null)(s, DEFAULT_SCHEMA))).toBe(
      "A «word» here",
    );
    expect(picker.value(state("A «word» here"), DEFAULT_SCHEMA)).toBeNull();
  });
});

describe("change case", () => {
  it("changes the letters of the selection, never markup or code", () => {
    expect(run("«Some *bold* words»", changeCase("upper"))).toBe("«SOME *BOLD* WORDS»");
    expect(run("«THE #strong[Quiz] Is Here»", changeCase("lower"))).toBe("«the #strong[quiz] is here»");
    expect(run('«a #link("https://typst.app")[guide] here»', changeCase("upper"))).toBe(
      '«A #link("https://typst.app")[GUIDE] HERE»',
    );
    expect(run("«x $a + b$ y»", changeCase("upper"))).toBe("«X $a + b$ Y»");
    // Escapes and shorthands stay as they are written.
    expect(run("«a \\# b~c»", changeCase("upper"))).toBe("«A \\# B~C»");
  });

  it("writes sentence case, title case and toggled case as Word does", () => {
    expect(run("«THE END. a new START! why?»", changeCase("sentence"))).toBe("«The end. A new start! Why?»");
    expect(run("«3.5 PEARS»", changeCase("sentence"))).toBe("«3.5 pears»");
    expect(run("«don't well-known WORDS»", changeCase("title"))).toBe("«Don't Well-known Words»");
    expect(run("«Hello World»", changeCase("toggle"))).toBe("«hELLO wORLD»");
    expect(run("«one\n\ntWO»", changeCase("sentence"))).toBe("«One\n\nTwo»");
  });

  it("begins a sentence in each list item, table cell and heading, as Word's paragraphs", () => {
    expect(run("«- one\n- two\n- three»", changeCase("sentence"))).toBe("«- One\n- Two\n- Three»");
    expect(run("«+ ONE\n+ TWO»", changeCase("sentence"))).toBe("«+ One\n+ Two»");
    expect(run("#table(columns: 3, [«one], [two], [three»])", changeCase("sentence"))).toBe(
      "#table(columns: 3, [«One], [Two], [Three»])",
    );
    expect(run("«= the title\nsome text»", changeCase("sentence"))).toBe("«= The title\nSome text»");
    // Within a paragraph, a mark's text goes on its sentence, and so does a call's amid its words, and what follows.
    expect(run("«one *TWO* three»", changeCase("sentence"))).toBe("«One *two* three»");
    expect(run("«the capital is #blank(answer: [paris]) and it is big»", changeCase("sentence"))).toBe(
      "«The capital is #blank(answer: [paris]) and it is big»",
    );
    expect(run("«the note#footnote[see page two] goes here»", changeCase("sentence"))).toBe(
      "«The note#footnote[see page two] goes here»",
    );
    expect(run("«a #box[small box] after»", changeCase("sentence"))).toBe("«A #box[small box] after»");
    // A nested item is a paragraph of its own.
    expect(run("«- one\n  - two»", changeCase("sentence"))).toBe("«- One\n  - Two»");
  });

  it("changes the word at a caret, the caret where it was", () => {
    expect(run("some wo‸rds here", changeCase("upper"))).toBe("some WO‸RDS here");
    expect(run("‸", changeCase("upper"))).toBeNull();
    expect(run("«UPPER»", changeCase("upper"))).toBeNull();
  });

  it("keeps the selection on a letter whose capital is longer", () => {
    expect(run("«straße»", changeCase("upper"))).toBe("«STRASSE»");
  });
});

describe("sort", () => {
  it("sorts a list's items at a caret, A to Z and Z to A", () => {
    expect(run("- pear\n- ap‸ple\n- fig", sortBlocks())).toBe("«- apple\n- fig\n- pear»");
    expect(run("- pear\n- ap‸ple\n- fig", sortBlocks("descending"))).toBe("«- pear\n- fig\n- apple»");
    expect(run("- apple\n- fi‸g", sortBlocks())).toBeNull();
  });

  it("keeps a numbered list's numbers where they are, and items' nested items with them", () => {
    expect(run("1. pear\n2. app‸le", sortBlocks())).toBe("«1. apple\n2. pear»");
    expect(run("- pear\n  - green\n- ap‸ple", sortBlocks())).toBe("«- apple\n- pear\n  - green»");
  });

  it("leaves empty items where they are (no body after a marker without its space)", () => {
    expect(run("- b\n- \n- ‸a", sortBlocks())).toBe("«- a\n- \n- b»");
    expect(run("1. pear\n2.\n3. ‸apple", sortBlocks())).toBe("«1. apple\n2.\n3. pear»");
    expect(run("- b\n-\n- ‸a", sortBlocks())).toBe("«- a\n-\n- b»");
    // One item with text: nothing to sort.
    expect(run("- \n- ‸a", sortBlocks())).toBeNull();
  });

  it("compares what items show, numbers by value", () => {
    expect(run("- item 10\n- item 9\n- *item* ‸2", sortBlocks())).toBe("«- *item* 2\n- item 9\n- item 10»");
  });

  it("sorts the paragraphs of a selection, and only those", () => {
    expect(run("Zebra.\n\n«Cat.\n\nBee.»\n\nAnt.", sortBlocks())).toBe("Zebra.\n\n«Bee.\n\nCat.»\n\nAnt.");
    // A heading among them: nothing to sort.
    expect(run("«= Title\n\nText.»", sortBlocks())).toBeNull();
    // A paragraph alone.
    expect(run("Just ‸one.", sortBlocks())).toBeNull();
  });

  it("sorts the items of a list inside a component's content", () => {
    expect(run("#block[\n  - b\n  - ‸a\n]", sortBlocks())).toBe("#block[\n  «- a\n  - b»\n]");
  });
});
