// Bundle size budgets (PLAN.md §11.6), minified + gzipped ESM, per renderer. @typstream/dom
// counts toward @typstream/react's 15 KB. @typstream/engine is only imported for types;
// @typstream/core's helpers are inlined.
import { gzipSync } from "node:zlib";
import { build } from "esbuild";

const kb = (n) => `${(n / 1024).toFixed(1)} KB`;

const measure = async (label, entry, budget) => {
  const result = await build({
    entryPoints: [entry],
    bundle: true,
    minify: true,
    format: "esm",
    write: false,
    platform: "neutral",
    external: ["@typstream/engine"],
    alias: { "@typstream/core": "../core/src/index.ts" },
  });
  const code = result.outputFiles[0].contents;
  const gz = gzipSync(code, { level: 9 }).length;
  console.log(`${label}: ${kb(code.length)} minified, ${kb(gz)} gzipped (budget ${kb(budget)})`);
  return gz <= budget;
};

const ok = [
  // 9 KB until plugins' stylesheets (#27, 24 bytes) came in after #29 and #63 had left 7 bytes; 9.5 KB until
  // font catalogues' web fonts (`registerLoadedFont`, 0.29 KB) took it to 9.78 KB; 9.8 KB until render islands
  // (#28: the marker's data read before sanitizing, one island per marker identity, their CSS; 0.8 KB); 10.7 KB until
  // the HTML target was laid out on pages as the paged view's (pages.ts: sheets, page breaks, headers and footers,
  // columns, fractional spacing, footnotes, repeated table headers, boxes broken across pages, the baseline
  // correction; the inline-run passes; Typst's fonts; 8.5 KB) made it 19.2 KB; 19.3 KB until page runs (numbering,
  // counter resets, binding), page columns, mixed-size lines, spacings around `v` and the descent borrow (2.8 KB)
  // made it 22.1 KB, and header and footer ids from their HTML and spacings measured around `v` 22.3 KB.
  await measure("@typstream/dom (HTML renderer, incl. its CSS)", "src/html/index.ts", 23.3 * 1024),
  // 4 KB until canvas pages (#14): the painter, the drawing's decoder, the link layer and pixel management, 1.8 KB;
  // 5.6 KB until render islands on pages (#28: the island manager the HTML renderer has too, 0.8 KB, and their layer
  // over each page, its CSS and the covered text hidden, 0.4 KB) made it 6.76 KB; 6.8 KB until SVG images drawn at a
  // whole pixel (paint.ts's drawWhole, Firefox's resampled SVG images; 0.36 KB) made it 7.12 KB.
  await measure("@typstream/dom (paged renderer)", "src/paged/index.ts", 7.2 * 1024),
  await measure("@typstream/dom (standalone HTML export)", "src/export/standalone.ts", 2 * 1024),
];
process.exitCode = ok.every(Boolean) ? 0 : 1;
