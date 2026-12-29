// Designed pages: layout checks in validate(), pages as PNG, fixLoop's review, and a free layout's DOCX.
import { strFromU8, unzipSync } from "fflate";
import { afterAll, describe, expect, it } from "vitest";
import { createEngine, type FixRequest, fixLoop, render, validate } from "../src";

const engine = createEngine({ workers: 2 });
afterAll(() => engine.close());

const PAGE = "// layout: free\n#set page(width: 200pt, height: 200pt, margin: 10pt)\n";
const COLLIDES = `${PAGE}Hello world there\n#place(top + left)[Another title here]`;
const FIXED = `${PAGE}Hello world there\n\nAnother title here`;

describe("layout checks", () => {
  it("are warnings with a place in the source, when asked for", async () => {
    expect((await validate(COLLIDES, { engine })).diagnostics).toEqual([]);
    const { ok, diagnostics } = await validate(COLLIDES, { engine, layout: true, preamble: "#let x = 1" });
    expect(ok).toBe(true);
    expect(diagnostics.map((d) => [d.code, d.severity, d.source])).toEqual([
      ["layout/overlap", "warning", "typstream"],
    ]);
    const span = diagnostics[0]?.span;
    expect(span && COLLIDES.slice(span.from, span.to)).toBe("Another title here");
  });
});

describe("png", () => {
  it("renders pages up to a number, at a size", async () => {
    const r = await render("One #pagebreak() Two", "png", { engine, png: { maxSide: 300, maxPages: 1 } });
    expect(r.ok && r.data.length).toBe(1);
    expect(r.ok && r.pageCount).toBe(2);
    expect(r.ok && [...(r.data[0] as Uint8Array).slice(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
  });
});

describe("fixLoop review", () => {
  it("shows the model its page once, with what the checks found, and keeps the better one", async () => {
    const seen: FixRequest[] = [];
    const result = await fixLoop({
      source: COLLIDES,
      engine,
      review: { brief: "A small poster" },
      generate: (request) => {
        seen.push(request);
        return `\`\`\`typst\n${FIXED}\n\`\`\``;
      },
    });
    expect(seen).toHaveLength(1);
    expect(seen[0]?.pages).toHaveLength(1);
    expect(seen[0]?.prompt).toContain("A small poster");
    expect(seen[0]?.prompt).toContain("layout/overlap");
    expect(result.ok).toBe(true);
    expect(result.source.trim()).toBe(FIXED);
    expect(result.diagnostics).toEqual([]);
  });

  it("repairs errors first, looks after, and never returns a worse page", async () => {
    const kinds: string[] = [];
    const result = await fixLoop({
      source: `${PAGE}#nope`,
      engine,
      review: true,
      generate: ({ pages }) => {
        kinds.push(pages ? "look" : "repair");
        return pages ? `${PAGE}#broken` : FIXED;
      },
    });
    // The look broke it: one more repair is asked for, which gives the good page again.
    expect(kinds).toEqual(["repair", "look", "repair"]);
    expect(result.source.trim()).toBe(FIXED);
  });

  it("keeps the page it made after looking, whatever style warnings it has", async () => {
    const better = `${FIXED}\n\n**Bold as Markdown**`;
    const result = await fixLoop({ source: FIXED, engine, review: true, generate: () => better });
    expect(result.source).toBe(better);
    const worse = await fixLoop({ source: FIXED, engine, review: true, generate: () => COLLIDES });
    expect(worse.source).toBe(FIXED);
  });

  it("doesn't look unless asked", async () => {
    const result = await fixLoop({ source: COLLIDES, engine, generate: () => expect.unreachable() });
    expect(result.attempts).toHaveLength(1);
  });
});

describe("a reply with prose around the document", () => {
  const reply = async (text: string): Promise<string> =>
    (await fixLoop({ source: "#nope", engine, maxRounds: 1, generate: () => text })).source;
  const DOC = "#set page(height: 90pt)\n= Title\n\n```python\nprint(1)\n```\n\nThe end.";

  it("is the fence's contents, raw blocks and all", async () => {
    expect(await reply(`I fixed the header:\n\n- **Header:** bigger\n\n\`\`\`typst\n${DOC}\n\`\`\``)).toBe(DOC);
    expect(await reply(`\`\`\`typst\n${DOC}\n\`\`\`\n\n## Notes\nThe names are invented.`)).toBe(DOC);
    expect(await reply(`Here it is.\n\`\`\`typ\r\n= Cut off\r\nAnd then`)).toBe("= Cut off\r\nAnd then");
  });

  it("is taken from the first source too", async () => {
    const source = `Here is your page:\n\`\`\`typst\n${DOC}\n\`\`\``;
    const result = await fixLoop({ source, engine, generate: () => expect.unreachable() });
    expect(result.source).toBe(DOC);
  });

  it("is the whole reply when the fence is part of the document", async () => {
    const lesson = "= Typst for beginners\nWrite this:\n```typst\n#set page(fill: red)\n```\nand compile it.";
    expect(await reply(lesson)).toBe(lesson);
  });
});

describe("the review prompt", () => {
  it("says how many pages there are, and how many are shown", async () => {
    let prompt = "";
    const source = "One #pagebreak() Two #pagebreak() Three";
    await fixLoop({
      source,
      engine,
      review: { maxPages: 2 },
      generate: (r) => {
        prompt = r.prompt;
        return r.source;
      },
    });
    expect(prompt).toContain("3 pages, the first 2 shown");
  });
});

describe("free layout", () => {
  it("is laid out as Typst does, without the layout profile", async () => {
    const body = `#set page(width: 200pt, height: auto)\n#set par(justify: true, leading: 0.3em)\n${"Words that fill the lines of a paragraph. ".repeat(6)}`;
    const height = async (source: string) => {
      const r = await render(source, "svg", { engine });
      return Number(/height="([\d.]+)pt"/.exec((r.ok && r.data[0]) || "")?.[1]);
    };
    expect(await height(`// layout: free\n${body}`)).toBeLessThan(0.85 * (await height(body)));
  });

  it("is a DOCX of positioned text boxes, its text editable", async () => {
    const r = await render(`${PAGE}#place(dx: 40pt, dy: 50pt)[Placed words]`, "docx", { engine });
    if (!r.ok) throw new Error("no DOCX");
    const files = unzipSync(r.data);
    const xml = strFromU8(files["word/document.xml"] as Uint8Array);
    expect(xml).toContain("<wps:txbx>");
    expect(xml).toContain("Placed words");
    expect(xml).toContain(`<wp:posOffset>${50 * 12700}</wp:posOffset>`);
    expect(strFromU8(files["word/settings.xml"] as Uint8Array)).toContain('w:val="14"');
  });
});
