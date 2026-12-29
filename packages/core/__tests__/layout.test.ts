import { describe, expect, it } from "vitest";
import { isFreeLayout } from "../src";

describe("isFreeLayout", () => {
  it("reads the directive among the comments a document starts with", () => {
    for (const text of [
      "// layout: free\n= Hi",
      "//layout:free\r\n= Hi",
      "\n// A poster.\n\n  // layout: free  \n#set page()",
    ])
      expect(isFreeLayout(text), text).toBe(true);
  });

  it("is off otherwise: later in the text, half-written, or another word", () => {
    for (const text of [
      "",
      "= Hi\n// layout: free\n",
      "// layout: free",
      "// layout: freely\n",
      "/* layout: free */\n",
      "#let x = 1\n// layout: free\n",
    ])
      expect(isFreeLayout(text), text).toBe(false);
  });

  it("stays quick on a long run of comments", () => {
    const t0 = performance.now();
    expect(isFreeLayout("// a comment // with slashes\n".repeat(20_000))).toBe(false);
    expect(performance.now() - t0).toBeLessThan(200);
  });
});
