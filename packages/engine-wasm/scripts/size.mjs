// Wasm size budget (PLAN.md §11.6): brotli -q 11 of dist/engine_bg.wasm, as in the Phase 0 measurements.
// 6.38 MB for HTML + SVG + PDF (#18 added PDF, +0.34 MB), the DOCX model (#131–#134), HTML's shared glyph outlines
// (src/glyphs.rs) and the DOCX export's font subsets (src/subset.rs, ~14 KB; 6.334 MB locally with them) until #26 trims
// Typst's bundled data. Brotli's output moves by several KB with any change (CI's build,
// whose paths differ, came out over 6.31 MB, a local one at 6.302 MB; later over 6.32 MB, a local one at 6.310 MB: CI comes out 10 KB or more over a local build).
// 6.36 MB until designed pages (src/layout.rs, src/fixed.rs, src/statics.rs: 33 KB), 6.359 MB locally, over it in CI.
import { readFileSync } from "node:fs";
import { brotliCompressSync, constants } from "node:zlib";

const BUDGET_BR = 6_380_000;
const wasm = readFileSync(new URL("../dist/engine_bg.wasm", import.meta.url));
const br = brotliCompressSync(wasm, {
  params: {
    [constants.BROTLI_PARAM_QUALITY]: 11,
    // The brotli CLI's default window, which the Phase 0 numbers used (Node's default is 22).
    [constants.BROTLI_PARAM_LGWIN]: 24,
    [constants.BROTLI_PARAM_SIZE_HINT]: wasm.length,
  },
}).length;
const mb = (n) => `${(n / 1e6).toFixed(2)} MB`;
console.log(`@typstream/engine-wasm: ${mb(wasm.length)} wasm, ${mb(br)} brotli (budget ${mb(BUDGET_BR)})`);
process.exitCode = br <= BUDGET_BR ? 0 : 1;
