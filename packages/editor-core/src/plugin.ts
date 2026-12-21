// The editor's plugins, after Plate's and ProseMirror's: each is one object adding any of keymaps
// (commands bound to keys, falling through to the next binding where they don't apply), handlers
// for keys, typed text and pastes, toolbar items (the fixed toolbar and the floating one over a
// selection), insert-menu items, input rules (Markdown-like shortcuts typed at a line's start),
// components (forms for their arguments), decorations drawn over the pages, and a view of its own
// that follows the editor. Everything the editor does beyond typing comes from plugins, its own
// keys included (`keysPlugin`, at the lowest priority); a typstream plugin's `editor` facet (plain
// data, e.g. edu's components) becomes one too.

import type {
  EditorComponentSpec,
  EditorFontsSpec,
  EditorParamSpec,
  EditorSwitchSpec,
  TypstreamPlugin,
} from "@typstream/core";
import { alignmentAt, blockType, indentItems, setAlignment, setBlockType, toggleList } from "./blocks";
import { chain, DEFAULT_SCHEMA, type EditorSchema, exitBlock } from "./commands";
import { insertBlock, insertInline } from "./components";
import { changeCase, clearFormatting, setTextStyle, sortBlocks, type TextStyle, textStyleAt } from "./format";
import { fontAt, isMarked, linkAt, markValue, setFont, setLink, setMark, toggleMark, wrappers } from "./marks";
import type { EditorState, Transaction } from "./state";
import { tableTemplate } from "./table";
import type { EditorView } from "./view";

/**
 * A command: what it does to a state, or `null` when it doesn't apply there.
 * @beta
 */
export type EditorCommand = (state: EditorState, schema: EditorSchema) => Transaction | null;

/**
 * An entry of a toolbar: a button (`run`), a toggle (`run` and `active`), a menu (`items`), or a
 * value picker (`picker`: colours, sizes, fonts). Icons are names the React toolbar draws (lucide's).
 * @beta
 */
export interface ToolbarItem {
  /** Unique among the toolbar's items. */
  key: string;
  /** What it does, for its tooltip and screen readers. */
  label: string;
  /** Icon name. */
  icon?: string;
  /** Items with one group sit together, between separators. */
  group?: string;
  /** Its keyboard shortcut, as the toolbar shows it: `Mod-b`. */
  shortcut?: string;
  /** What it does. */
  run?: EditorCommand;
  /** Whether it is on at the selection (a toggle). */
  active?: (state: EditorState, schema: EditorSchema) => boolean;
  /** Whether it can run (default: whether `run` returns a transaction). */
  enabled?: (state: EditorState, schema: EditorSchema) => boolean;
  /** A menu's entries. */
  items?: ToolbarItem[];
  /** A menu's label at the selection (the block type: `Heading 2`). */
  current?: (state: EditorState, schema: EditorSchema) => string | null;
  /**
   * How a menu shows this entry's label: at a size (in em) and weight of its own, as a word
   * processor lists its text styles in the styles they set.
   */
  labelStyle?: { size?: number; bold?: boolean };
  /**
   * A text field in a popover (a link's URL): what it holds at the selection, and the command for
   * what is typed (`null` for Remove).
   */
  prompt?: {
    label: string;
    placeholder?: string;
    value: (state: EditorState, schema: EditorSchema) => string | null;
    apply: (value: string | null) => EditorCommand;
  };
  /**
   * A value picker: swatches (`color`), a list (`select`), a searchable list of font families
   * (`font`: `options` and every family the plugins' `fonts` bring), or a font size (`size`: a
   * field between − and +, `options` the sizes listed under it, values in points such as `12pt`).
   * Where `value` is `null`, the toolbar shows what the pages have at the selection.
   */
  picker?: {
    kind: "color" | "select" | "font" | "size";
    options: { value: string | null; label: string; swatch?: string }[];
    value: (state: EditorState, schema: EditorSchema) => string | null;
    apply: (value: string | null) => EditorCommand;
  };
}

/**
 * An entry of the insert menu and the slash menu.
 * @beta
 */
export interface InsertItem {
  /** Unique among the insert items. */
  key: string;
  /** Its name in the menu. */
  label: string;
  /** One line under it. */
  description?: string;
  /** Icon name. */
  icon?: string;
  /** The menu's group. */
  group?: string;
  /** More words the slash menu finds it by. */
  keywords?: string[];
  /** What it inserts. */
  run: EditorCommand;
}

