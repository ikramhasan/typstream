---
"@typstream/core": minor
"@typstream/heal": minor
"@typstream/engine": minor
"@typstream/engine-wasm": minor
"@typstream/docx": minor
"@typstream/node": minor
"@typstream/ai": minor
---

Designed pages: posters, newspapers, covers. A document with the line `// layout: free` among its opening comments is
laid out as Typst does on its own, without the layout profile (core's `isFreeLayout`, the engine's `layoutProfile`), and
heal leaves its leading, justification and corners alone. node: `validate({ layout: true })` reports text printed over
text, hidden, cut off, off the paper, too small or too faint; `render(source, "png")` draws pages as pictures;
`fixLoop({ review })` shows the model its own pages. The DOCX of a free layout is made of text boxes, pictures and
shapes at their places, its text editable. ai: `designPrompt()`.
