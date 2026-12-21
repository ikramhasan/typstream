# @typstream/editor-react

The typstream editor for React, **headless**: a Typst document edited on its own pages, and the hooks an editor UI is
built on (a toolbar with its ⋮ overflow, laid out as Word's ribbon in the registry, a floating toolbar, insert and slash menus, find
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

Or compose it from the registry's pieces, or your own on the hooks: the editor is in context, as Plate's is.

```tsx
import { EditorPages, TypstEditorProvider, useTypstEditor } from "@typstream/editor-react";

const editor = useTypstEditor({ source, onChange: setSource });
<TypstEditorProvider editor={editor}>
  <div {...editor.rootProps}>
    <MyToolbar /> {/* useToolbarItem("strong"), useMarkToolbarButton("emph"), useFixedToolbar(), … */}
    <EditorPages />
  </div>
</TypstEditorProvider>;
```

0.1's prebuilt `<TypstEditor>` is now the registry's, installed into your app; its toolbar props are gone: compose
the toolbars in JSX instead.

- Install the editor: https://typstream.vercel.app/docs/editor
- The hooks: https://typstream.vercel.app/docs/reference/editor-react

MIT