/**
 * Text typed at the start of a line that runs a command, as Markdown shortcuts do: `match` is
 * tested against the line's source up to the caret, after the typed text went in.
 * @beta
 */
export interface InputRule {
  /** The line's source before the caret, e.g. `^\\-[ ]$` for `- ` (the editor escapes what it types). */
  match: RegExp;
  /** The command, run on the state with the typed text in (it replaces `[lineStart, caret)` itself). */
  run: (
    state: EditorState,
    line: { from: number; to: number; match: RegExpExecArray },
    schema: EditorSchema,
  ) => Transaction | null;
}

/**
 * A component the editor edits with a form: a plugin's (from its `editor` facet) or the editor's own.
 * @beta
 */
export interface ComponentSpec extends Omit<EditorComponentSpec, "template"> {
  /** The Typst the insert menu writes. */
  template?: string;
  /** Built-in controls drawn over it on the page (`table`: rows and columns). */
  controls?: "table";
}

/**
 * Something drawn over a range of the pages (a search match, an AI suggestion, a comment): `text`
 * marks the text like a selection, `box` outlines what the range lays out (a component). Its
 * `class` styles it (`.typstream-editor-decoration.<class>`), or `color` fills it.
 * @beta
 */
export interface Decoration {
  /** Start in the source. */
  from: number;
  /** End in the source. */
  to: number;
  /** `text` (default): rectangles over the text; `box`: the boxes of what the range lays out. */
  kind?: "text" | "box";
  /** Class names added to its elements. */
  class?: string;
  /** A CSS colour filling it (text) or outlining it (box). */
  color?: string;
}

/**
 * A plugin's own view: made when the editor mounts, told after every change of the editor's state,
 * layout or focus, destroyed with the editor (a word count, a status line, collaborators' carets).
 * @beta
 */
export interface PluginView {
  /** After a change: the view, and the state before it. */
  update?(view: EditorView, previous: EditorState): void;
  /** The editor is going away. */
  destroy?(): void;
}

/**
 * An editor plugin.
 * @beta
 */
export interface EditorPlugin {
  /** Unique: `marks`, `edu`. */
  key: string;
  /**
   * Which plugins see keys, typed text and pastes first: higher first, then in the order given.
   * Default 0; the editor's own keys (`keysPlugin`) are -100.
   */
  priority?: number;
  /** Functions that style text (stepped over like delimiters). */
  marks?: string[];
  /** Functions set inline in a paragraph. */
  inline?: string[];
  /**
   * Commands bound to keys: `Enter`, `Mod-b` (Ctrl, or ⌘ on Apple), `Mod-Shift-x`, `Mod-Alt-1`,
   * `Word-Backspace` (Ctrl, or ⌥ on Apple). A list is tried in order; a command that doesn't apply
   * (returns `null`) passes the key on to the next one, then to plugins of lower priority.
   */
  keymap?: Record<string, EditorCommand | readonly EditorCommand[]>;
  /** Keyboard shortcuts, as `keymap` (kept for the toolbar's labels; both are bound). */
  shortcuts?: Record<string, EditorCommand>;
  /** Sees every key before the keymaps; `true` when it handled it (the editor does nothing more). */
  handleKeyDown?: (view: EditorView, event: KeyboardEvent) => boolean;
  /** Typed text before the editor inserts it: a transaction instead, or `null` to let it in. */
  handleTextInput?: (state: EditorState, text: string, schema: EditorSchema) => Transaction | null;
  /** A paste before the editor's (Typst it copied, else plain text): `true` when it handled it. */
  handlePaste?: (view: EditorView, data: DataTransfer) => boolean;
  /** What to draw over the pages at a state. */
  decorations?: (state: EditorState, schema: EditorSchema) => readonly Decoration[];
  /** A view of its own that follows the editor. */
  view?: (view: EditorView) => PluginView;
  /** Items of the fixed toolbar. */
  toolbar?: ToolbarItem[];
  /** Items of the floating toolbar over a text selection. */
  floating?: ToolbarItem[];
  /** Items of the insert and slash menus. */
  insert?: InsertItem[];
  /** Markdown-like shortcuts. */
  inputRules?: InputRule[];
  /** Components with forms. */
  components?: ComponentSpec[];
  /** Font families for the font picker (a toolbar item whose picker is of kind `font`). */
  fonts?: EditorFontsSpec;
  /** Switches in the fixed toolbar that set an input of the document while on (edu's "Show answers"). */
  switches?: EditorSwitchSpec[];
}

