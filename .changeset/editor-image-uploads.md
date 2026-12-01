---
"@typstream/editor-react": minor
"@typstream/editor-core": minor
---

`<TypstEditor uploadImage>` uploads an image a teacher picks, pastes or drops to the app's storage and writes the URL
it resolves with into the document. The image shows at once under an "Uploading…" veil; the URL replaces its temporary
path in the text and the undo history alike; a failed upload takes it out and says why. `onUploadingChange` reports
how many are running. Images can now be pasted and dropped on the pages with `onFilesChange` too. `toolbarItems`
chooses the fixed toolbar's controls, groups and order (`ToolbarLayout`), and the dark palette follows a `.dark` class
or `data-theme="dark"` as well as the system's setting. editor-core adds
`EditorView.rewrite` (a change of the text and the whole history, as no undo step), `EditorView.offsetAt` and
`History.rewrite`. A typed space now moves the caret after a heading, a list's item or a term with text on the next
line, and in centred and right-aligned lines.
