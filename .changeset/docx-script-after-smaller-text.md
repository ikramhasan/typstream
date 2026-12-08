---
"@typstream/engine-wasm": patch
---

A `super` or `sub` that Typst sets with the font's own superscript or subscript glyphs is a superscript or subscript in
a DOCX export whatever the size of the text before it. A source marker after a smaller label (`#text(8.5pt)[…]
#super[1]` in a key-number tile) or a footnote's marker after smaller words came out in Word and LibreOffice as a
full-size digit on the baseline: the export took a script for one Typst synthesized unless its size equalled the text's
before it. It now decides as Typst does, from the font's `sups` and `subs` glyphs, and a `super(typographic: false)`
stays as Typst drew it.