/** Identity function that type-checks an editor plugin. @beta */
export const createEditorPlugin = <P extends EditorPlugin>(plugin: P): P => plugin;

/** The schema plugins make together, over Typst's own. @beta */
export const schemaOf = (plugins: readonly EditorPlugin[]): EditorSchema => {
  const marks = new Set(DEFAULT_SCHEMA.marks);
  const inline = new Set(DEFAULT_SCHEMA.inline);
  const components = new Set<string>(["table", "grid"]);
  const lists = new Set<string>();
  const indexes = new Map<string, string>();
  const outlines = new Set<string>();
  const rows = new Set<string>();
  for (const p of plugins) {
    for (const m of p.marks ?? []) {
      marks.add(m);
      inline.add(m);
    }
    for (const i of p.inline ?? []) inline.add(i);
    for (const c of p.components ?? []) {
      if (c.inline) inline.add(c.name);
      components.add(c.name);
      if (c.list) lists.add(c.name);
      // The argument that counts the items (a multiple choice's `answer`) numbers one of them.
      const index = c.list ? c.params?.find((param) => param.maxPositional) : undefined;
      if (index) indexes.set(c.name, index.name);
      if (c.outline) outlines.add(c.name);
      if (c.rows) rows.add(c.name);
    }
  }
  return { marks, inline, components, lists, indexes, outlines, rows };
};

/**
 * The editor plugin a typstream plugin's `editor` facet makes: its components in the insert menu
 * (by group) and with their forms, its fonts in the font picker. `null` without one.
 * @beta
 */
export const fromTypstreamPlugin = (plugin: TypstreamPlugin): EditorPlugin | null => {
  const facet = plugin.editor;
  if (!facet) return null;
  const components = facet.components ?? [];
  return {
    key: plugin.key,
    marks: facet.marks,
    inline: facet.inline,
    fonts: facet.fonts,
    switches: facet.switches,
    components,
    insert: components.map((c) => ({
      key: `${plugin.key}:${c.name}`,
      label: c.label,
      description: c.description,
      icon: c.icon,
      group: c.group ?? plugin.key,
      keywords: c.keywords,
      run: c.inline ? insertInline(c.template) : insertBlock(c.template),
    })),
  };
};

// ---------------------------------------------------------------------------
// The editor's own plugins

/** Marks a word processor's toolbar shows; the others (strikethrough, sub- and superscript) are further on. */
const SHOWN_MARKS = new Set(["strong", "emph", "underline"]);

const mark = (name: string, label: string, icon: string, shortcut?: string): ToolbarItem => ({
  key: name,
  label,
  icon,
  group: SHOWN_MARKS.has(name) ? "marks" : "script",
  shortcut,
  run: toggleMark({ name }),
  active: (s, schema) => isMarked(s, { name }, s.from, s.to, schema),
});

/** Colours of the colour pickers: Tailwind's 600s, which print well on white. @beta */
export const COLORS: { value: string; label: string }[] = [
  { value: "#dc2626", label: "Red" },
  { value: "#ea580c", label: "Orange" },
  { value: "#ca8a04", label: "Yellow" },
  { value: "#16a34a", label: "Green" },
  { value: "#0891b2", label: "Cyan" },
  { value: "#2563eb", label: "Blue" },
  { value: "#7c3aed", label: "Purple" },
  { value: "#db2777", label: "Pink" },
  { value: "#4b5563", label: "Gray" },
];

/**
 * The colours of the toolbars' colour pickers, as a word processor lays them out: ten columns, a
 * row of greys, a row of bright colours, then each colour from light to dark. @beta
 */
