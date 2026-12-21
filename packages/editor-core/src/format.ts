// What a word processor's toolbar does besides marks and blocks: text styles (Normal text, Title,
// Heading 1–6, as Google Docs lists them), find and replace over the text the pages show, copying
// formatting from one passage to another (the paint format brush) or clearing it, changing the
// case of letters, and sorting paragraphs or a list's items (Word's Change Case and Sort).

import { diffEdit, type TextEdit } from "@typstream/core";
import type { SyntaxNode } from "@typstream/syntax";
import { blockType, setBlockType } from "./blocks";
import {
  blocksAround,
  canType,
  chain,
  DEFAULT_SCHEMA,
  deleteSelection,
  type EditorSchema,
  insertText,
  unitsFor,
} from "./commands";
import { type Mark, markValue, setMark } from "./marks";
import { type EditorState, mapThrough, type Selection, type Transaction } from "./state";
import { type Block, blocksOf, callArgs, calleeName, pathAt } from "./tree";
import { type Unit, wordAt } from "./units";

// ---------------------------------------------------------------------------
// Text styles

/**
 * A paragraph's style, as a word processor's style menu lists them: `normal` text, the document's
 * `title` (Typst's `#title[…]`), or a heading's level, 1 to 6.
 * @beta
 */
export type TextStyle = "normal" | "title" | 1 | 2 | 3 | 4 | 5 | 6;

/** The `#title[…]` the selection is in: its hash, call and content's markup. */
const titleAround = (state: EditorState): { hash: SyntaxNode; call: SyntaxNode; inner: SyntaxNode } | null => {
  const text = state.text;
  const path = pathAt(state.tree, state.from, -1);
  for (let i = path.length - 1; i >= 1; i--) {
    const n = path[i] as SyntaxNode;
    if (n.kind !== "FuncCall" || n.to < state.to || calleeName(n, text) !== "title") continue;
    const inner = callArgs(n, text)?.trailing[0]?.children.find((k) => k.kind === "Markup");
    const hash = (path[i - 1] as SyntaxNode).children.find((k) => k.kind === "Hash" && k.to === n.from);
    if (inner && hash) return { hash, call: n, inner };
  }
  return null;
};

/** The style of the paragraph the caret is in; `null` where there is none (a list's item, code). @beta */
export const textStyleAt = (state: EditorState, schema: EditorSchema = DEFAULT_SCHEMA): TextStyle | null => {
  if (titleAround(state)) return "title";
  const type = blockType(state, schema);
  if (type?.kind === "heading") return Math.min(Math.max(type.level, 1), 6) as TextStyle;
  return type?.kind === "paragraph" ? "normal" : null;
};

/**
 * Gives the paragraphs the selection touches `style`. A title is one paragraph in `#title[…]`
 * (Typst's, which the document's outline and metadata know); out of one, the text is the
 * paragraph or heading the style makes.
 * @beta
 */
