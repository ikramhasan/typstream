# @typstream/editor-react

## 0.1.1

### Patch Changes

- Updated dependencies [15bed91]
- Updated dependencies [1d5e472]
  - @typstream/core@0.3.0
  - @typstream/engine@0.3.0
  - @typstream/dom@0.3.0
  - @typstream/react@0.3.0
  - @typstream/editor-core@0.1.1

## 0.1.0

### Minor Changes

- c374578: The visual editor's fixed toolbar is laid out as Google Docs' is: Insert, search, undo, redo, print and paint format, the zoom, the paragraph's style (Normal text, Title, Heading 1–6), the font, the font size between − and +, bold, italic, underline, Docs' colour palette, link and image, then alignment, lists, indentation and clear formatting; what doesn't fit goes into a ⋮ menu, the least used first. New: find and replace (Ctrl+F, Ctrl+H) over the text the pages show, paint format (and Ctrl+Alt+C/V), clear formatting (Ctrl+\), print (Ctrl+P), zoom, image upload (`onFilesChange`), the font and size the pages have shown where the source sets none, and Ctrl+Shift+. and , for the size. editor-core adds `setTextStyle`, `findMatches`, `replaceAll`, `formatAt`, `applyFormat`, `clearFormatting` and `PALETTE`, and `EditorView.redraw()`. The page view's fixed pages follow the CSS variable `--typstream-zoom`, and an editor's positions (`PagePositions`) give each glyph its font's size and family.
- c374578: `<TypstEditor uploadImage>` uploads an image a teacher picks, pastes or drops to the app's storage and writes the URL
  it resolves with into the document. The image shows at once under an "Uploading…" veil; the URL replaces its temporary
  path in the text and the undo history alike; a failed upload takes it out and says why. `onUploadingChange` reports
  how many are running. Images can now be pasted and dropped on the pages with `onFilesChange` too. `toolbarItems`
  chooses the fixed toolbar's controls, groups and order (`ToolbarLayout`), and the dark palette follows a `.dark` class
  or `data-theme="dark"` as well as the system's setting. editor-core adds
  `EditorView.rewrite` (a change of the text and the whole history, as no undo step), `EditorView.offsetAt` and
  `History.rewrite`. A typed space now moves the caret after a heading, a list's item or a term with text on the next
  line, and in centred and right-aligned lines.
