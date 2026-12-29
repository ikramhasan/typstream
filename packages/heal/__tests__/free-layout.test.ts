// `// layout: free`: a document that sets its own leading, justification and corners keeps them.
import { describe, expect, it } from "vitest";
import { createHealer, heal } from "../src";

const BODY = "#par(justify: true, leading: 0.5em)[Words]\n\n#block(radius: 4pt, fill: red)[Box]\n\n**bold**\n";
const FREE = "// layout: free\n";

describe("free layout", () => {
  it("keeps what the layout profile would take out, and fixes everything else", () => {
    expect(heal(BODY, { final: true }).source).not.toContain("justify");
    const { source, findings } = heal(FREE + BODY, { final: true });
    expect(source).toContain("#par(justify: true, leading: 0.5em)");
    expect(source).toContain("radius: 4pt");
    expect(source).toContain("*bold*");
    expect(findings.map((f) => f.rule)).toEqual(["markdown-bold"]);
  });

  it("is the same streamed, at every cut", () => {
    const healer = createHealer();
    let text = "";
    for (const c of FREE + BODY) {
      text += c;
      expect(healer.push(c).source).toBe(heal(text).source);
    }
    expect(healer.finish().source).toBe(heal(text, { final: true }).source);
  });

  it("follows an edit to the line that asks for it, there and back", () => {
    const healer = createHealer({ final: true });
    healer.set(BODY);
    expect(healer.set(FREE + BODY).source).toBe(heal(FREE + BODY, { final: true }).source);
    expect(healer.set(BODY).source).toBe(heal(BODY, { final: true }).source);
  });

  it("holds for the text after a streaming range", () => {
    const text = `${FREE}= Title\n\n${BODY}`;
    const range = { from: FREE.length, to: FREE.length + 7 };
    expect(heal(text, { streamingRange: range }).source).toContain("justify: true");
  });
});