export const setTextStyle =
  (style: TextStyle) =>
  (state: EditorState, schema: EditorSchema = DEFAULT_SCHEMA): Transaction | null => {
    const title = titleAround(state);
    if (style === "title") {
      if (title) return null;
      // A heading or an item first becomes a paragraph; then the paragraph the caret is in is wrapped.
      const type = blockType(state, schema);
      if (!type) return null;
      const plain = type.kind === "paragraph" ? null : setBlockType({ kind: "paragraph" })(state, schema);
      const mid = plain ? state.apply(plain).state : state;
      const { blocks } = blocksAround(mid, mid.from, schema, mid.to);
      const touched = blocks.filter((b) => b.to >= mid.from && b.from <= mid.to);
      const first = touched[0];
      const last = touched[touched.length - 1];
      // One paragraph, or several written as one title; never a component or a list.
      if (!first || !last || touched.some((b) => b.kind !== "paragraph")) return null;
      const end = Math.max(last.to, Math.min(mid.to, pastSpaces(mid.text, last.to)));
      const open = "#title[";
      const tr: Transaction = {
        edits: [
          { from: first.from, to: first.from, insert: open },
          { from: end, to: end, insert: "]" },
        ],
        selection: shift(mid.selection, first.from, open.length, end),
      };
      return plain ? chain(state, mid, tr) : tr;
    }
    // Out of the title first, then the paragraph or heading.
    let mid = state;
    let unwrap: Transaction | null = null;
    if (title) {
      const { hash, call, inner } = title;
      unwrap = {
        edits: [
          { from: hash.from, to: inner.from, insert: "" },
          { from: inner.to, to: call.to, insert: "" },
        ],
        selection: {
          anchor: unwrapped(state.selection.anchor, hash.from, inner.from, inner.to),
          head: unwrapped(state.selection.head, hash.from, inner.from, inner.to),
        },
      };
      mid = state.apply(unwrap).state;
    }
    const type = style === "normal" ? ({ kind: "paragraph" } as const) : ({ kind: "heading", level: style } as const);
    const current = blockType(mid, schema);
    const same =
      current?.kind === type.kind &&
      (type.kind !== "heading" || (current.kind === "heading" && current.level === type.level));
    const tr = same ? null : setBlockType(type)(mid, schema);
    if (!tr) return unwrap;
    return unwrap ? chain(state, mid, tr) : tr;
  };

const pastSpaces = (text: string, at: number): number => {
  let to = at;
  while (text[to] === " " || text[to] === "\t") to++;
  return to;
};

/** A selection after `length` characters went in at `at` and `]` at `end`. */
const shift = (s: Selection, at: number, length: number, end: number): Selection => {
  const map = (p: number) => (p >= at ? p + length : p) + (p > end ? 1 : 0);
  return { anchor: map(s.anchor), head: map(s.head) };
};

/** An offset after a call's opening `[hashFrom, innerFrom)` and its closing after `innerTo` went. */
const unwrapped = (p: number, hashFrom: number, innerFrom: number, innerTo: number): number => {
  if (p <= hashFrom) return p;
  if (p <= innerFrom) return hashFrom;
  const inside = Math.min(p, innerTo) - innerFrom + hashFrom;
  return inside;
};

// ---------------------------------------------------------------------------
// Find and replace

/** How {@link findMatches} compares. @beta */
export interface FindOptions {
  /** Upper and lower case differ (default: they don't). */
  matchCase?: boolean;
  /** Only whole words match. */
  wholeWord?: boolean;
}

/** Where a search found its text: a range of the source. @beta */
export interface FindMatch {
  /** Start in the source. */
  from: number;
  /** End in the source. */
  to: number;
}

/** What an equation or a component's code shows in the text searched: nothing a query can hold. */
const OBJECT = String.fromCharCode(0xfffc);

/** What a char unit shows: an escape's character, a shorthand's. */
const SHORTHANDS: Record<string, string> = { "~": " ", "--": "–", "---": "—", "...": "…", "-?": "" };

const shown = (u: Unit, text: string): string => {
  if (u.kind === "space") return " ";
  if (u.kind === "break") return "\n";
  if (u.kind !== "char") return OBJECT;
  const s = text.slice(u.from, u.to);
  if (s.length === 2 && s[0] === "\\") return s[1] as string;
  if (s.startsWith("\\u{")) {
    const code = Number.parseInt(s.slice(3, -1), 16);
    return Number.isFinite(code) ? String.fromCodePoint(code) : s;
  }
  return SHORTHANDS[s] ?? s;
};

const WORD = /[\p{L}\p{N}\p{M}_]/u;

/**
 * Where `query` is in the text the document shows (escapes and shorthands as they show, markup
 * left out, so `#strong[wor]d` has `word`), in source order. Matches don't reach across an
 * equation or a component's code.
 * @beta
 */
