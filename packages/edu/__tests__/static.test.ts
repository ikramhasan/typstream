// edu's documents as static HTML for a page's server render (@typstream/node's renderStaticHtml, as an app's server
// calls it): every catalogue entry, template and example comes out as safe HTML with its text, and a student's copy
// holds no answer, in the HTML or in the text and description a page puts in its <meta> tags.
import { staticHtmlProblems } from "@typstream/corpus/safe-html";
import { htmlCompat } from "@typstream/html-compat";
import { createEngine, renderStaticHtml } from "@typstream/node";
import { afterAll, describe, expect, it } from "vitest";
import { edu, eduCatalogue, eduExamples, eduTemplates } from "../src/index";

const engine = createEngine({ workers: 3 });
afterAll(() => engine.close());
const plugins = [htmlCompat, edu];

/** A body for template examples, so they have questions and points to count. */
const BODY = "\n= Part A\n\n#question(points: 2)[What is $2 + 2$? #blank(answer: [4])]\n";

const documents: [string, string][] = [
  ...eduCatalogue.map((d): [string, string] => [
    `catalogue: ${d.name}`,
    (d.example ?? "") + (d.example?.startsWith("#show:") ? BODY : ""),
  ]),
  ...eduTemplates.map((t): [string, string] => [`template spec: ${t.name}`, t.preamble + BODY]),
  ...eduExamples.map((e): [string, string] => [`example: ${e.title}`, e.output]),
];

describe("static HTML", () => {
  it.each(documents)("%s: safe HTML with its text, answers hidden and shown", async (name, source) => {
    for (const inputs of [{}, { showAnswers: "true" }] as Record<string, string>[]) {
      const r = await renderStaticHtml(source, { engine, plugins, inputs });
      if (!r.ok) throw new Error(r.diagnostics.map((d) => d.message).join("; "));
      expect(staticHtmlProblems(r.html)).toEqual([]);
      // A student's copy of `answer` alone is empty, and `answer-key()` alone has no answers to list.
      if (inputs.showAnswers && name !== "catalogue: answer-key") expect(r.text.trim()).not.toBe("");
    }
  });

  it("holds no answer in a student's copy, and every answer in a teacher's", async () => {
    const source = [
      "= Quiz",
      "#question(points: 1)[Fill in: #blank(answer: [Zanzibar])]",
      "#question(points: 2)[Explain. #answer-lines(count: 2, answer: [Quixotic reasons])]",
      "#question[A proof. #answer[Wobbly solution]]",
      "#question[Pick one. #mcq([Kumquat], [Persimmon], answer: 2)]",
      "#answer-key()",
    ].join("\n\n");
    const hidden = await renderStaticHtml(source, { engine, plugins });
    const shown = await renderStaticHtml(source, { engine, plugins, inputs: { showAnswers: "true" } });
    if (!hidden.ok || !shown.ok) throw new Error("didn't compile");
    for (const word of ["Zanzibar", "Quixotic", "Wobbly", "Answer key"]) {
      expect(hidden.html).not.toContain(word);
      expect(hidden.text).not.toContain(word);
      expect(hidden.description).not.toContain(word);
      expect(shown.text).toContain(word);
    }
    expect(hidden.text).toContain("Persimmon");
    expect(hidden.title).toBe("Quiz");
  });
});
