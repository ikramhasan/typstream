// renderStaticHtml: documents as static HTML for a page's server render, and the plugins every one-shot call takes.
// Every corpus document, hostile ones included, must come out as HTML a browser reads as nothing but typstream's own
// tags (corpus/src/safe-html.ts), where Typst's HTML export would pass their scripts through.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { definePlugin } from "@typstream/core";
import { CORPUS_ROOT, loadCorpus } from "@typstream/corpus";
import { staticHtmlProblems } from "@typstream/corpus/safe-html";
import { universe } from "@typstream/universe";
import { afterAll, describe, expect, it } from "vitest";
import { createEngine, render, renderStaticHtml, validate } from "../src";

const engine = createEngine({ workers: 3 });
afterAll(() => engine.close());

/** Files corpus documents read, by the path they use. */
const corpusFiles = {
  "assets/climate-refs.yml": readFileSync(join(CORPUS_ROOT, "edu/assets/climate-refs.yml")),
  "assets/school-crest.svg": readFileSync(join(CORPUS_ROOT, "edu/assets/school-crest.svg")),
};

const ok = async (source: string, options: Parameters<typeof renderStaticHtml>[1] = {}) => {
  const r = await renderStaticHtml(source, { engine, ...options });
  if (!r.ok) throw new Error(r.diagnostics.map((d) => d.message).join("; "));
  return r;
};

describe("renderStaticHtml: the corpus", () => {
  const corpus = loadCorpus();

  for (const entry of corpus.filter((e) => (e.meta.expect ?? "ok") === "ok")) {
    it(`${entry.id} is safe HTML with the document's text`, async () => {
      // A megabyte of Typst lays out into its model in about ten seconds.
      const timeoutMs = entry.meta.category === "large" ? 60_000 : undefined;
      const r = await ok(entry.source, { files: corpusFiles, ...(timeoutMs ? { timeoutMs } : {}) });
      expect(staticHtmlProblems(r.html)).toEqual([]);
      if (entry.set === "edu") expect(r.text.length).toBeGreaterThan(50);
    }, 90_000);
  }

  it("keeps markup a document writes as text, as text", async () => {
    const source = readFileSync(join(CORPUS_ROOT, "adversarial/hostile-markup-text.typ"), "utf8");
    const r = await ok(source);
    expect(staticHtmlProblems(r.html)).toEqual([]);
    expect(r.html).toContain("&lt;script&gt;window.typstreamPwned");
    expect(r.text).toContain("<script>window.typstreamPwned");
  });

  for (const entry of corpus.filter((e) => e.meta.expect && e.meta.expect !== "ok")) {
    it(`${entry.id} fails without throwing or hanging`, async () => {
      const r = await renderStaticHtml(entry.source, { engine, timeoutMs: 2_000 });
      expect(r.ok).toBe(false);
      expect(r.diagnostics.some((d) => d.severity === "error")).toBe(true);
    });
  }

  it("keeps what Typst's HTML export passes through out of the page", async () => {
    const source = readFileSync(join(CORPUS_ROOT, "adversarial/hostile-html-elements.typ"), "utf8");
    // Why static HTML isn't Typst's HTML export: that writes the document's `html.elem`s as they are.
    const typst = await render(source, "html", { engine });
    expect(typst.ok && typst.data).toContain("<script");
    const r = await ok(source);
    expect(r.html).not.toMatch(/<script|<iframe|<form|<meta|<base|<style|<link|\son\w+=/i);
    expect(staticHtmlProblems(r.html)).toEqual([]);
  });
});

