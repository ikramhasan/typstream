---
"@typstream/engine-wasm": patch
---

A logo beside a title no longer pushes a DOCX export's page down. A picture a heading's show rule `place`s was set in
the heading's first line, which grew as tall as the picture; it is now anchored to the page where Typst drew it,
wrapping nothing, as placed pictures elsewhere are. A grid holding a picture that a heading's show rule lays out (the
title in one column, the logo in another) was set as the heading's lines one after another, the logo a picture in one
of them; it is now a table whose paragraphs keep the heading's level. A grid of text only (a hanging number) stays the
heading's lines.