export const findMatches = (
  state: EditorState,
  query: string,
  options: FindOptions = {},
  schema: EditorSchema = DEFAULT_SCHEMA,
): FindMatch[] => {
  if (!query) return [];
  const units = unitsFor(state, schema);
  const fold = (s: string) => (options.matchCase ? s : s.toLowerCase());
  // The visible text, and which unit each of its UTF-16 units came from.
  let visible = "";
  const owner: number[] = [];
  units.forEach((u, i) => {
    let s = shown(u, state.text);
    // Lower case of the same length, so offsets stay the unit's.
    const folded = fold(s);
    if (folded.length === s.length) s = folded;
    visible += s;
    for (let k = 0; k < s.length; k++) owner.push(i);
  });
  const needle = fold(query);
  const out: FindMatch[] = [];
  for (let at = visible.indexOf(needle); at >= 0; at = visible.indexOf(needle, at + Math.max(needle.length, 1))) {
    const end = at + needle.length;
    if (options.wholeWord && (WORD.test(visible[at - 1] ?? "") || WORD.test(visible[end] ?? ""))) continue;
    const a = units[owner[at] as number] as Unit;
    const b = units[owner[end - 1] as number] as Unit;
    // Not into a component's code, nor over an equation.
    if (visible.slice(at, end).includes(OBJECT)) continue;
    out.push({ from: a.from, to: b.to });
  }
  return out;
};

/**
 * Replaces one match with `replacement`, typed as text is (escaped, through the marks around it).
 * `null` where it can't be (the match is gone).
 * @beta
 */
export const replaceMatch =
  (match: FindMatch, replacement: string) =>
  (state: EditorState, schema: EditorSchema = DEFAULT_SCHEMA): Transaction | null => {
    if (match.to > state.text.length) return null;
    const selected = state.select({ anchor: match.from, head: match.to });
    // Nothing: deleted as Backspace deletes the selection, so marks the match only partly covers keep their delimiters.
    const tr = replacement === "" ? deleteSelection(selected, schema) : insertText(replacement)(selected, schema);
    return tr ? chain(state, selected, tr) : null;
  };

/**
 * Replaces every match of `query` with `replacement`: one change, one step of the history. `null`
 * when there is none.
 * @beta
 */
export const replaceAll =
  (query: string, replacement: string, options: FindOptions = {}) =>
  (state: EditorState, schema: EditorSchema = DEFAULT_SCHEMA): Transaction | null => {
    const matches = findMatches(state, query, options, schema);
    if (matches.length === 0) return null;
    let end = state;
    // From the last, so the earlier ones' offsets hold.
    for (const m of [...matches].reverse()) {
      const tr = replaceMatch(m, replacement)(end, schema);
      if (tr) end = end.apply(tr).state;
    }
    const edit = diffEdit(state.text, end.text);
    if (!edit) return null;
    const at = mapThrough(state.selection.head, [edit], 1);
    return { edits: [edit], selection: { anchor: at, head: at } };
  };

// ---------------------------------------------------------------------------
// Copying and clearing formatting

/**
 * The marks paint format copies and clear formatting takes off: bold, italic, underline,
 * strikethrough, sub- and superscript, the text's colour, size and font, and its highlight. (Not a
 * link: that is where the words go, not how they look.)
 * @beta
 */
export const FORMAT_MARKS: readonly Mark[] = [
  { name: "strong" },
  { name: "emph" },
  { name: "underline" },
  { name: "strike" },
  { name: "sub" },
  { name: "super" },
  { name: "text", arg: "fill" },
  { name: "text", arg: "size" },
  { name: "text", arg: "font" },
  { name: "highlight", arg: "fill" },
];

/** How a passage looks: the {@link FORMAT_MARKS} on it, with their values. @beta */
export type TextFormat = readonly { mark: Mark; value: string | true }[];