describe("renderStaticHtml", () => {
  it("writes headings, lists, tables, links and MathML from the laid-out pages", async () => {
    const r = await ok(
      [
        "= Fractions",
        'A *bold* start, then #link("https://example.com/?a=1&b=2")[a link] and #link("javascript:alert(1)")[another].',
        "+ one",
        "+ two",
        "#table(columns: 2, [x], [y])",
        "$ x^2 + 1/2 $",
      ].join("\n\n"),
    );
    expect(staticHtmlProblems(r.html)).toEqual([]);
    expect(r.html).toMatch(/<h1 [^>]*>.*Fractions/);
    expect(r.html).toMatch(/<ol [^>]*>.*one.*two.*<\/ol>/s);
    expect(r.html).toMatch(/<table [^>]*>.*>x<.*>y</s);
    expect(r.html).toContain('<a href="https://example.com/?a=1&amp;b=2">');
    // The script link keeps its text, not its URL.
    expect(r.html).not.toContain("javascript:");
    expect(r.text).toContain("another");
    expect(r.html).toMatch(
      /<math display="block"[^>]*><msup><mrow><mi>x<\/mi><\/mrow><mrow><mn>2<\/mn><\/mrow><\/msup>/,
    );
    expect(r.html).toContain("<mfrac>");
    expect(r.title).toBe("Fractions");
    expect(r.description).toMatch(/^A bold start, then a link and another\. one two x y/);
  });

  it("heals the document first, as <Typstream> does, unless asked not to", async () => {
    const source = "```typst\n= Notes\nSome **bold** text.\n```";
    const healed = await ok(source);
    expect(healed.source).toBe("= Notes\nSome *bold* text.");
    expect(healed.html).toMatch(/font-weight:700[^>]*>bold</);
    expect(healed.title).toBe("Notes");
    const raw = await ok("Some **bold** text.", { heal: false });
    expect(raw.source).toBe("Some **bold** text.");
    expect(raw.html).not.toMatch(/font-weight:700[^>]*>bold</);
  });

  it("compiles with inputs: answers stay hidden unless they are shown", async () => {
    const answers = definePlugin({
      key: "test/answers",
      engine: {
        preamble: '#let answer(body) = if sys.inputs.at("showAnswers", default: "false") == "true" [Answer: #body]',
      },
    });
    const source = "What is 2 + 2? #answer[four]";
    const hidden = await ok(source, { plugins: [answers] });
    expect(hidden.text).not.toContain("four");
    expect(hidden.html).not.toContain("four");
    const shown = await ok(source, { plugins: [answers], inputs: { showAnswers: "true" } });
    expect(shown.text).toContain("Answer: four");
  });

  it("puts pictures inline, leaves them out, or asks for their URL once each", async () => {
    const source =
      '#import "@preview/cetz:0.5.3"\n= Drawn\n#cetz.canvas({ import cetz.draw: *; circle((0, 0)); content((0, 0))[Hello circle] })';
    const inline = await ok(source, { plugins: [universe] });
    expect(staticHtmlProblems(inline.html)).toEqual([]);
    // The text drawn in the picture is its alternative, and part of the text.
    expect(inline.html).toMatch(/<img src="data:image\/png;base64,[^"]+"[^>]* alt="Hello circle">/);
    expect(inline.text).toContain("Hello circle");

    const omitted = await ok(source, { plugins: [universe], pictures: "omit" });
    expect(omitted.html).not.toContain("<img");

    const asked: number[] = [];
    const hosted = await ok(source, {
      plugins: [universe],
      pictures: async (p) => {
        asked.push(p.index);
        expect(p.png.length).toBeGreaterThan(0);
        expect(p.svg).toContain("<svg");
        expect(p.alt).toBe("Hello circle");
        return `https://cdn.example/${p.index}.png?v="1"&x=<y>`;
      },
    });
    expect(asked).toEqual([0]);
    expect(hosted.html).toContain('src="https://cdn.example/0.png?v=&quot;1&quot;&amp;x=&lt;y&gt;"');
    expect(staticHtmlProblems(hosted.html, { src: (s) => s.startsWith("https://cdn.example/") })).toEqual([]);
    const dropped = await ok(source, { plugins: [universe], pictures: () => null });
    expect(dropped.html).not.toContain("<img");
  });

  it("returns errors for a document that doesn't compile", async () => {
    const r = await renderStaticHtml("#let x = (\n= Broken", { engine });
    expect(r.ok).toBe(false);
    expect(r.diagnostics.map((d) => d.message)).toContain("unclosed delimiter");
  });

  it("has no title or description where the document has none", async () => {
    const r = await ok("#v(2em)");
    expect(r).toMatchObject({ title: null, description: "" });
  });

  it("takes the title from larger text before the first heading, and cuts the description at a word", async () => {
    const words = "word ".repeat(80).trim();
    const r = await ok(`#text(20pt)[*Physics: Motion*]\n\nTest · 50 marks\n\n= Question 1\n\n${words}`);
    expect(r.title).toBe("Physics: Motion");
    expect(r.description.startsWith("Test · 50 marks word word")).toBe(true);
    expect(r.description.length).toBeLessThanOrEqual(160);
    expect(r.description.endsWith("word…")).toBe(true);
  });
});