- c374578: A rubric is a plain `#table` now: the prompt teaches it (a header row, the points in each level's heading), so every cell, its headings included, is text to edit on the page. `rubric` still compiles for documents written with it, but is no longer in the prompt's catalogue or the editor's insert menu. In the visual editor a component's choices, yes/no and numbers are controls on its bar (a callout's kind, a question's points, a multiple choice's correct option), a chemical formula's field opens on a click, `matching` can be inserted, and edu's "Show answers" switch (`EditorFacet.switches`) shows the answers on the pages to edit there.
- c374578: The visual editor (#36), beta: a Typst document edited on its own pages, so what the teacher edits is what prints and exports. New packages: `@typstream/syntax` (Typst's parser as wasm: the lossless syntax tree with UTF-16 offsets), `@typstream/editor-core` (the editor without a framework: `createEditor` puts a caret, a selection and the keyboard on the page view's pages; commands turn typing, Backspace, Enter, marks, block types, lists, alignment, tables and components into minimal edits of the source, with a word processor's list keys (Enter on an empty item moves it up a level or ends the list, Tab and Shift+Tab, Backspace at an item's start) and Ctrl+Enter out of a component (`exitBlock`); the caret stands where Typst lays out nothing (a paragraph's last space, an empty paragraph, item or cell: `caretAnchor`, a placeholder compiled there and never written to the source, `laidOut`); plugins after Plate's and ProseMirror's: keymaps with priorities that fall through, `handleKeyDown`, `handleTextInput`, `handlePaste`, decorations and plugin views, the editor's own keys a plugin (`keysPlugin`, `baseKeymap`: `deleteWord`, Tab through table cells with `moveCell`); `runKey`, PageUp/PageDown, Cut/Copy/Paste from the context menu, scrolling while dragging a selection, a `placeholder` in an empty document); empty lines written as a lone `~` (`EMPTY_LINE`, `isEmptyLine`) so the pages, the PDF and Word show them, and table cells that are a line high; components a package draws (a number line, answer lines) found on the pages through markers compiled around them, so they can be clicked and set up; `deleteBlock`; `EditorParamSpec.maxPositional` and `@typstream/editor-react` (`<TypstEditor>`: the fixed and floating toolbars, insert and slash menus, bars over components with their settings, table rows and columns, an equation's formula). The engine reports where the source was laid out on every page (`positions: true` on a document or compile; `PagedArtifact.positions`, `PagePositions`, `PageElement`, `DocumentState.artifactInput`, `setPositions`). A plugin's `editor` facet declares its components (`EditorComponentSpec`, `EditorParamSpec`); edu's (`eduComponents`) and mindmap's fill it in.
  
  A font picker: a plugin's `editor.fonts` (`EditorFontsSpec`: the families it lists, a catalogue's index for its search, names people type and the family that stands in for each) puts its fonts in `<TypstEditor>`'s toolbar beside Typst's own (`BASE_FONTS`), and `setFont` and `fontAt` write and read the font as the size and colour are, in one `#text(…)`. `@typstream/google-fonts` fills the facet in: `GOOGLE_FONTS_FAMILIES` (36 families listed before a search), every family of the library by search, and `GOOGLE_FONTS_ALIASES` (Arial finds Arimo); the engine loads a family when the document names it.
  
  After a pass over the whole editor as a teacher uses it: the clipboard has two sides (plain text as the selection shows it, rows and items on lines, cells apart by tabs; Typst for a paste in the editor, so marks, tables and components survive, a mark cut through closed); a block inserted or pasted in the middle of a paragraph splits it there; Backspace or Delete beside a component, an equation or a page break selects it first; a line break is one piece for the keys; a multiple choice's correct option follows it as options are added, moved and removed (`EditorComponentSpec.list` with a `maxPositional` parameter), and a component whose content is an outline keeps its shape (`EditorComponentSpec.outline`: mindmap's); marks change in place (a value changed isn't nested in the old one, sub- and superscript replace each other, a mark taken off part of a nested one leaves the others), `_` and `*` between letters are written as `#emph[…]` and `#strong[…]`, and `setLink` refuses `javascript:`, `data:` and `vbscript:` targets; clicks on a page break's room, beside and below equations, tables and components, and on components that draw no text put the caret where a word processor would; `matchesShortcut` (a key name against an event), `caretPlace` (the place a caret takes at an offset); in `<TypstEditor>`, the floating toolbar's link field, menus and toolbars by keys (Alt+F10, arrow keys, Escape back to the selection), Ctrl/Cmd+K, the slash menu at the caret, and a toolbar that scrolls sideways in a narrow pane.
  
  And after a third pass, component by component: a form refuses what its component can't take and puts back what was there (a count out of its range, a size that isn't one), and a parameter named by digits is a positional argument (`EditorParamSpec.name`: `"0"` is the call's first); the equation's field keeps the last formula that compiled on the page while one is half typed, writes what math doesn't know as a teacher means it (a word as text: `speed`, the `km` of `3km`, the `CO` of `CO_2`; the letters a formula multiplies apart: `y = 2mx + b`, `E = mc^2`, `v = u + at`), and says why it refuses what it can't write; a component's bar sits above it, or below where the page's top is in the way; toolbar items whose command would change nothing are disabled (Redo, Indent and Outdent, Align in a list's item), and a press on the toolbars never takes the focus from the document; block types on an empty heading or item, and on one nested item, change that line only; a link is underlined with dots in the editor (`--typstream-link`; Typst gives it no look), its button drawn as on, and Ctrl/Cmd+K opens with the link's address; a new multiple choice or rubric has the caret in its first option or cell, the sample selected; more names find an item in the insert and slash menus.
  
  What a component's package draws is edited where it is: a click on a formula or a text among a multiple choice's options written as code (`mcq(ce("H2O"), "Water")`) writes them as content (`argAsContent`, `argsAsContent`: `[#ce("H2O")]`, `[Water]`, which show the same) and selects the formula or puts the caret in the text, as one undo step; a click elsewhere on the component leaves the source as it was and selects it. A rubric's header is edited in its form: `levels` and `points` are `list` parameters (`EditorParamSpec.type: "list"`, `item`, `columnsFrom`: the criteria gain and lose cells with the levels), levels the document writes are text on the page, and `EditorComponentSpec.rows` gives the criteria a table's keys (Tab past the last cell adds a row, Backspace in an empty row removes it). A component's form follows it as it grows; a new argument of a call written an argument a line gets a line of its own. edu's `rubric` shows a level past the last of its points by its name alone.

### Patch Changes

- Updated dependencies [c374578]
- Updated dependencies [c374578]
- Updated dependencies [c374578]
- Updated dependencies [0441dc0]
- Updated dependencies [c374578]
  - @typstream/editor-core@0.1.0
  - @typstream/dom@0.2.0
  - @typstream/core@0.2.0
  - @typstream/engine@0.2.0
  - @typstream/react@0.2.0
  - @typstream/syntax@0.1.0
