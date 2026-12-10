// Clipboard exports through the engine: the server compiles the DOCX model with a picture of every equation, and
// @typstream/docx/clipboard writes its HTML and text.

import { afterAll, describe, expect, it } from "vitest";
import { createEngine } from "../src/engine";
import { inProcess } from "../src/server/serve";
import { nodeEngineWasm } from "./support/engine-wasm";

const engine = createEngine({ spawn: inProcess(() => nodeEngineWasm()), spare: false });
afterAll(() => engine.dispose());

describe("exportClipboard", () => {
  it("writes HTML a paste keeps the formatting of, and the document's text", async () => {
    const text = [
      '#set math.equation(numbering: "(1)")',
      "= Fractions",
      "Add *both* parts of $1/2$.",
      "+ First",
      "+ Second",
      "#table(columns: 2, [a], [b])",
      "$ x + y = z $",
      '#if sys.inputs.at("answers", default: "") == "true" [The key.]',
    ].join("\n\n");
    const doc = engine.open({ target: "paged", text });
    doc.finish();
    const before = await doc.exportPdf();
    const { html, text: plain } = await doc.exportClipboard({ inputs: { answers: "true" } });
    // The export's compile leaves the pages as they were.
    expect(await doc.exportPdf()).toEqual(before);
    doc.dispose();

    expect(html).toMatch(/^<html [^>]*xmlns:m=/);
    expect(html).toMatch(/<h1 [^>]*><span [^>]*>Fractions<\/span><\/h1>/);
    expect(html).toMatch(/<span style="[^"]*font-weight:700[^"]*">both<\/span>/);
    expect(html).toMatch(/<ol start="1" type="1"[^>]*><li [^>]*><span [^>]*>First<\/span><\/li><li /);
    expect(html).toContain("<table ");
    // Both equations as Word's math, each with a picture for other programs: the number isn't in it, but beside it.
    expect(html.match(/<!--\[if gte msEquation 12\]>/g)).toHaveLength(2);
    expect(html.match(/<!\[if !msEquation\]><img src="data:image\/png;base64,[A-Za-z0-9+/]+=*"/g)).toHaveLength(2);
    expect(html.match(/>\(1\)<\/span>/g)).toHaveLength(1);
    expect(plain).toBe("Fractions\nAdd both parts of 1/2.\n1. First\n2. Second\na\tb\n\tx+y=z\t(1)\nThe key.");
  });

  it("rejects a document that doesn't compile", async () => {
    const doc = engine.open({ target: "paged", text: "#nope" });
    doc.finish();
    await expect(doc.exportClipboard()).rejects.toMatchObject({ reason: "diagnostics" });
    doc.dispose();
  });
});
