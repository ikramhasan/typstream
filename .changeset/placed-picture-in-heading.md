---
"@typstream/engine-wasm": patch
---

A picture a heading's show rule `place`s (a logo at the top right, beside a title) no longer pushes a DOCX export's
page down. It was set in the heading's first line, which grew as tall as the picture; it is now anchored to the page
where Typst drew it, wrapping nothing, as placed pictures elsewhere are.