export const PALETTE: { value: string; label: string }[] = (() => {
  const names = [
    "red berry",
    "red",
    "orange",
    "yellow",
    "green",
    "cyan",
    "cornflower blue",
    "blue",
    "purple",
    "magenta",
  ];
  const greys: [string, string][] = [
    ["#000000", "Black"],
    ["#434343", "Dark grey 4"],
    ["#666666", "Dark grey 3"],
    ["#999999", "Dark grey 2"],
    ["#b7b7b7", "Dark grey 1"],
    ["#cccccc", "Grey"],
    ["#d9d9d9", "Light grey 1"],
    ["#efefef", "Light grey 2"],
    ["#f3f3f3", "Light grey 3"],
    ["#ffffff", "White"],
  ];
  const rows: [string, string[]][] = [
    [
      "",
      ["#980000", "#ff0000", "#ff9900", "#ffff00", "#00ff00", "#00ffff", "#4a86e8", "#0000ff", "#9900ff", "#ff00ff"],
    ],
    [
      "light 3",
      ["#e6b8af", "#f4cccc", "#fce5cd", "#fff2cc", "#d9ead3", "#d0e0e3", "#c9daf8", "#cfe2f3", "#d9d2e9", "#ead1dc"],
    ],
    [
      "light 2",
      ["#dd7e6b", "#ea9999", "#f9cb9c", "#ffe599", "#b6d7a8", "#a2c4c9", "#a4c2f4", "#9fc5e8", "#b4a7d6", "#d5a6bd"],
    ],
    [
      "light 1",
      ["#cc4125", "#e06666", "#f6b26b", "#ffd966", "#93c47d", "#76a5af", "#6d9eeb", "#6fa8dc", "#8e7cc3", "#c27ba0"],
    ],
    [
      "dark 1",
      ["#a61c00", "#cc0000", "#e69138", "#f1c232", "#6aa84f", "#45818e", "#3c78d8", "#3d85c6", "#674ea7", "#a64d79"],
    ],
    [
      "dark 2",
      ["#85200c", "#990000", "#b45f06", "#bf9000", "#38761d", "#134f5c", "#1155cc", "#0b5394", "#351c75", "#741b47"],
    ],
  ];
  const cap = (t: string) => t[0]?.toUpperCase() + t.slice(1);
  return [
    ...greys.map(([value, label]) => ({ value, label })),
    ...rows.flatMap(([shade, colours]) =>
      colours.map((value, i) => ({ value, label: cap(shade ? `${names[i]} ${shade}` : (names[i] as string)) })),
    ),
  ];
})();

/** Highlight colours: light, for under text. @beta */
export const HIGHLIGHTS: { value: string; label: string }[] = [
  { value: "#fef08a", label: "Yellow" },
  { value: "#bbf7d0", label: "Green" },
  { value: "#bfdbfe", label: "Blue" },
  { value: "#fbcfe8", label: "Pink" },
  { value: "#fed7aa", label: "Orange" },
  { value: "#e5e7eb", label: "Gray" },
];

/** A colour as Typst source, and back. */
const rgb = (hex: string) => `rgb("${hex}")`;
const hexOf = (source: string | null): string | null =>
  /^rgb\("(#[0-9a-fA-F]{6})"\)$/.exec(source ?? "")?.[1] ?? source;

const colorPicker = (
  name: string,
  arg: string,
  options: { value: string; label: string }[],
  none: string,
): ToolbarItem["picker"] => ({
  kind: "color",
  options: [{ value: null, label: none }, ...options.map((o) => ({ ...o, swatch: o.value }))],
  value: (s, schema) => {
    const v = markValue(s, { name, arg }, s.from, s.to, schema);
    if (typeof v === "string") return hexOf(v);
    // A call without the argument styles too (`#highlight[…]`, in Typst's yellow): no swatch, but not none.
    return name !== "text" && isMarked(s, { name }, s.from, s.to, schema) ? (DEFAULT_FILLS[name] ?? "") : null;
  },
  apply: (value) => {
    if (value !== null) return setMark({ name, arg }, rgb(value));
    if (name === "text") return setMark({ name, arg }, null);
    // Off: with its argument, then written without one.
    return (s, schema) => {
      const first = setMark({ name, arg }, null)(s, schema);
      const mid = first ? s.apply(first).state : s;
      const bare = setMark({ name }, null)(mid, schema);
      return bare && bare.edits.length ? chain(s, mid, bare) : first;
    };
  },
});

/** What a colour mark written without its colour draws in: Typst's own (`highlight`'s yellow). */
const DEFAULT_FILLS: Record<string, string> = { highlight: "#fffd11" };

/** The link at the selection, edited in a field. */
const link: ToolbarItem = {
  key: "link",
  label: "Link",
  icon: "link",
  group: "insert",
  // The toolbars open the field on it: a prompt has no command a keymap could run.
  shortcut: "Mod-k",
  active: (s, schema) => linkAt(s, schema) !== null,
  prompt: {
    label: "Link to",
    placeholder: "https://…",
    value: (s, schema) => linkAt(s, schema),
    apply: (value) => setLink(value === null || value.trim() === "" ? null : value.trim()),
  },
};

/** The families every engine has: Typst's own. @beta */
export const BASE_FONTS: EditorFontsSpec = {
  label: "Typst",
  families: ["Libertinus Serif", "New Computer Modern", "DejaVu Sans Mono"],
};

