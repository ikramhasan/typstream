// @typstream/editor-react: the typstream editor for React, headless (#176). The editing logic is
// here; the toolbars, menus and forms are the app's, installed from typstream's shadcn registry
// (`npx shadcn add https://typstream.vercel.app/r/typst-editor.json`) or written on these hooks.

export type { EditorParamSpec } from "@typstream/core";
export type {
  Component,
  ComponentSpec,
  EditorCommand,
  EditorPlugin,
  EditorState,
  EditorView,
  InputRule,
  InsertItem,
  ToolbarItem,
} from "@typstream/editor-core";
export { createEditorPlugin, insertBlock, insertInline, tableTemplate } from "@typstream/editor-core";
export type { EngineDocument } from "@typstream/engine";
export {
  type ComponentBar,
  type TableEdge,
  type TableEdges,
  tableCommands,
  useComponentBar,
  useTableEdges,
} from "./bar";
export {
  EditorReady,
  type EditorReadyProps,
  shallowEqual,
  TypstEditorProvider,
  type TypstEditorProviderProps,
  useEditorRef,
  useEditorSelector,
  useEditorView,
} from "./context";
export {
  type EditorRootProps,
  type EditorSwitch,
  type FindSession,
  printPdf,
  type TypstEditorController,
  type TypstEditorOptions,
  useTypstEditor,
  type Zoom,
} from "./editor";
export {
  type EquationField,
  formulaProblem,
  MATH_KEYS,
  quoteUnknown,
  useEquationField,
  whileTyping,
} from "./equation";
export { type FindBar, type FindState, matchesIn, useFindBar } from "./find";
export {
  type FontEntry,
  type FontSearch,
  type FontSearchOptions,
  rankFont,
  useFontSearch,
} from "./fonts";
export {
  type BarChoice,
  type ComponentField,
  componentFields,
  display,
  type FieldDraft,
  type FormKeys,
  followingLabel,
  isRich,
  listItems,
  onBar,
  plainText,
  setValue,
  source,
  specOf,
  useFieldDraft,
  useFormKeys,
  wholeNumbers,
} from "./form";
export { useEditorFrame, usePlacement } from "./hooks";
export { APPLE, chromeProps, keepFocus, REPLACE_KEY, shortcutLabel, titleOf } from "./keys";
export { EditorPages, type EditorPagesProps } from "./pages";
export { type Box, overlaps, paneOf, placeBar, placePopover, unionOf } from "./place";
export { type FontSize, laidOutText, stepFontSize, stepSize, useFontSize, ZOOMS, zoomLabel } from "./size";
export {
  type InsertSearch,
  insertItemsOf,
  moveHighlight,
  rank,
  revealHighlighted,
  type SlashMenu,
  type SlashSession,
  searchInserts,
  slashQuery,
  slashSession,
  useInsertSearch,
  useKeepCaret,
  useSlashMenu,
} from "./slash";
export {
  type ClipboardAction,
  type ClipboardButton,
  canRun,
  type FixedToolbar,
  type FixedToolbarOptions,
  FloatingHold,
  type FloatingToolbar,
  findToolbarItem,
  focusToolbar,
  groupItems,
  groupsToHide,
  type OverflowMenu,
  openPrompt,
  type PromptField,
  TOOLBAR_ORDER,
  type ToolbarButtonState,
  type ToolbarGroupState,
  type ToolbarItemEntry,
  type ToolbarItemState,
  ToolbarScope,
  type ToolbarScopeValue,
  type ToolbarTabs,
  useClipboardButton,
  useCommandButton,
  useFixedToolbar,
  useFloatingToolbar,
  useFontStepButton,
  useHistoryButton,
  useHoldFloating,
  useMarkToolbarButton,
  useOverflowMenu,
  usePluginToolbarItems,
  usePromptField,
  useToolbarEnd,
  useToolbarGroup,
  useToolbarItem,
  useToolbarTabs,
} from "./toolbar";
export {
  fileKeyOf,
  imageCall,
  imageFiles,
  type Upload,
  type UploadsState,
  type UploadVeil,
  useUploads,
  withoutImage,
  withUrl,
} from "./uploads";