/** The range a format command works on: the selection, or the word at the caret. */
const target = (state: EditorState, schema: EditorSchema): EditorState => {
  if (!state.empty || state.selection.node) return state;
  const word = wordAt(unitsFor(state, schema), state.text, state.selection.head);
  return word.from < word.to ? state.select({ anchor: word.from, head: word.to }) : state;
};

/** The format at the selection, or at the caret: what paint format copies. @beta */
export const formatAt = (state: EditorState, schema: EditorSchema = DEFAULT_SCHEMA): TextFormat =>
  FORMAT_MARKS.flatMap((mark) => {
    const value = markValue(state, mark, state.from, state.to, schema);
    return value === null ? [] : [{ mark, value }];
  });

/** Units the caret steps over in text: characters and spaces. */
const textUnits = (state: EditorState, schema: EditorSchema, from: number, to: number): Unit[] =>
  unitsFor(state, schema).filter((u) => (u.kind === "char" || u.kind === "space") && u.from >= from && u.to <= to);

/**
 * Runs commands one after another on what each left, over `range` (the selection, or the word at
 * the caret of `state`): one transaction, or `null` if none changed the text. A caret keeps its
 * place among the word's characters, however the marks around them were written again.
 */
const steps = (
  state: EditorState,
  range: EditorState,
  schema: EditorSchema,
  commands: ((s: EditorState, schema: EditorSchema) => Transaction | null)[],
): Transaction | null => {
  let end = range;
  for (const command of commands) {
    const tr = command(end, schema);
    if (tr) end = end.apply(tr).state;
  }
  const edit = diffEdit(state.text, end.text);
  if (!edit) return null;
  if (!state.empty) return { edits: [edit], selection: end.selection };
  const head = state.selection.head;
  const before = textUnits(state, schema, range.from, head).length;
  const after = textUnits(end, schema, end.from, end.to);
  const at = after[before]?.from ?? end.to;
  return { edits: [edit], selection: { anchor: at, head: at } };
};

/**
 * Takes the formatting off the selection, or off the word at the caret: plain text in the
 * paragraph's own style. Links and the paragraph's style (a heading) stay.
 * @beta
 */
export const clearFormatting = (state: EditorState, schema: EditorSchema = DEFAULT_SCHEMA): Transaction | null => {
  if (state.selection.node) return null;
  const range = target(state, schema);
  if (range.empty) return null;
  return steps(
    state,
    range,
    schema,
    FORMAT_MARKS.map((m) => setMark(m, null)),
  );
};

/**
 * Gives the selection, or the word at the caret, `format` (copied by {@link formatAt}): its own
 * formatting goes first, so it looks like the passage the format came from.
 * @beta
 */
export const applyFormat =
  (format: TextFormat) =>
  (state: EditorState, schema: EditorSchema = DEFAULT_SCHEMA): Transaction | null => {
    if (state.selection.node) return null;
    const range = target(state, schema);
    if (range.empty || !canType(range, range.from)) return null;
    return steps(state, range, schema, [
      ...FORMAT_MARKS.map((m) => setMark(m, null)),
      ...format.map(({ mark, value }) => setMark(mark, value)),
    ]);
  };

// ---------------------------------------------------------------------------
// Changing case

/**
 * A case Word's Change Case menu gives text: `sentence` (the first letter of each sentence a
 * capital, the others small), `lower`, `upper`, `title` (Capitalize Each Word) and `toggle` (each
 * letter the other case).
 * @beta
 */
export type TextCase = "sentence" | "lower" | "upper" | "title" | "toggle";