/** The font at the selection: every family the plugins bring, searched by name. */
const font: ToolbarItem = {
  key: "font",
  label: "Font",
  group: "font",
  picker: {
    kind: "font",
    options: [{ value: null, label: "Default" }],
    value: (s, schema) => fontAt(s, schema),
    apply: (value) => setFont(value),
  },
};

/** The sizes the size field lists, as a word processor's. */
const SIZES = [8, 9, 10, 11, 12, 14, 18, 24, 30, 36, 48, 60, 72, 96].map((n) => `${n}pt`);

/** Takes the formatting off the selection, or the word at the caret. */
const clear: ToolbarItem = {
  key: "clear-formatting",
  label: "Clear formatting",
  icon: "remove-formatting",
  group: "clear",
  shortcut: "Mod-\\",
  run: clearFormatting,
};

/** Word's Change Case menu: each case, written as it makes text look. */
const changeCaseItem: ToolbarItem = {
  key: "change-case",
  label: "Change case",
  icon: "case-sensitive",
  group: "case",
  items: (
    [
      ["sentence", "Sentence case."],
      ["lower", "lowercase"],
      ["upper", "UPPERCASE"],
      ["title", "Capitalize Each Word"],
      ["toggle", "tOGGLE cASE"],
    ] as const
  ).map(([value, label]) => ({ key: `case-${value}`, label, run: changeCase(value) })),
};

/** Bold, italic, underline, strikethrough, sub- and superscript, colours, fonts, sizes and case. @beta */
export const marksPlugin: EditorPlugin = createEditorPlugin({
  key: "marks",
  fonts: BASE_FONTS,
  // Typst draws a link as the words around it: in the editor it is underlined, so it is seen to be one.
  decorations: (state) =>
    wrappers(state)
      .filter((w) => w.name === "link" && w.innerFrom < w.innerTo)
      .map((w) => ({ from: w.innerFrom, to: w.innerTo, class: "typstream-editor-link" })),
  shortcuts: {
    "Mod-b": toggleMark({ name: "strong" }),
    "Mod-i": toggleMark({ name: "emph" }),
    "Mod-u": toggleMark({ name: "underline" }),
    "Mod-Shift-x": toggleMark({ name: "strike" }),
    "Mod-,": toggleMark({ name: "sub" }),
    "Mod-.": toggleMark({ name: "super" }),
    "Mod-\\": clearFormatting,
  },
  toolbar: [
    font,
    {
      key: "size",
      label: "Font size",
      group: "size",
      picker: {
        kind: "size",
        options: SIZES.map((s) => ({ value: s, label: s.replace("pt", "") })),
        value: (s, schema) => {
          const v = markValue(s, { name: "text", arg: "size" }, s.from, s.to, schema);
          return typeof v === "string" ? v : null;
        },
        apply: (value) => setMark({ name: "text", arg: "size" }, value),
      },
    },
    mark("strong", "Bold", "bold", "Mod-b"),
    mark("emph", "Italic", "italic", "Mod-i"),
    mark("underline", "Underline", "underline", "Mod-u"),
    {
      key: "color",
      label: "Text colour",
      icon: "baseline",
      group: "color",
      picker: colorPicker("text", "fill", PALETTE, "Reset"),
    },
    {
      key: "highlight",
      label: "Highlight colour",
      icon: "highlighter",
      group: "color",
      picker: colorPicker("highlight", "fill", PALETTE, "None"),
    },
    link,
    mark("strike", "Strikethrough", "strikethrough", "Mod-Shift-x"),
    mark("sub", "Subscript", "subscript", "Mod-,"),
    mark("super", "Superscript", "superscript", "Mod-."),
    clear,
    changeCaseItem,
  ],
  floating: [
    mark("strong", "Bold", "bold", "Mod-b"),
    mark("emph", "Italic", "italic", "Mod-i"),
    mark("underline", "Underline", "underline", "Mod-u"),
    mark("strike", "Strikethrough", "strikethrough", "Mod-Shift-x"),
    {
      key: "color",
      label: "Text colour",
      icon: "baseline",
      group: "color",
      picker: colorPicker("text", "fill", PALETTE, "Reset"),
    },
    {
      key: "highlight",
      label: "Highlight colour",
      icon: "highlighter",
      group: "color",
      picker: colorPicker("highlight", "fill", PALETTE, "None"),
    },
    link,
  ],
});

