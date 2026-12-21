// @typstream/editor-core (#36): a Typst document edited on its own pages. The view puts a caret,
// a selection and the keyboard on the pages the engine lays out; commands turn what the teacher
// does into minimal edits of the source; plugins add toolbars, menus and components.

export { argAsContent, argsAsContent, enterArg, moveArg, removeArg } from "./args";
export {
  type Alignment,
  alignmentAt,
  type BlockType,
  blockType,
  indentItems,
  setAlignment,
  setBlockType,
  toggleList,
} from "./blocks";
export {
  canType,
  caretAnchor,
  caretPlace,
  DEFAULT_SCHEMA,
  deleteChar,
  deleteSelection,
  type EditorSchema,
  exitBlock,
  insertLineBreak,
  insertText,
  isEmptyLine,
  moveChar,
  snap,
  splitBlock,
} from "./commands";
export {
  argumentOf,
  type Component,
  CURSOR,
  componentAt,
  componentIn,
  componentsAt,
  componentsIn,
  deleteBlock,
  insertBlock,
  insertInline,
  setArgument,
} from "./components";
export {
  applyFormat,
  changeCase,
  clearFormatting,
  type FindMatch,
  type FindOptions,
  FORMAT_MARKS,
  findMatches,
  formatAt,
  replaceAll,
  replaceMatch,
  setTextStyle,
  sortBlocks,
  type TextCase,
  type TextFormat,
  type TextStyle,
  textStyleAt,
} from "./format";
export { History } from "./history";
export { baseKeymap, deleteWord, keysPlugin, moveCell } from "./keymap";
export { type CaretBox, type Glyph, type LaidElement, Layout, type Line, type PageRect } from "./layout";
export { fontAt, isMarked, linkAt, type Mark, markValue, setFont, setLink, setMark, toggleMark } from "./marks";
export {
  BASE_FONTS,
  basicPlugins,
  blocksPlugin,
  COLORS,
  type ComponentSpec,
  createEditorPlugin,
  type Decoration,
  type EditorCommand,
  type EditorPlugin,
  fromTypstreamPlugin,
  HIGHLIGHTS,
  type InputRule,
  type InsertItem,
  insertPlugin,
  marksPlugin,
  matchesShortcut,
  PALETTE,
  type PluginView,
  schemaOf,
  type ToolbarItem,
} from "./plugin";
export { EditorState, mapSelection, mapThrough, type Selection, type Transaction } from "./state";
export {
  addColumn,
  addRow,
  cellAt,
  deleteColumn,
  deleteRow,
  deleteTable,
  type TableModel,
  tableAt,
  tableTemplate,
} from "./table";
export { EMPTY_LINE, escapeMarkup, readString, typstString } from "./text";
export { type Unit, unitsOf } from "./units";
export { createEditor, type EditorOptions, type EditorView } from "./view";
