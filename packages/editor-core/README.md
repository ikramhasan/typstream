# @typstream/editor-core

A visual editor for Typst documents, on their own pages: the caret, the selection and the keys work against the
layout the engine paints, so what is edited is exactly what prints and exports to PDF and Word. Every change is a
minimal edit of the Typst source (typing is escaped, toolbars write the markup). Framework-free; React's toolbars
and menus are `@typstream/editor-react`. Beta.

```ts
import { basicPlugins, createEditor, toggleMark } from "@typstream/editor-core";
import { createEngine } from "@typstream/engine";

const engine = createEngine();
const doc = engine.open({ target: "paged", pageFormat: "drawing", positions: true, text: "= Quiz\n\nHello." });
const view = createEditor(element, { doc, plugins: basicPlugins, onChange: (text) => save(text) });
view.run(toggleMark({ name: "strong" }));
```

Commands (marks, block styles, lists, tables, find and replace, paint format), plugins (keymaps, toolbar and insert
items, components with forms, decorations) and the view's API: https://typstream.vercel.app/docs/reference/editor-core

MIT
