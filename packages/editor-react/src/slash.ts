// The insert menu (the toolbar's Insert) and the slash menu (`/` where a word could start), from the
// plugins' insert items: tables, equations, page breaks, a plugin's components. Searchable, by
// label, description, group and keywords.

import { diffEdit } from "@typstream/core";
import {
  canType,
  type EditorState,
  type EditorView,
  type InsertItem,
  isEmptyLine,
  type Selection,
} from "@typstream/editor-core";
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useEditorRef, useReadyView } from "./context";
import { useEditorFrame } from "./hooks";
import { SEL } from "./keys";

/**
 * How well an item matches what was typed after `/`, lower first, `null` for no match: its name's
 * start, a word of its name, its name, its keywords, its group, its description. "num" finds
 * Number line before a question "numbered" in its description.
 * @beta
 */
export const rank = (item: InsertItem, query: string): number | null => {
  const q = query.trim().toLowerCase();
  if (!q) return 0;
  // Numbers alone name nothing (not Heading 2): `/2 = 0.5` is a sum.
  if (!/\p{L}/u.test(q)) return null;
  const label = item.label.toLowerCase();
  if (label.startsWith(q)) return 0;
  if (label.split(/\s+/).some((w) => w.startsWith(q))) return 1;
  if (label.includes(q)) return 2;
  if ((item.keywords ?? []).some((k) => k.toLowerCase().includes(q))) return 3;
  if (item.group?.toLowerCase().includes(q)) return 4;
  if (item.description?.toLowerCase().includes(q)) return 5;
  return null;
};

/**
 * The item a list's key moves the highlight to, of `count`: Down and Up go round at the ends, Home
 * and End to the first and the last. `null` for another key.
 * @beta
 */
export const moveHighlight = (key: string, index: number, count: number): number | null => {
  if (count === 0) return null;
  if (key === "ArrowDown") return (index + 1) % count;
  if (key === "ArrowUp") return (index + count - 1) % count;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  return null;
};

/** The items a query finds, best first. @beta */
export const searchInserts = (items: readonly InsertItem[], query: string): InsertItem[] =>
  items
    .map((item, i) => ({ item, i, r: rank(item, query) }))
    .filter((x): x is { item: InsertItem; i: number; r: number } => x.r !== null)
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .map((x) => x.item);

/**
 * Scrolls a list's highlighted entry (`[data-highlighted]`) into view once it is drawn: the arrow
 * keys reach past what the popover shows.
 * @beta
 */
export const revealHighlighted = (list: HTMLElement | null): void => {
  requestAnimationFrame(() => list?.querySelector("[data-highlighted]")?.scrollIntoView({ block: "nearest" }));
};

/** The plugins' insert items. @beta */
export const insertItemsOf = (view: EditorView): InsertItem[] => view.plugins.flatMap((p) => p.insert ?? []);

/** What {@link useInsertSearch} returns. @beta */
export interface InsertSearch {
  /** What the search field holds. */
  readonly query: string;
  /** For the search field's `onChange` (the highlight goes back to the first). */
  setQuery(query: string): void;
  /** What the query finds, best first. */
  readonly found: readonly InsertItem[];
  /** The highlighted item's index in `found`. */
  readonly highlighted: number;
  /** Highlights an item (the pointer over it). */
  setHighlighted(index: number): void;
  /** Inserts an item at the caret, the keys back in the document. */
  insert(item: InsertItem): void;
  /** For the search field: the arrows, Home and End move the highlight, Enter inserts it, Tab closes. */
  onKeyDown(event: ReactKeyboardEvent): void;
  /** For the list (it scrolls the highlighted entry, `[data-highlighted]`, into view). */
  readonly listRef: RefObject<HTMLDivElement | null>;
}

/**
 * The insert menu's searchable list: a field filters the plugins' insert items (`items`, default
 * all of them); Enter inserts the highlighted one. `onDone` closes the menu.
 * @beta
 */
export const useInsertSearch = (onDone: () => void, items?: readonly InsertItem[]): InsertSearch => {
  const view = useReadyView();
  const all = useMemo(() => items ?? insertItemsOf(view), [items, view]);
  const [query, setQueryState] = useState("");
  const [highlighted, setHighlighted] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const found = useMemo(() => searchInserts(all, query), [all, query]);
  const insert = (item: InsertItem) => {
    onDone();
    view.run(item.run);
    view.focus();
  };
  return {
    query,
    setQuery: (q) => {
      setQueryState(q);
      setHighlighted(0);
    },
    found,
    highlighted,
    setHighlighted,
    insert,
    onKeyDown: (e) => {
      const to = moveHighlight(e.key, Math.min(highlighted, found.length - 1), found.length);
      if (to !== null) setHighlighted(to);
      else if (e.key === "Enter") {
        const item = found[highlighted];
        if (item) insert(item);
      } else if (e.key === "Tab") onDone();
      else return;
      revealHighlighted(list.current);
      e.preventDefault();
    },
    listRef: list,
  };
};

