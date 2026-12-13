---
"@typstream/editor-react": minor
"@typstream/editor-core": minor
---

The editor's UI moves to a shadcn registry, and `@typstream/editor-react` becomes its headless layer (#176). `npx shadcn@latest add https://typstream.vercel.app/r/typst-editor.json` copies `<TypstEditor>` and its pieces (the fixed and floating toolbars, the insert and slash menus, the component bar and its forms, the equation panel, the colour, font and size pickers, the find bar, the image menu and upload veil, the zoom menu), built on shadcn/ui's components (Base UI styles) and Tailwind, into `components/typst-editor/` of your app, where you change them as you like; each piece installs alone too. `<TypstEditor>` keeps 0.1's props.

`@typstream/editor-react` no longer ships `<TypstEditor>`, `EDITOR_CSS` or lucide-react: it has `useTypstEditor()` (the document on the engine, the editor on its pages, the editor's keys, find and replace, zoom, print, paint format, uploads, the plugins' switches), `<EditorPages>`, and a hook for each tool (`useFixedToolbar` with the ⋮ overflow, `useFloatingToolbar`, `usePromptField`, `useOverflowMenu`, `useInsertSearch`, `useSlashMenu`, `useFontSearch`, `useFontSize`, `useFindBar`, `useComponentBar`, `useFieldDraft`, `useTableEdges`, `useEquationField`, `useUploads`) with the functions under them, for an editor UI of your own. Its bundle is 22.8 KB (40 KB with the UI).

`@typstream/editor-core`'s stylesheet draws what the editor's chrome sets on the editor's element: the zoom (`data-typstream-zoom`), the paint brush's pointer, the caret kept while a menu has the keys (`data-typstream-inserting`), and find's matches (`typstream-find-match`, `typstream-find-current`, `--typstream-find-match`, `--typstream-find-current`).
