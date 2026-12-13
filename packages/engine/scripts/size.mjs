// Bundle size budgets (PLAN.md §11.6), minified + gzipped ESM:
// - the main-thread part of the engine. @typstream/heal has its own budget and
//   is left out; @typstream/core's helpers are inlined.
// - the worker's JS: the server, core's helpers and engine-wasm's glue. The
//   wasm and the fonts are separate files with their own budgets.
// - `@typstream/engine/websocket`: what an app adds to the main thread to
//   compile on a server (core's wire format included), not in the first budget.
// - `@typstream/engine/images`: `fetchImages`, what an app adds to show images
//   from the web, not in the first budget either.
// - `@typstream/engine/prefetch`: `prefetchEngine`, what an app adds to download
//   the engine early. Most of it is engine-wasm's font list, which esbuild keeps
//   whole (it can't drop `new URL(…, import.meta.url)`); `typstream` has it in its
//   main bundle anyway, and `@typstream/react` imports this entry only when used.
// - the DOCX writer (`@typstream/docx`, fflate included), which the worker
//   loads with `import()` on the first DOCX export: a chunk of its own in an
//   app's bundle, not in the worker's budget.
// - the clipboard writer (`@typstream/docx/clipboard`), which the worker loads
//   with `import()` on the first copy, the same way. Sharing its flow with static
//   HTML (`renderStaticHtml`), with escaped font names and hex-only colours, made
//   it 5.84 KB, over 5.8.
import { gzipSync } from "node:zlib";
import { build } from "esbuild";

const kb = (n) => `${(n / 1024).toFixed(1)} KB`;

const measure = async (label, entry, budget, external) => {
  const result = await build({
    entryPoints: [entry],
    bundle: true,
    minify: true,
    format: "esm",
    write: false,
    platform: "neutral",
    external,
    alias: { "@typstream/core": "../core/src/index.ts" },
  });
  const code = result.outputFiles[0].contents;
  const gz = gzipSync(code, { level: 9 }).length;
  console.log(`${label}: ${kb(code.length)} minified, ${kb(gz)} gzipped (budget ${kb(budget)})`);
  return gz <= budget;
};

// 8 KB until plugins (#27) moved their facet merging here from @typstream/dom and resolved them
// (dependencies, duplicates) once for every package: 0.7 KB, when #29's limits had left it at 7.5.
// 8.5 KB until documents found the images they name and asked `resolveImage` for them: 0.85 KB,
// when Trusted Types (#70) had left it at 8.45. 9.5 KB until canvas pages' `pageFormat` and `setPageFormat()`
// (#14, 44 bytes) came in after render islands (#28) had left it 4 bytes under. 9.6 KB until `engine.preload()`
// (its warm-up documents and sample, 0.37 KB) made it 9.97 KB; the rest is room for CI's Node 24 zlib.
// 10.2 KB until the editor's positions (#36: `positions`, `setPositions()`, `artifactInput` and their mapping
// through healing, 0.15 KB, and the glyphs' sizes and fonts) met it: 10.35 KB.
const MAIN_THREAD = 10.5 * 1024;

const ok = [
  await measure("@typstream/engine (main thread)", "src/index.ts", MAIN_THREAD, ["@typstream/heal"]),
  await measure("@typstream/engine (worker JS, excl. wasm and fonts)", "src/worker.ts", 40 * 1024, ["@typstream/docx"]),
  // 12.5 KB until #135 underlined blanks in their line's colour and kept a trailing one underlined (44 bytes over);
  // 12.6 KB until drawings became inline pictures where they can, for Google Docs (#149, 107 bytes over); 12.8 KB until
  // #118's last ink fixes raised blanks to their stroke, anchored lowered pictures to their line and made a cell's room
  // before a moved block breakable (14 bytes over); 13.4 KB until cells' margins moved into indents and neighbours'
  // margins, rows' heights and spacers before tables, for Apple's Pages (0.66 KB in CI's Node 24, whose zlib makes
  // this 0.16 KB larger than Node 25's); 14.1 KB until blanks became natural-width spaces and empty lines got a line
  // to type on, right to left after right-to-left text (0.27 KB: 14.33 KB in Node 26). 14.4 KB until page numbers
  // became complex fields, whose runs keep their colour and size in LibreOffice, the page count's in digits, and a
  // background's band was drawn behind the text (0.12 KB: 14.5 KB in Node 24 and 26).
  await measure("@typstream/docx (loaded on a DOCX export)", "../docx/src/index.ts", 14.6 * 1024, []),
  // 5.5 KB until #186's review (lists numbered on after nested blocks, link schemes, signs, sans families by name)
  // made it 5.54 KB.
  await measure("@typstream/docx/clipboard (loaded on a copy)", "../docx/src/clipboard.ts", 5.9 * 1024, []),
  await measure("@typstream/engine/websocket", "src/websocket.ts", 1.5 * 1024, []),
  await measure("@typstream/engine/images", "src/images.ts", 1.5 * 1024, []),
  await measure("@typstream/engine/prefetch", "src/prefetch.ts", 3 * 1024, []),
];
process.exitCode = ok.every(Boolean) ? 0 : 1;