/**
 * Keeps the caret drawn (still) where an item will go while `open`: the insert menu's search has the
 * keyboard, and the document would hide its caret.
 * @beta
 */
export const useKeepCaret = (open: boolean): void => {
  const view = useEditorRef().view;
  useEffect(() => {
    if (!open || !view) return;
    view.element.setAttribute("data-typstream-inserting", "");
    return () => view.element.removeAttribute("data-typstream-inserting");
  }, [open, view]);
};

/**
 * A slash menu's line as it was before its `/` was typed: what the item chosen is inserted into,
 * in place of the `/` and what was typed after it.
 * @beta
 */
export interface SlashSession {
  /** Where the line starts. */
  lineStart: number;
  /** The line: empty, an empty line's `~`, or the text the `/` is typed into. */
  line: string;
  /** How much text follows the line: its end moves as the filter is typed. */
  after: number;
  /** The selection when the `/` was typed. */
  selection: Selection;
  /** In a line of text: how much of the line is before the `/`, and how much after the caret. */
  within?: { before: number; after: number };
}

/** Whether a caret at `at` is in the document's text: not in a formula, raw text or code. */
const inText = (state: EditorState, at: number): boolean => {
  if (!canType(state, at)) return false;
  for (let node: EditorState["tree"] | undefined = state.tree; node; ) {
    if (node.kind === "Raw" || node.kind === "Equation") return false;
    node = node.children.find((k) => k.from < at && at < k.to);
  }
  return true;
};

/**
 * The session a `/` typed at the caret starts: on an empty line, or where a word could start in a
 * line of text (at its start, after a space, at the start of a cell or a list item). Inside a word
 * (`1/2`, `and/or`), an address or a formula the `/` is text.
 * @beta
 */
export const slashSession = (state: EditorState): SlashSession | null => {
  const { text, selection } = state;
  if (selection.anchor !== selection.head) return null;
  const at = selection.head;
  const lineStart = text.lastIndexOf("\n", at - 1) + 1;
  const end = text.indexOf("\n", at);
  const lineEnd = end < 0 ? text.length : end;
  const line = text.slice(lineStart, lineEnd);
  const session = { lineStart, line, after: text.length - lineEnd, selection };
  // An empty line, or one holding only an empty line's `~`.
  if (line.trim() === "" || (line.trim() === "~" && isEmptyLine(text, lineStart + line.indexOf("~")))) return session;
  const before = text[at - 1];
  // A cell's or a content's start is its `[` (not an escaped one, which is text).
  const starts = at === lineStart || before === " " || before === "\t" || (before === "[" && text[at - 2] !== "\\");
  if (!starts || !inText(state, at)) return null;
  return { ...session, within: { before: at - lineStart, after: lineEnd - at } };
};

/**
 * What is typed after a session's `/`, as the teacher typed it (the editor escapes it in the
 * source): the menu's filter. `null` once the line isn't the `/` and a filter with the caret in it.
 * @beta
 */
export const slashQuery = (state: EditorState, session: SlashSession): string | null => {
  const { text, selection } = state;
  const lineEnd = text.length - session.after;
  const from = session.lineStart + (session.within?.before ?? 0);
  const to = lineEnd - (session.within?.after ?? 0);
  if (selection.anchor !== selection.head || selection.head <= from || selection.head > to) return null;
  // What is before the `/` in its line is as it was.
  if (session.within && text.slice(session.lineStart, from) !== session.line.slice(0, session.within.before))
    return null;
  const typed = (session.within ? /^\\?\/(.*)$/ : /^[ \t]*\\?\/(.*)$/).exec(text.slice(from, to));
  return typed ? (typed[1] as string).replace(/\\(.)/g, "$1") : null;
};

/** What {@link useSlashMenu} returns. @beta */
export interface SlashMenu {
  /** Whether the menu shows: a `/` was typed for it, and what follows it finds something. */
  readonly open: boolean;
  /** What the filter typed after the `/` finds, best first. */
  readonly found: readonly InsertItem[];
  /** The highlighted item's index in `found`. */
  readonly highlighted: number;
  /** Highlights an item (the pointer over it). */
  setHighlighted(index: number): void;
  /** Puts the item in place of the `/` and its filter (one undo brings back what was typed). */
  insert(item: InsertItem): void;
  /** Closes the menu; the `/` stays as typed. */
  close(): void;
  /** Where the menu goes: at the caret's line, where the `/` is (it stays put as the filter is typed). */
  anchor(): DOMRect | null;
  /** For the list (it scrolls the highlighted entry, `[data-highlighted]`, into view). */
  readonly listRef: RefObject<HTMLDivElement | null>;
}

