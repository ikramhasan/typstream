---
"@typstream/engine-wasm": patch
---

DOCX exports keep a table's rows as tall as Typst made them where the table goes on to the next page. On pages with a
header or footer, the last row there was measured to the bottom of the page's body, so Word and LibreOffice moved it
to a page of its own and the text after it to another (a two-page report came out on four); where a repeated header
started the page, or the table ended a page, that row lost its height instead.
