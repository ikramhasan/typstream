---
"@typstream/editor-react": minor
"@typstream/editor-core": minor
"@typstream/dom": minor
"@typstream/core": minor
"@typstream/engine": minor
"@typstream/engine-wasm": minor
---

The visual editor's fixed toolbar is laid out as Google Docs' is: Insert, search, undo, redo, print and paint format, the zoom, the paragraph's style (Normal text, Title, Heading 1–6), the font, the font size between − and +, bold, italic, underline, Docs' colour palette, link and image, then alignment, lists, indentation and clear formatting; what doesn't fit goes into a ⋮ menu, the least used first. New: find and replace (Ctrl+F, Ctrl+H) over the text the pages show, paint format (and Ctrl+Alt+C/V), clear formatting (Ctrl+\), print (Ctrl+P), zoom, image upload (`onFilesChange`), the font and size the pages have shown where the source sets none, and Ctrl+Shift+. and , for the size. editor-core adds `setTextStyle`, `findMatches`, `replaceAll`, `formatAt`, `applyFormat`, `clearFormatting` and `PALETTE`, and `EditorView.redraw()`. The page view's fixed pages follow the CSS variable `--typstream-zoom`, and an editor's positions (`PagePositions`) give each glyph its font's size and family.
