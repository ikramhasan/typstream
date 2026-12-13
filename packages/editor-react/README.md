# @typstream/editor-react

The typstream editor for React, **headless**: a Typst document edited on its own pages, and the hooks an editor UI is
built on (a toolbar laid out as Google Docs' is with its ⋮ overflow, a floating toolbar, insert and slash menus, find
and replace, zoom, print, paint format, uploads, and bars and forms for plugins' components). No markup but the
pages, no CSS. Beta.

The UI itself comes from typstream's [shadcn/ui](https://ui.shadcn.com) registry, copied into your app for you to
change:

```sh
npx shadcn@latest add https://typstream.vercel.app/r/typst-editor.json
```

```tsx
import { TypstEditor } from "@/components/typst-editor/typst-editor";

<TypstEditor source={source} onChange={setSource} plugins={[htmlCompat, universe, edu]} layout="fit-width" />;
```

Or build your own UI on the hooks:

```tsx
import { EditorPages, useTypstEditor } from "@typstream/editor-react";

const editor = useTypstEditor({ source, onChange: setSource });
<div {...editor.rootProps}>
  <MyToolbar editor={editor} />
  <EditorPages editor={editor} />
</div>;
```

0.1's prebuilt `<TypstEditor>` is now the registry's: the same props, installed into your app.

- Install the editor: https://typstream.vercel.app/docs/editor
- The hooks: https://typstream.vercel.app/docs/reference/editor-react

MIT
