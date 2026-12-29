import { describe, expect, it } from "vitest";
import { createHealer, heal, normalize } from "../src";

describe("normalize", () => {
  it("unwraps a ```typst fence, complete or still streaming", () => {
    expect(normalize("```typst\n= A\n```").text).toBe("= A");
    expect(normalize("```typ\n= A\n```\n\n").text).toBe("= A");
    expect(normalize("```typst\n= A\n``", { streaming: true }).text).toBe("= A");
    expect(normalize("```typst\n= A\n``").text).toBe("= A\n``");
  });

  it("leaves other fences: a document may start with a raw block", () => {
    expect(normalize("```py\nx\n```").text).toBe("```py\nx\n```");
    expect(normalize("```typst\n= A", { unwrapFences: "never" }).text).toBe("```typst\n= A");
  });

  it("strips a BOM and holds back half a surrogate pair while streaming", () => {
    expect(normalize("\ufeff= A").text).toBe("= A");
    expect(normalize("a \ud83d", { streaming: true }).text).toBe("a ");
    expect(normalize("a 😀", { streaming: true }).text).toBe("a 😀");
  });

  it("a stream split inside a surrogate pair heals the same as an unsplit one", () => {
    const healer = createHealer();
    healer.push("*a \ud83d");
    expect(healer.result().source).toBe("*a *");
    expect(healer.push("\ude00").source).toBe(heal("*a 😀").source);
  });
});

describe("normalize: patches", () => {
  it("records each cut with its reason, in input and output offsets", () => {
    expect(normalize("\ufeff```typst\n= A\n```")).toEqual({
      text: "= A",
      patches: [
        { original: { from: 0, to: 1 }, result: { from: 0, to: 0 }, reason: "normalize:bom" },
        { original: { from: 1, to: 10 }, result: { from: 0, to: 0 }, reason: "normalize:fence-open" },
        { original: { from: 13, to: 17 }, result: { from: 3, to: 3 }, reason: "normalize:fence-close" },
      ],
    });
  });

  it("records a held-back half surrogate pair", () => {
    expect(normalize("a \ud83d", { streaming: true }).patches).toEqual([
      { original: { from: 2, to: 3 }, result: { from: 2, to: 2 }, reason: "normalize:hold-back" },
    ]);
    // Behind a partial closing fence the cut is the fence's.
    expect(normalize("```typst\nA\ud83d\n``", { streaming: true })).toEqual({
      text: "A",
      patches: [
        { original: { from: 0, to: 9 }, result: { from: 0, to: 0 }, reason: "normalize:fence-open" },
        { original: { from: 10, to: 14 }, result: { from: 1, to: 1 }, reason: "normalize:fence-close" },
      ],
    });
  });

  it("records nothing for clean text", () => {
    expect(normalize("= A\n")).toEqual({ text: "= A\n", patches: [] });
    expect(normalize("a 😀", { streaming: true }).patches).toEqual([]);
  });
});

describe("normalize: fence edges", () => {
  const text = (raw: string, streaming = false) => normalize(raw, { streaming }).text;

  it("the opening fence may follow blank lines and indentation, and carry trailing spaces", () => {
    expect(text("\n\n```typst\n= A\n```")).toBe("= A");
    expect(text("\n  ```typst\n= A\n```")).toBe("= A");
    expect(text("  ```typ\n= A\n```")).toBe("= A");
    expect(text("```typst  \n= A\n```")).toBe("= A");
    expect(text("```typst\t\r\n= A\r\n```\r\n")).toBe("= A");
  });

  it("the opening fence must start a line, and name typst or typ exactly", () => {
    expect(text("x```typst\n= A\n```")).toBe("x```typst\n= A\n```");
    expect(text("```typstx\n= A\n```")).toBe("```typstx\n= A\n```");
    // A BOM is stripped first; the fence behind it still counts.
    expect(text("\ufeff```typ\nA\n```")).toBe("A");
  });

  it("a stream that is so far only the opening fence is empty", () => {
    expect(text("```typst", true)).toBe("");
    expect(text("```typst\n", true)).toBe("");
  });

  it("the closing fence may be indented and followed by blank space only", () => {
    expect(text("```typst\n= A\n  ```")).toBe("= A");
    expect(text("```typst\n= A\n```  ")).toBe("= A");
    expect(text("```typst\n= A\n```\n  \n")).toBe("= A");
    // The last fence closes; a raw block before it stays.
    expect(text("```typst\nA\n```py\nx\n```\n```")).toBe("A\n```py\nx\n```");
    expect(text("```typst\nA\n``` x")).toBe("A\n``` x");
  });

  it("a partial closing fence is only held back at the very end of a stream", () => {
    expect(text("```typst\n= A\n  ``", true)).toBe("= A");
    expect(text("```typst\n= A\n`code` b", true)).toBe("= A\n`code` b");
  });

  it("half surrogate pairs are only held back while streaming", () => {
    expect(text("a \ud83d")).toBe("a \ud83d");
  });
});

