---
"@typstream/core": minor
"@typstream/engine": minor
"@typstream/engine-wasm": minor
"@typstream/docx": minor
"@typstream/node": minor
"@typstream/dom": minor
"@typstream/react": minor
"typstream": minor
---

DOCX exports can embed their fonts as subsets of the glyphs the document uses: `exportDocx({ fonts: "subset" })`, `render(source, "docx", { fonts: "subset" })` in `@typstream/node`, `ExportParams.fonts` in the protocol (`DocxFonts`). A two-page brief in Liberation Sans goes from 472 KB to 107 KB, a worksheet from 1.3 MB to 140 KB. A subset keeps every glyph id where it was and the tables Word shapes text and lays equations out with (`GSUB`, `GPOS`, `GDEF`, `MATH`), with Basic Latin and Latin-1 always in it; a character typed later that it lacks shows in a fallback font. Whole fonts stay the default (`fonts: "full"`), so text typed into the file keeps its font. engine-wasm's `compile_docx_model` takes `subsetFonts`; dom's `TypstreamDocxExportOptions` is what `exportDocx` takes in dom, React and typstream.