/**
 * The slash menu: the insert items at the caret, filtered by what is typed after the `/`. The
 * typing is the document's, so a `/` that wasn't meant for the menu stays as typed: the menu goes
 * when nothing matches (for good at a space, `/2 = 0.5`), on Escape and on a press outside it. Up, Down, Home, End and
 * Enter are the menu's while it shows.
 * @beta
 */
export const useSlashMenu = (): SlashMenu => {
  const editor = useEditorRef();
  const { view, slash: session, closeSlash: onClose, slashKeys: keys } = editor;
  useEditorFrame(view);
  const items = useMemo(() => (view ? insertItemsOf(view) : []), [view]);
  const list = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState({ query: "", index: 0 });
  const shown = useRef(at);
  shown.current = at;
  const query = view && session ? slashQuery(view.state, session) : null;
  const found = query === null ? [] : searchInserts(items, query);
  const over =
    !!session && (!view?.focused || query === null || /^\s/.test(query) || (found.length === 0 && /\s/.test(query)));
  useEffect(() => {
    if (over) onClose();
  }, [over, onClose]);
  // A new session starts at the top, its anchor where its `/` is.
  const left = useRef<number | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: on a new session
  useEffect(() => {
    left.current = null;
    setAt({ query: "", index: 0 });
  }, [session]);

  /** The item in place of the `/` and its filter, as one change: one undo brings back what was typed. */
  const insert = useCallback(
    (item: InsertItem) => {
      if (!view || !session) return;
      onClose();
      const { state } = view;
      const before = state.apply({
        edits: [{ from: session.lineStart, to: state.text.length - session.after, insert: session.line }],
        selection: session.selection,
      }).state;
      const tr = item.run(before, view.schema);
      const next = tr ? before.apply(tr).state : before;
      const edit = diffEdit(state.text, next.text);
      view.dispatch({ edits: edit ? [edit] : [], selection: next.selection });
      view.focus();
    },
    [view, session, onClose],
  );

  // The keys read the view, not the last render: Enter comes right after a filter's last letter.
  useLayoutEffect(() => {
    if (!view || !session) return;
    keys.current = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return false;
      const q = slashQuery(view.state, session);
      const matches = q === null || /^\s/.test(q) ? [] : searchInserts(items, q);
      const n = matches.length;
      // Nothing shown: the keys are the document's, and Escape says the `/` was text.
      if (n === 0) {
        if (e.key === "Escape") onClose();
        return false;
      }
      const index = shown.current.query === q ? Math.min(shown.current.index, n - 1) : 0;
      const move = (to: number) => {
        shown.current = { query: q as string, index: to };
        setAt(shown.current);
        revealHighlighted(list.current);
      };
      const to = moveHighlight(e.key, index, n);
      if (to !== null) move(to);
      else if (e.key === "Enter") insert(matches[index] as InsertItem);
      else if (e.key === "Escape") onClose();
      else return false;
      return true;
    };
    return () => {
      keys.current = null;
    };
  }, [keys, view, session, items, insert, onClose]);

  const anchor = useCallback(() => {
    if (!view) return null;
    const caret = view.element.querySelector(".typstream-editor-caret")?.getBoundingClientRect();
    // No caret drawn (the document lost the focus): where it was.
    if (!caret?.height) return null;
    const host = view.element.getBoundingClientRect().left;
    left.current ??= caret.left - host;
    return new DOMRect(host + left.current, caret.top, 0, caret.height);
  }, [view]);
  const open = !!session && !over && found.length > 0;
  // A press anywhere but the menu closes it, a toolbar's too (its buttons keep the document's focus).
  useEffect(() => {
    if (!open) return;
    const doc = list.current?.ownerDocument ?? document;
    const press = (e: PointerEvent) => {
      // The menu: the chrome the list is in (its layer), else the list; a UI without `listRef` keeps it open.
      const menu = list.current?.closest(SEL.chrome) ?? list.current;
      if (menu && !menu.contains(e.target as Node)) onClose();
    };
    doc.addEventListener("pointerdown", press, true);
    return () => doc.removeEventListener("pointerdown", press, true);
  }, [open, onClose]);
  return {
    open,
    found,
    highlighted: at.query === query ? Math.min(at.index, Math.max(found.length - 1, 0)) : 0,
    setHighlighted: (i) => setAt({ query: query ?? "", index: i }),
    insert,
    close: onClose,
    anchor,
    listRef: list,
  };
};
