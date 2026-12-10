// Spike: writes clipboard HTML for corpus documents, in each variant, to $TMPDIR/typstream-clipboard/<doc>/.
//   node spikes/clipboard/run.mjs [filter…]
// Needs @typstream/node built (pnpm turbo run build --filter=@typstream/docx-check^...).

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { clipboardHtml } from "./html.mjs";

const root = fileURLToPath(new URL("../..", import.meta.url));
// The packages, as docx-check (a workspace member) resolves them.
const require = createRequire(join(root, "tools/docx-check/package.json"));
const load = (name) => import(pathToFileURL(require.resolve(name)).href);
const { eduFiles, eduPreamble } = await load("@typstream/edu");
const { heal } = await load("@typstream/heal");
const { render, renderDocxModel } = await load("@typstream/node");

const DEFAULT = [
  "edu/worksheet-fractions",
  "edu/worksheet-linear-equations",
  "edu/quiz-mcq-chemistry",
  "edu/rubric-science-fair",
  "edu/geometry-shapes-area",
  "edu/math-trigonometry-identities",
  "edu/worksheet-photosynthesis",
];
const docs = process.argv.slice(2).length ? process.argv.slice(2) : DEFAULT;
const out = join(tmpdir(), "typstream-clipboard");

for (const id of docs) {
  const [set, name] = id.split("/");
  const meta = JSON.parse(readFileSync(join(root, "corpus", set, "meta.json"), "utf8"))[name];
  const edu = (meta?.plugins ?? ["edu"]).includes("edu");
  const text = heal(readFileSync(join(root, "corpus", set, `${name}.typ`), "utf8"), { final: true }).source;
  const options = edu ? { preamble: eduPreamble, files: eduFiles } : {};
  const [pdf, docx] = await Promise.all([render(text, "pdf", options), renderDocxModel(text, options, true)]);
  if (!docx.ok || !pdf.ok) {
    console.log(id, "failed", (docx.ok ? pdf : docx).diagnostics.map((d) => d.message).join("; "));
    continue;
  }
  const dir = join(out, id.replace("/", "__"));
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "typst.pdf"), pdf.data);
  writeFileSync(join(dir, "model.json"), JSON.stringify(docx.model, null, 1));
  for (const math of ["omml", "picture", "mathml", "text"]) {
    for (const lists of ["native", "literal"]) {
      const html = clipboardHtml(docx.model, docx.pictures, { math, lists });
      writeFileSync(join(dir, `${math}-${lists}.html`), html);
    }
  }
  const kb = (readFileSync(join(dir, "omml-native.html")).length / 1024).toFixed(0);
  console.log(id, `${kb} KB`, `${docx.model.pictures?.length ?? 0} pictures`, dir);
}
