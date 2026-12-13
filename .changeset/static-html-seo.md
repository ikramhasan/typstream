---
"@typstream/node": minor
"@typstream/docx": minor
"@typstream/engine-wasm": minor
"@typstream/engine": minor
"@typstream/dom": minor
"@typstream/react": minor
"typstream": minor
---

A document in your page's server-rendered HTML, for search engines, link previews and readers without JavaScript, and for the first paint (beta). `@typstream/node`'s `renderStaticHtml(source, options?)` returns `{ html, text, title, description, source }`: HTML that typstream writes tag by tag from the laid-out pages (`@typstream/docx/static`'s `writeStaticHtml`, sharing the clipboard writer's flow), never from Typst's HTML export, which keeps a document's `html.elem` scripts: headings, lists, tables, equations as MathML, pictures with alternative text, inline styles, and no scripts, event handlers, stylesheets, classes or comments; links only to `http:`, `https:`, `mailto:` and `tel:` URLs. It heals the document in final mode first, as `<Typstream>` does, and puts pictures inline, leaves them out, or gives them the URLs a function returns. `<Typstream staticHtml>` renders it inside the component's element on the server and keeps it through hydration until the engine has drawn the document; `mountTypstream` removes children marked `data-typstream-static` (`STATIC_HTML_ATTRIBUTE`) once it shows the first artifact. Under Trusted Types enforcement, `staticHtml` goes through the `typstream` policy when the component mounts in the browser or the value changes while shown.

`@typstream/node`'s `validate`, `render`, `fixLoop` and `renderStaticHtml` take `plugins`, applied as the browser's engine applies them: their preambles and files, the Typst packages they allow (fetched when a document imports them, checked against their integrity, another version substituted with a warning, through `@typstream/engine/server`'s package store), their file generators, and their heal rules for `validate`'s lint. Font catalogues aren't loaded on the server: Typst's "unknown font family" warning says so.

engine-wasm's DOCX model gives each picture the text Typst drew in it (`text`: a CeTZ canvas's labels, a Mermaid diagram's), static HTML's alternative text where the picture has no description. The clipboard writer escapes font names for CSS and keeps only hex colours.

`renderStaticHtml`'s docs explain why not to put `render(source, "html")` in a page: the troubleshooting page used to suggest it.