/** A letter of text written as itself: not an escape, a shorthand, a link or a quote. */
const LETTER = /^\p{L}\p{M}*$/u;
/** What keeps a word going: `don't` and `well-known` are one word each (`Don't`, `Well-known`). */
const IN_WORD = /^[\p{N}'’-]$/u;
/** Where a sentence ends, before a space. */
const SENTENCE_END = /^[.!?]$/;

/**
 * Where the blocks in `[from, to]` start, sorted: paragraphs, list items (nested ones too), headings, and
 * the paragraphs inside a component set as a block (a table's cells). Not inside a call amid a paragraph's
 * text (edu's blank, a footnote, a link): its words go on the paragraph's sentence. Each markup's blocks
 * once, so a selection over a whole document costs its length.
 */
const blockStarts = (state: EditorState, schema: EditorSchema, from: number, to: number): number[] => {
  const starts: number[] = [];
  const inline = (name: string) => schema.inline.has(name);
  /** The markups under `node`, not under one of theirs. */
  const inner = (node: SyntaxNode) => {
    for (const child of node.children) {
      if (child.to < from || child.from > to) continue;
      if (child.kind === "Markup") markup(child);
      else inner(child);
    }
  };
  const markup = (node: SyntaxNode) => {
    for (const b of blocksOf(node, state.text, inline)) {
      if (b.to < from || b.from > to) continue;
      starts.push(b.from);
      if (b.kind !== "paragraph" && b.node) inner(b.node);
    }
  };
  markup(state.tree);
  return starts.sort((x, y) => x - y);
};

/**
 * Changes the case of the letters in the selection, or in the word at the caret, as Word's Change
 * Case does: only the text's own letters, never markup or code (a mark's name, a link's address, an
 * equation). The selection stays on the same letters.
 * @beta
 */
export const changeCase =
  (to: TextCase) =>
  (state: EditorState, schema: EditorSchema = DEFAULT_SCHEMA): Transaction | null => {
    if (state.selection.node) return null;
    const range = target(state, schema);
    if (range.empty) return null;
    const edits: TextEdit[] = [];
    // The selection's start begins a sentence and a word, as in Word.
    let sentence = true;
    let word = true;
    let ended = false;
    // Word's paragraphs each begin a sentence: here each block (paragraph, item, heading, cell).
    const starts = blockStarts(state, schema, range.from, range.to);
    let next = 0;
    /** Where the last text ended: a block starting between it and the next begins a sentence. */
    let after = -1;
    for (const u of unitsFor(state, schema)) {
      if (u.from < range.from || u.to > range.to) continue;
      const s = state.text.slice(u.from, u.to);
      if (u.kind === "char") {
        let crossed = false;
        for (; next < starts.length && (starts[next] as number) <= u.from; next++)
          crossed ||= (starts[next] as number) >= after;
        if (crossed) {
          sentence = word = true;
          ended = false;
        }
        after = u.to;
      }
      if (u.kind === "char" && LETTER.test(s)) {
        const upper = s.toUpperCase();
        const lower = s.toLowerCase();
        const next =
          to === "upper"
            ? upper
            : to === "lower"
              ? lower
              : to === "toggle"
                ? s === upper
                  ? lower
                  : upper
                : (to === "title" ? word : sentence)
                  ? upper
                  : lower;
        if (next !== s) edits.push({ from: u.from, to: u.to, insert: next });
        sentence = word = ended = false;
      } else if (u.kind === "char") {
        if (SENTENCE_END.test(s)) ended = true;
        // A number begins a sentence as a word does (`3.5 pears`), and goes on after a full stop in it.
        else if (/^\p{N}$/u.test(s)) sentence = ended = false;
        // A closing quote or bracket after a full stop keeps the sentence ended.
        if (!IN_WORD.test(s)) word = true;
      } else {
        word = true;
        if (u.kind === "break" || (u.kind === "space" && ended)) sentence = true;
        ended = false;
      }
    }
    return edits.length ? { edits } : null;
  };

// ---------------------------------------------------------------------------
// Sorting

/** Where a block's text starts: past a list item's marker (`- `, `1. `, `/ `), which stays where it is. */
const bodyFrom = (block: Block, text: string): number => {
  const node = block.node;
  if (!node || block.kind === "heading" || block.kind === "expression") return block.from;
  const marker = node.children[0];
  if (!marker) return block.from;
  let at = marker.to;
  while (text[at] === " " || text[at] === "\t") at++;
  return Math.min(at, block.to);
};

/** What a range shows, for comparing: escapes and shorthands as they show, markup left out. */
const shownIn = (state: EditorState, schema: EditorSchema, from: number, to: number): string =>
  unitsFor(state, schema)
    .filter((u) => u.from >= from && u.to <= to)
    .map((u) => shown(u, state.text))
    .join("")
    .trim();

/** Kinds of blocks Sort reorders: paragraphs, or the items of a list. */
const SORTABLE = new Set<Block["kind"]>(["paragraph", "list", "enum", "term"]);

/** The blocks Sort reorders at `state`: of one kind, two or more, in one markup. */
const sortable = (state: EditorState, schema: EditorSchema): Block[] | null => {
  const { from, to } = state;
  const path = pathAt(state.tree, from, 1);
  const inline = (name: string) => schema.inline.has(name);
  for (let i = path.length - 1; i >= 0; i--) {
    const markup = path[i] as SyntaxNode;
    if (markup.kind !== "Markup" || markup.from > from || markup.to < to) continue;
    const blocks = blocksOf(markup, state.text, inline);
    const hits = blocks.filter((b) => (from === to ? b.from <= from && from <= b.to : b.from < to && b.to > from));
    if (hits.length >= 2) {
      const kind = (hits[0] as Block).kind;
      return SORTABLE.has(kind) && hits.every((b) => b.kind === kind) ? hits : null;
    }
    // In one item of a list: the whole list, the items before and after it of its kind.
    const item = hits.length === 1 && hits[0]?.kind !== "paragraph" ? (hits[0] as Block) : null;
    if (item && SORTABLE.has(item.kind)) {
      let a = blocks.indexOf(item);
      let b = a;
      while (a > 0 && blocks[a - 1]?.kind === item.kind) a--;
      while (b + 1 < blocks.length && blocks[b + 1]?.kind === item.kind) b++;
      return b > a ? blocks.slice(a, b + 1) : null;
    }
  }
  return null;
};

/**
 * Sorts the paragraphs the selection is in, or the items of the list it is in (all of it, at a
 * caret), by what they show: A to Z (`ascending`) or Z to A, numbers by their value, letters' case
 * and accents aside. Items keep their nested items; a numbered list keeps its numbers where they
 * are, and empty items stay where they are. `null` where they are in order already, or the selection
 * holds blocks of different kinds.
 * @beta
 */
export const sortBlocks =
  (order: "ascending" | "descending" = "ascending") =>
  (state: EditorState, schema: EditorSchema = DEFAULT_SCHEMA): Transaction | null => {
    if (state.selection.node) return null;
    const blocks = sortable(state, schema);
    if (!blocks) return null;
    // Empty items (`- `, what Enter leaves) stay where they are: their marker may have no space after it
    // for a body to follow (`-a` is no item), and Word leaves an empty paragraph out of a sort too.
    const bodies = blocks
      .map((b) => {
        const from = bodyFrom(b, state.text);
        return { from, to: b.to, text: state.text.slice(from, b.to), key: shownIn(state, schema, from, b.to) };
      })
      .filter((b) => b.text.trim() !== "");
    if (bodies.length < 2) return null;
    const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
    const sign = order === "ascending" ? 1 : -1;
    const sorted = [...bodies].sort((a, b) => sign * collator.compare(a.key, b.key));
    if (sorted.every((b, i) => b.text === bodies[i]?.text)) return null;
    const edits = bodies.map((b, i) => ({
      from: b.from,
      to: b.to,
      insert: (sorted[i] as (typeof bodies)[number]).text,
    }));
    const first = blocks[0] as Block;
    const last = blocks[blocks.length - 1] as Block;
    return { edits, selection: { anchor: first.from, head: last.to } };
  };
