# Copy formatted: clipboard HTML from the DOCX model (spike)

> Built since: `@typstream/docx/clipboard` (`writeClipboard`), `export/clipboard`, dom's `copyDocument` and
> `copyToClipboard()` (PLAN's log, 2026-12-10). This folder keeps the spike's writer and its findings; the package's
> writer adds what the paste tests after it found (inline equations as text, one cell padding from the side margins,
> no line height on lines only at least their pitch, a tab as a space).

Can a typstream document be copied and pasted, formatted, into Google Docs, Word and LibreOffice? Those programs read
the clipboard's `text/html`, not Typst, so the document has to become HTML they understand. This spike writes that
HTML from the DOCX export's document model (engine-wasm's `compile_docx_model`), which already has every run's font,
size and colour, tables with their widths, drawings as PNGs and equations as Word math.

```bash
pnpm turbo run build --filter=@typstream/docx-check^...
node spikes/clipboard/run.mjs [set/name…]   # → $TMPDIR/typstream-clipboard/<doc>/
```

`html.mjs` is the writer: inline styles in points (pasting drops stylesheets), `<h1>`–`<h6>` for headings, `<ol>`/`<ul>`
for lists, tables with borders, fills and padding, drawings as `data:` PNGs, equations as Word's own clipboard markup
(OMML in `<!--[if gte msEquation 12]>`, and after it, for other programs, a picture). `run.mjs` writes variants per
document (`omml`, `picture`, `mathml`, `text` equations × `native`, `literal` lists).

The engine change it needs: `compile_docx_model(subset, equation_pictures)` gives every equation run a `picture`
(engine-wasm `src/docx.rs`, `Run::Math`); `@typstream/node`'s internal `renderDocxModel(text, options, true)` asks for
it.

## Findings (2026-12-08)

Pasted with a `paste` event carrying the HTML, as a copy from a browser would, into a new Google Doc (Chrome), and
opened with LibreOffice's HTML import (`soffice --infilter="HTML (StarWriter)"`). Word wasn't tried (no Word here).

**Google Docs** keeps: text with sizes, bold and italic, colours, headings (as Heading 1–6, so they're in its outline),
numbered and bulleted lists, tables with borders, fills and spans, `data:` PNGs at their size, paragraph borders and
`<hr>`. Seven edu documents came out readable and editable, drawings and equations included.

- **Fonts:** only the families in Docs' font menu survive (Georgia, Lora, Merriweather, Spectral, EB Garamond, Times
  New Roman, Courier New, Roboto Mono, …); any other (Libertinus Serif, Crimson Pro, Source Serif 4, Noto Serif, PT
  Serif, Cambria, Tinos) becomes Arial. A stack works: Docs takes the first family it knows, `serif` as Times New
  Roman. So the writer names the font and a fallback: `'Libertinus Serif', 'Times New Roman', serif`.
- **MathML is flattened to its text** (½ becomes "12", a fraction "ab+cd=ad+cbbd"), as in LibreOffice. Equations
  need pictures; with them, every equation in the seven documents showed. Docs ignores `vertical-align` on images, so
  an inline equation's picture sits on the baseline (a fraction a little high).
- **Spaces at a paragraph's end are dropped**, underlined or not, so a blank ending a line vanished. A word joiner
  (U+2060) after them keeps it (as would U+200B or U+FEFF).
- **A `<li>` whose content starts with a `<p>`** gets an empty first line inside a table cell. The item's text goes
  in the `<li>`.
- **Tables have one cell padding** in Docs: the model's per-cell margins (which set row heights in the DOCX) made the
  rubric's rows twice as tall, and its checkbox column too narrow. Nested tables ignore their width (the geometry
  worksheet's boxes are as wide as their text).
- Tabs to a right tab stop (a rubric section's "weight × 3") lose their alignment: pasted HTML can't set tab stops.
- A numbered display equation's number is drawn twice: the equation's picture includes it.

**LibreOffice** (its HTML import, which a paste uses) keeps text, headings, lists, rules and tables. MathML is
flattened as in Docs. A grid of boxed cells (geometry) is laid out with its right column lower; row heights grow.

## What it would take

- engine-wasm: `equation_pictures` as an option (each equation's picture without its number); the cost is a PNG per
  equation (the trigonometry document: 42 pictures, 310 KB of HTML).
- `@typstream/docx`: the writer (`writeClipboardHtml(model, pictures)`), with the fixes above: font fallbacks, word
  joiners after blanks, uniform cell padding (the rest as paragraph spacing), nested tables at 100%.
- engine: an `export/clipboard` request like `export/docx`; dom: `copyDocument()` writing `text/html`, `text/plain`
  and `text/x-typst` in one `ClipboardItem` (promises, for Safari).
- Word: still to check by hand (`copy.html` in the output folder has a button per document and variant): whether it
  reads the OMML (editable equations) and the font stack.
