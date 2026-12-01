// The word processor's toolbar commands on Typst sources, checked with Typst's parser: text styles
// (Normal text, Title, Heading 1–6), find and replace over the text the pages show, and copying
// and clearing formatting.
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyFormat,
  clearFormatting,
  DEFAULT_SCHEMA,
  findMatches,
  formatAt,
  marksPlugin,
  replaceAll,
  replaceMatch,
  setTextStyle,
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
