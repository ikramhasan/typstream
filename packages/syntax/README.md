# @typstream/syntax

Typst's syntax tree in JavaScript: typst-syntax 0.15.1, the parser Typst itself uses, compiled to wasm. The visual
editor (`@typstream/editor-core`) reads documents with it: where the caret is, what a command changes, which markup a
key steps over. Beta.

```ts
import { loadSyntax, parse } from "@typstream/syntax";

await loadSyntax(); // fetches syntax_bg.wasm, next to the module
const root = parse("= Quiz\n\nWhat is *half* of 10?");
root.children.map((node) => node.kind); // ["Heading", "Parbreak", "Text", "Space", …]
```

Nodes carry their kind and their range in UTF-16 offsets (JavaScript string indices), so they line up with the
editor's selections. Docs: https://typstream.vercel.app/docs/reference/syntax

The wasm is typst-syntax and the Rust crates it links; their licenses are in `dist/THIRD-PARTY-NOTICES.txt`.

MIT
