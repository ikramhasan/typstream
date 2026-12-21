---
"@typstream/editor-core": minor
"@typstream/editor-react": minor
---

The editor's toolbar as Word's ribbon. editor-core: `changeCase(to)` (Word's Change Case: sentence case, lowercase,
UPPERCASE, Capitalize Each Word, tOGGLE cASE, letters only, never markup or code; each paragraph, item, cell and
heading begins a sentence) and `sortBlocks(order)` (Word's
Sort: the selected paragraphs, or a list's items with their nested items, by what they show, empty items left where
they are), as the basic plugins'
`change-case` and `sort` items; `EditorView.copy(cut?)` and `EditorView.paste(text, plain?)`, the clipboard from a
button, what was copied in the editor pasted back with its formatting. editor-react: `useClipboardButton` (Cut,
Copy, Paste, Paste as text only; says when the browser won't let the page read the clipboard), `useFontStepButton`
(Grow and Shrink Font), `useToolbarTabs` (a ribbon's tabs; Ctrl+K shows the tab with the link's field, in its row or its ⋮ menu),
`useOverflowMenu().close(false)` (after a press outside, the focus stays where it went), `findToolbarItem` and `useToolbarItem` find a menu's entry by its key (`align-center`), and
`insertBlock`, `insertInline` and `tableTemplate` re-exported for buttons that insert. The registry's toolbar is a
ribbon: Home, Insert and View tabs over a panel of groups, two rows of buttons or large ones
(`npx shadcn add https://typstream.vercel.app/r/typst-editor.json` again brings it).