const BLOCK_TYPES: { label: string; icon: string; type: Parameters<typeof setBlockType>[0]; shortcut?: string }[] = [
  { label: "Normal text", icon: "pilcrow", type: { kind: "paragraph" }, shortcut: "Mod-Alt-0" },
  { label: "Heading 1", icon: "heading-1", type: { kind: "heading", level: 1 }, shortcut: "Mod-Alt-1" },
  { label: "Heading 2", icon: "heading-2", type: { kind: "heading", level: 2 }, shortcut: "Mod-Alt-2" },
  { label: "Heading 3", icon: "heading-3", type: { kind: "heading", level: 3 }, shortcut: "Mod-Alt-3" },
  { label: "Heading 4", icon: "heading-4", type: { kind: "heading", level: 4 }, shortcut: "Mod-Alt-4" },
  { label: "Bulleted list", icon: "list", type: { kind: "list" }, shortcut: "Mod-Shift-8" },
  { label: "Numbered list", icon: "list-ordered", type: { kind: "enum" }, shortcut: "Mod-Shift-7" },
];

/** The text styles, as a word processor's styles menu lists them, each shown in its own size. */
const STYLES: { label: string; style: TextStyle; shortcut?: string; size: number; bold?: boolean }[] = [
  { label: "Normal text", style: "normal", shortcut: "Mod-Alt-0", size: 1 },
  { label: "Title", style: "title", size: 1.9 },
  { label: "Heading 1", style: 1, shortcut: "Mod-Alt-1", size: 1.45, bold: true },
  { label: "Heading 2", style: 2, shortcut: "Mod-Alt-2", size: 1.25, bold: true },
  { label: "Heading 3", style: 3, shortcut: "Mod-Alt-3", size: 1.1, bold: true },
  { label: "Heading 4", style: 4, shortcut: "Mod-Alt-4", size: 1, bold: true },
  { label: "Heading 5", style: 5, shortcut: "Mod-Alt-5", size: 0.95, bold: true },
  { label: "Heading 6", style: 6, shortcut: "Mod-Alt-6", size: 0.9, bold: true },
];

/** The fixed toolbar's styles menu: the paragraph's style, and the others to give it. */
const styles: ToolbarItem = {
  key: "styles",
  label: "Styles",
  group: "styles",
  current: (s, schema) => {
    const at = textStyleAt(s, schema);
    return STYLES.find((t) => t.style === at)?.label ?? null;
  },
  items: STYLES.map((t) => ({
    key: `style-${t.style}`,
    label: t.label,
    shortcut: t.shortcut,
    labelStyle: { size: t.size, bold: t.bold },
    run: setTextStyle(t.style),
    active: (s, schema) => textStyleAt(s, schema) === t.style,
  })),
};

const sameType = (a: ReturnType<typeof blockType>, b: Parameters<typeof setBlockType>[0]) =>
  !!a && a.kind === b.kind && (a.kind !== "heading" || (b.kind === "heading" && a.level === b.level));

const turnInto: ToolbarItem = {
  key: "turn-into",
  label: "Turn into",
  group: "block",
  current: (s, schema) => BLOCK_TYPES.find((t) => sameType(blockType(s, schema), t.type))?.label ?? null,
  items: BLOCK_TYPES.map((t) => ({
    key: `block-${t.label}`,
    label: t.label,
    icon: t.icon,
    shortcut: t.shortcut,
    run: setBlockType(t.type),
    active: (s, schema) => sameType(blockType(s, schema), t.type),
  })),
};

const align = (value: "left" | "center" | "right", label: string, icon: string, shortcut: string): ToolbarItem => ({
  key: `align-${value}`,
  label,
  icon,
  shortcut,
  run: setAlignment(value),
  active: (s) => alignmentAt(s) === value,
});

const ALIGNMENTS = [
  align("left", "Align left", "align-left", "Mod-Shift-l"),
  align("center", "Center", "align-center", "Mod-Shift-e"),
  align("right", "Align right", "align-right", "Mod-Shift-r"),
];

/** Sorting paragraphs or a list's items, as Word's Sort button does. */
const sort: ToolbarItem = {
  key: "sort",
  label: "Sort",
  icon: "arrow-down-a-z",
  group: "sort",
  items: [
    { key: "sort-ascending", label: "Sort A to Z", icon: "arrow-down-a-z", run: sortBlocks("ascending") },
    { key: "sort-descending", label: "Sort Z to A", icon: "arrow-down-z-a", run: sortBlocks("descending") },
  ],
};