describe("normalize: prose around the fence", () => {
  const text = (raw: string, streaming = false) => normalize(raw, { streaming }).text;
  const prefixes = (raw: string) => Array.from({ length: raw.length + 1 }, (_, i) => text(raw.slice(0, i), true));

  it("drops what a model says before and after the document", () => {
    const reply = "Here is your worksheet:\n\n```typst\n= Cells\nName them.\n```\n\nI kept it short.";
    expect(text(reply)).toBe("= Cells\nName them.");
    expect(text(reply, true)).toBe("= Cells\nName them.");
    expect(text(reply.replaceAll("\n", "\r\n"))).toBe("= Cells\r\nName them.");
    expect(text("Sure!\n```typ\n= A")).toBe("= A");
    expect(text("```typst\n= A\n```\n\nI kept it short.")).toBe("= A");
    expect(text("```typst\n= A\n```\nI kept it short.")).toBe("= A");
    expect(normalize(reply).patches).toEqual([
      { original: { from: 0, to: 34 }, result: { from: 0, to: 0 }, reason: "normalize:fence-open" },
      { original: { from: 52, to: reply.length }, result: { from: 18, to: 18 }, reason: "normalize:fence-close" },
    ]);
  });

  it("never shows the fence while the reply streams, and the document only grows", () => {
    const seen = prefixes("Here it is:\n\n```typst\n= A\n```py\nx = 1\n```\nText.\n```\n\nI kept it short.");
    for (const s of seen) expect(s).not.toContain("```typ");
    const from = seen.indexOf("");
    const start = seen.indexOf("", from + 1);
    for (let i = start + 1; i < seen.length; i++) {
      // A backtick that may begin the closing fence is held back.
      expect(seen[i]?.startsWith((seen[i - 1] ?? "").replace(/\n?`*$/, ""))).toBe(true);
    }
    expect(seen.at(-1)).toBe("= A\n```py\nx = 1\n```\nText.");
  });

  it("keeps raw blocks in the document, tagged, bare, longer or on one line", () => {
    for (const block of ["```py\nx\n```", "```\nx\n```", "````\n```\n````", "```py x```", "```py\nx```"]) {
      const doc = `= A\n${block}\nB`;
      expect(text(`Here:\n\`\`\`typst\n${doc}\n\`\`\`\n\nDone.`)).toBe(doc);
      expect(text(`\`\`\`typst\n${doc}\n\`\`\``)).toBe(doc);
      // Cut off before the closing fence.
      expect(text(`Here:\n\`\`\`typst\n${doc}`, true)).toBe(doc);
    }
    // A bare block still open: its code isn't the model talking.
    expect(text("Here:\n```typst\n= A\n```\ncode", true)).toBe("= A\n```\ncode");
  });

  it("leaves a document that shows Typst", () => {
    for (const doc of [
      "= Lesson\nWrite:\n```typst\n*bold*\n```\nDone.",
      "#set text(12pt)\nWrite:\n```typst\n*bold*\n```",
      "Write:\n```typst\n*bold*\n```\n\n= Next\nMore.",
      "Write:\n```typst\n*bold*\n```\n\nor:\n```typst\n_emph_\n```\n",
      "Write `*bold*`, or ```typst *bold*```.",
      "Code:\n```py\nx\n```\nand\n```typst\n*bold*\n```",
      `${"Long prose. ".repeat(100)}\n\`\`\`typst\n*bold*\n\`\`\``,
    ]) {
      expect(text(doc)).toBe(doc);
      expect(text(doc, true)).toBe(doc);
    }
    const reply = "Here:\n```typst\n= A\n```";
    expect(normalize(reply, { unwrapFences: "never" }).text).toBe(reply);
  });

  it("holds back an opening fence cut by a chunk, but not other raw blocks", () => {
    expect(text("Here:\n```", true)).toBe("Here:");
    expect(text("Here:\n```typ", true)).toBe("Here:");
    expect(text("Here:\n```typst\n", true)).toBe("");
    expect(text("Here:\n```ty", true)).toBe("Here:");
    expect(text("Here:\n```ty")).toBe("Here:\n```ty");
    expect(text("Here:\n```py", true)).toBe("Here:\n```py");
  });

  it("heals the same in chunks as at once", () => {
    const reply = "Here it is:\n\n```typst\n= A\n*b* #text(red)[c]\n```\nx\n```\n```\n\nI kept it *short.";
    for (const size of [1, 3, 7]) {
      const healer = createHealer();
      for (let i = 0; i < reply.length; i += size) {
        expect(healer.push(reply.slice(i, i + size)).source).toBe(heal(reply.slice(0, i + size)).source);
      }
      expect(healer.finish().source).toBe(heal(reply, { final: true }).source);
    }
  });
});
