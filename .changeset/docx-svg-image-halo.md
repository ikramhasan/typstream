---
"@typstream/engine-wasm": patch
---

An SVG image in a DOCX export's picture is drawn as Typst draws it. A chart's value labels with a white halo (ECharts'
`label`, `paint-order="stroke"`) were white on white in LibreOffice, which paints a stroke over the fill whatever
`paint-order` says, and the chart's other text was set in LibreOffice's fonts. The picture's SVG now writes each SVG
image back from the tree Typst parsed: its text as glyph paths in Typst's fonts, its style sheet applied, and a path
painted stroke first as two paths, the stroke under the fill.