describe("plugins on the server", () => {
  const library = definePlugin({
    key: "test/library",
    engine: {
      files: { "lib.typ": '#let shout(body) = upper(body)\n#let mark = "plugin"' },
      preamble: '#import "/lib.typ": shout, mark',
    },
  });

  it("applies preambles before the call's own and files under the call's", async () => {
    const own = await ok("#shout[hi] #mark #extra", { plugins: [library], preamble: '#let extra = mark + "!"' });
    expect(own.text).toBe("HI plugin plugin!");
    // The call's file at the same path replaces the plugin's.
    const replaced = await ok("#shout[hi] #mark", {
      plugins: [library],
      files: { "lib.typ": '#let shout(body) = lower(body)\n#let mark = "mine"' },
    });
    expect(replaced.text).toBe("hi mine");
  });

  it("loads the packages plugins allow, and says why others don't load", async () => {
    const allowed = await validate('#import "@preview/cetz:0.5.3"\n#cetz.canvas({})', { engine, plugins: [universe] });
    expect(allowed.diagnostics.filter((d) => d.severity === "error")).toEqual([]);

    const denied = await validate('#import "@preview/nope:1.0.0"\nText', { engine, plugins: [universe] });
    expect(denied.ok).toBe(false);
    const [error] = denied.diagnostics.filter((d) => d.severity === "error");
    expect(error?.message).toBe("package @preview/nope:1.0.0 is not allowed");
    expect(error?.hints.join()).toContain("@preview/cetz:0.5.3");

    const without = await validate('#import "@preview/cetz:0.5.3"\nText', { engine });
    expect(without.ok).toBe(false);

    const substituted = await validate('#import "@preview/cetz:0.5.0"\n#cetz.canvas({})', {
      engine,
      plugins: [universe],
    });
    expect(substituted.diagnostics.map((d) => d.message)).toContain(
      "package @preview/cetz:0.5.0 isn't available here; using @preview/cetz:0.5.3",
    );
  });

  it("runs the plugins' file generators on the document, and reports one that fails", async () => {
    const generated = definePlugin({
      key: "test/generated",
      engine: {
        generatorModules: [new URL("./fixtures/generator.mjs", import.meta.url).href],
        preamble: '#import "/generated.typ": generated',
      },
    });
    const r = await ok("#generated", { plugins: [generated] });
    expect(r.text).toMatch(/^made from \d+ characters$/);
    const failed = await validate("#generated FAIL", { engine, plugins: [generated] });
    expect(failed.ok).toBe(true);
    expect(failed.diagnostics.map((d) => d.message)).toContain('the file generator "failing" failed: asked to fail');
  });

  it("says font catalogues aren't loaded on the server", async () => {
    const fonts = definePlugin({
      key: "test/fonts",
      engine: { fontCatalogues: [{ index: "https://fonts.example/index.json" }] },
    });
    const r = await validate('#set text(font: "Lora")\nText', { engine, plugins: [fonts] });
    const warning = r.diagnostics.find((d) => d.message.startsWith("unknown font family"));
    expect(warning?.hints.join()).toContain("doesn't load font catalogues");
  });

  it("lints with the plugins' heal settings", async () => {
    const quiet = definePlugin({ key: "test/quiet", heal: { lint: { "markdown-bold": "off" } } });
    const loud = await validate("Some **bold**.", { engine });
    expect(loud.diagnostics.map((d) => d.code)).toContain("markdown-bold");
    const r = await validate("Some **bold**.", { engine, plugins: [quiet] });
    expect(r.diagnostics.map((d) => d.code)).not.toContain("markdown-bold");
  });

  it("rejects a plugin list missing a dependency, as the browser's engine does", async () => {
    const needy = definePlugin({ key: "test/needy", dependencies: ["test/absent"] });
    await expect(validate("Text", { engine, plugins: [needy] })).rejects.toThrow(/depends on "test\/absent"/);
  });
});

describe("staticHtmlProblems", () => {
  it("finds what static HTML must never hold", () => {
    expect(staticHtmlProblems('<p style="color:#000">fine <a href="https://x">x</a></p>')).toEqual([]);
    for (const bad of [
      "<script>alert(1)</script>",
      '<img src="x" onerror="alert(1)">',
      '<a href="javascript:alert(1)">x</a>',
      '<p style="background:url(https://t.example/p.png)">x</p>',
      "<!-- comment -->",
      '<p class="page">x</p>',
      "<svg><circle/></svg>",
      "<iframe></iframe>",
    ])
      expect(staticHtmlProblems(bad), bad).not.toEqual([]);
  });
});
