# @typstream/editor-react

The typstream editor for React: a Typst document edited on its own pages, with a toolbar laid out as Google Docs' is
(search, undo, print, paint format, zoom, styles, font and size, bold, italic, underline, colours, link, image,
alignment, lists), a floating toolbar over a selection, insert and slash menus, and bars and forms for plugins'
components (edu's questions, mind maps). Beta.

```tsx
import { TypstEditor } from "@typstream/editor-react";
import { TypstreamProvider } from "@typstream/react";
import { edu } from "@typstream/edu";

<TypstreamProvider plugins={[edu]}>
  <TypstEditor source={source} onChange={setSource} layout="fit-width" autoFocus />
</TypstreamProvider>;
```

Props, keyboard shortcuts and how plugins add to it: https://typstream.vercel.app/docs/reference/editor-react

MIT
