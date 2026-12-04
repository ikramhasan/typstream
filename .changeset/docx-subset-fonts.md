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

DOCX exports embed their fonts as subsets of the glyphs the document uses, not whole files: a two-page brief in Liberation Sans went from 472 KB to 107 KB, a worksheet from 1.3 MB to 140 KB. A subset keeps every glyph id where it was and the tables Word shapes text and lays equations out with (`GSUB`, `GPOS`, `GDEF`, `MATH`), with Basic Latin and Latin-1 always in it, so text typed into the file later mostly keeps its font; a character the subset lacks shows in a fallback font. `exportDocx({ fonts: "full" })` (and `render(source, "docx", { fonts: "full" })` in `@typstream/node`, `ExportParams.fonts` in the protocol) embeds them whole, as before. engine-wasm's `compile_docx_model` takes `fullFonts`; dom's `TypstreamDocxExportOptions` is what `exportDocx` takes in dom, React and typstream.