/** Headings, lists, indentation, sorting and alignment, with Markdown-like shortcuts. @beta */
export const blocksPlugin: EditorPlugin = createEditorPlugin({
  key: "blocks",
  shortcuts: {
    // Text styles by their keys (a title's style leaves it for the heading); lists by theirs.
    ...Object.fromEntries(STYLES.filter((t) => t.shortcut).map((t) => [t.shortcut as string, setTextStyle(t.style)])),
    "Mod-Shift-8": toggleList("list"),
    "Mod-Shift-7": toggleList("enum"),
    "Mod-Enter": exitBlock(1),
    "Mod-Shift-Enter": exitBlock(-1),
    ...Object.fromEntries(ALIGNMENTS.map((a) => [a.shortcut as string, a.run as EditorCommand])),
  },
  toolbar: [
    styles,
    {
      key: "list",
      label: "Bulleted list",
      icon: "list",
      group: "list",
      shortcut: "Mod-Shift-8",
      run: toggleList("list"),
      active: (s, schema) => blockType(s, schema)?.kind === "list",
    },
    {
      key: "enum",
      label: "Numbered list",
      icon: "list-ordered",
      group: "list",
      shortcut: "Mod-Shift-7",
      run: toggleList("enum"),
      active: (s, schema) => blockType(s, schema)?.kind === "enum",
    },
    {
      key: "outdent",
      label: "Decrease indent",
      icon: "indent-decrease",
      group: "indent",
      shortcut: "Shift-Tab",
      run: indentItems(-1),
    },
    {
      key: "indent",
      label: "Increase indent",
      icon: "indent-increase",
      group: "indent",
      shortcut: "Tab",
      run: indentItems(1),
    },
    {
      key: "align",
      label: "Align",
      group: "align",
      icon: "align-left",
      items: ALIGNMENTS,
      current: (s) => alignmentAt(s),
    },
    sort,
  ],
  floating: [turnInto],
  inputRules: [
    // The editor escapes what it types (`- ` comes in as `\- `): these make it Typst's markers. `* `
    // is Markdown's bullet; `1. ` is Typst's own numbered item already.
    { match: /^(\s*)\\[-*][ ~]$/, run: marker(() => "- ") },
    { match: /^(\s*)\\\+[ ~]$/, run: marker(() => "+ ") },
    // `# ` and `## ` as in Markdown, `= ` and `== ` as in Typst: headings.
    { match: /^(\s*)((?:\\#)+)[ ~]$/, run: marker((m) => `${"=".repeat((m[2] as string).length / 2)} `) },
    { match: /^(\s*)\\(=+)[ ~]$/, run: marker((m) => `${"=".repeat((m[2] as string).length)} `) },
  ],
});

/** An input rule's command: the typed shortcut becomes a heading's or list's marker. */
function marker(insert: (match: RegExpExecArray) => string): InputRule["run"] {
  return (_state, line) => {
    const indent = line.match[1] ?? "";
    const at = line.from + indent.length;
    const text = insert(line.match);
    return {
      edits: [{ from: at, to: line.to, insert: text }],
      selection: { anchor: at + text.length, head: at + text.length },
    };
  };
}

/** Tables, equations, page breaks and dividers in the insert menu. @beta */
export const insertPlugin: EditorPlugin = createEditorPlugin({
  key: "insert",
  components: [
    { name: "table", label: "Table", icon: "table", controls: "table" },
    {
      name: "image",
      label: "Image",
      icon: "image",
      params: [
        {
          name: "width",
          label: "Width",
          type: "length",
          help: "Like 50% or 6cm. Empty: its own size, at most the column's.",
        },
        { name: "alt", label: "Description", type: "text", help: "What it shows, for screen readers." },
      ],
    },
    {
      name: "figure",
      label: "Figure",
      icon: "image",
      params: [{ name: "caption", label: "Caption", type: "content" }],
    },
    // Names only, for their bars: what the insert menu calls them.
    { name: "line", label: "Divider", icon: "minus" },
    { name: "pagebreak", label: "Page break", icon: "file-plus" },
  ],
  insert: [
    {
      key: "table",
      label: "Table",
      description: "A table with a header row",
      icon: "table",
      group: "Basic",
      keywords: ["grid"],
      run: insertBlock(tableTemplate(3, 3)),
    },
    {
      key: "equation",
      label: "Equation",
      description: "A formula on its own line",
      icon: "radical",
      group: "Basic",
      keywords: ["math", "formula", "fraction", "root"],
      run: insertBlock("$ x $"),
    },
    {
      key: "inline-equation",
      label: "Inline equation",
      description: "A formula in the text",
      icon: "sigma",
      group: "Basic",
      keywords: ["math", "formula", "fraction", "root"],
      run: insertInline("$x$"),
    },
    {
      key: "divider",
      label: "Divider",
      description: "A horizontal line",
      icon: "minus",
      group: "Basic",
      keywords: ["line", "rule", "hr"],
      run: insertBlock("#line(length: 100%)"),
    },
    {
      key: "page-break",
      label: "Page break",
      description: "Start a new page",
      icon: "file-plus",
      group: "Basic",
      keywords: ["new page"],
      // The caret on the new page, on an empty line, as a word processor's page break leaves it.
      run: insertBlock("#pagebreak()\n\n{{cursor}}~"),
    },
    // What the toolbar turns a line into, for who looks for it after a `/`.
    ...BLOCK_TYPES.filter((t) => t.type.kind === "heading" && t.type.level <= 3).map((t) => ({
      key: `block-${t.label}`,
      label: t.label,
      description:
        t.label === "Heading 1" ? "A section's title" : t.label === "Heading 2" ? "A part's title" : "A smaller title",
      icon: t.icon,
      group: "Basic",
      keywords: ["title", "section"],
      run: setBlockType(t.type),
    })),
    {
      key: "bulleted-list",
      label: "Bulleted list",
      description: "A list with bullets",
      icon: "list",
      group: "Basic",
      keywords: ["bullet", "points", "items"],
      run: setBlockType({ kind: "list" }),
    },
    {
      key: "numbered-list",
      label: "Numbered list",
      description: "A list with numbers",
      icon: "list-ordered",
      group: "Basic",
      keywords: ["ordered", "steps"],
      run: setBlockType({ kind: "enum" }),
    },
  ],
});

/** The editor's own plugins, in toolbar order. @beta */
export const basicPlugins: readonly EditorPlugin[] = [blocksPlugin, marksPlugin, insertPlugin];

/** Plugins in the order they see keys, typed text and pastes: by priority, then as given. @internal */
export const byPriority = (plugins: readonly EditorPlugin[]): EditorPlugin[] =>
  plugins
    .map((p, i) => [p, i] as const)
    .sort((a, b) => (b[0].priority ?? 0) - (a[0].priority ?? 0) || a[1] - b[1])
    .map(([p]) => p);

/** A plugin's key bindings: its keymap, then its shortcuts. */
export const bindingsOf = (plugin: EditorPlugin): [string, readonly EditorCommand[]][] => [
  ...Object.entries(plugin.keymap ?? {}).map(
    ([k, c]) => [k, typeof c === "function" ? [c] : c] as [string, readonly EditorCommand[]],
  ),
  ...Object.entries(plugin.shortcuts ?? {}).map(([k, c]) => [k, [c]] as [string, readonly EditorCommand[]]),
];

/**
 * Shortcut names as event keys match them: `Mod-b` against a keydown. Modifiers: `Mod` (⌘ on Apple
 * platforms, else Ctrl), `Ctrl`, `Alt`, `Shift`, `Meta`, and `Word` (⌥ on Apple, else Ctrl).
 * @beta
 */
export const matchesShortcut = (shortcut: string, event: KeyboardEvent, apple: boolean): boolean => {
  const parts = shortcut.split("-");
  let key = parts.pop() as string;
  if (key === "" && shortcut.endsWith("--")) key = "-";
  const mods = new Set(parts.map((p) => p.toLowerCase()));
  const has = (m: string) => mods.has(m);
  const ctrl = has("ctrl") || (!apple && (has("mod") || has("word")));
  const meta = has("meta") || (apple && has("mod"));
  const alt = has("alt") || (apple && has("word"));
  if (ctrl !== event.ctrlKey || meta !== event.metaKey || alt !== event.altKey) return false;
  if (has("shift") !== event.shiftKey) return false;
  // Named keys (`Enter`, `Tab`) as written, by any case.
  if (event.key.toLowerCase() === key.toLowerCase()) return true;
  // Shift and Alt change `event.key` (Shift-8 is `*`, Alt-1 on a Mac `¡`): compare the physical key.
  const code = event.code;
  if (/^[0-9]$/.test(key)) return code === `Digit${key}`;
  if (/^[a-z]$/i.test(key)) return code === `Key${key.toUpperCase()}`;
  if (key === ",") return code === "Comma";
  if (key === ".") return code === "Period";
  if (key === "\\") return code === "Backslash";
  return false;
};

/** A component's form fields as the plugin wrote them. @beta */
export type { EditorParamSpec };
