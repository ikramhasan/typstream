// Mermaid diagrams in static HTML (@typstream/node's renderStaticHtml, as an app's server renders a document): the
// generator runs on the server as it does in the worker, and a diagram comes out as a picture whose alternative text
// is its labels, so a crawler reads what it says.
import { readdirSync, readFileSync } from "node:fs";
import { staticHtmlProblems } from "@typstream/corpus/safe-html";
import { htmlCompat } from "@typstream/html-compat";
import { createEngine, renderStaticHtml } from "@typstream/node";
import { afterAll, describe, expect, it } from "vitest";
import { mermaid } from "../src/index";

const engine = createEngine({ workers: 2 });
afterAll(() => engine.close());
const plugins = [htmlCompat, mermaid];
const examples = new URL("../examples/", import.meta.url);

describe("static HTML", () => {
  it("draws a diagram on the server, its labels its alternative text", async () => {
    const r = await renderStaticHtml("= Flow\n\n```mermaid\ngraph TD\n  A[Start here] --> B[Finish line]\n```\n", {
      engine,
      plugins,
    });
    if (!r.ok) throw new Error(r.diagnostics.map((d) => d.message).join("; "));
    expect(staticHtmlProblems(r.html)).toEqual([]);
    expect(r.html).toMatch(/<img src="data:image\/png;base64,[^"]+"[^>]* alt="[^"]*Start here[^"]*Finish line[^"]*">/);
    expect(r.text).toContain("Start here");
  });

  it.each(readdirSync(examples).filter((f) => f.endsWith(".typ")))("%s: safe HTML", async (file) => {
    const r = await renderStaticHtml(readFileSync(new URL(file, examples), "utf8"), { engine, plugins });
    if (!r.ok) throw new Error(r.diagnostics.map((d) => d.message).join("; "));
    expect(staticHtmlProblems(r.html)).toEqual([]);
    expect(r.html).toContain("<img");
  });
});
