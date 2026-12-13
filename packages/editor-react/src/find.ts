// Find and replace (Ctrl+F, Ctrl+H): the search the editor highlights on the pages, and what a find
// bar does with it.

import {
  type EditorSchema,
  type EditorState,
  type FindMatch,
  type FindOptions,
  findMatches,
  replaceAll,
  replaceMatch,
} from "@typstream/editor-core";
import { type CSSProperties, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useEditorRef } from "./context";
import type { FindSession } from "./editor";
import { useEditorFrame } from "./hooks";
import { paneOf } from "./place";

/** What the find bar searches for, read by the highlights it draws. @beta */
export interface FindState {
  /** The text searched for, as the pages show it. */
  query: string;
  /** Match case, whole words. */
  options: FindOptions;
  /** The match the bar is on (its start), drawn as the current one. */
  current: number | null;
}

/** Matches of a search at a state, worked out once a state (the bar and the highlights ask alike). */
const found = new WeakMap<EditorState, { key: string; matches: FindMatch[] }>();

/** Where a search is in `state`. @beta */
export const matchesIn = (state: EditorState, schema: EditorSchema, find: FindState): FindMatch[] => {
  if (!find.query) return [];
  const key = JSON.stringify([find.query, find.options]);
  const hit = found.get(state);
  if (hit?.key === key) return hit.matches;
  const matches = findMatches(state, find.query, find.options, schema);
  found.set(state, { key, matches });
  return matches;
};

/** What {@link useFindBar} returns. @beta */
export interface FindBar {
  /** The search. */
  readonly query: string;
  /** Searches for `query`: the first match after the caret selected. */
  setQuery(query: string): void;
  /** The search's options: match case, whole words. */
  readonly options: FindOptions;
  /** Turns an option on or off (match case, whole words). */
  toggleOption(option: keyof FindOptions): void;
  /** Every match of the search, in the document's order. */
  readonly matches: readonly FindMatch[];
  /** The match the bar is on, `-1` for none. */
  readonly index: number;
  /** `3 of 12`, `No results`, or nothing before a search. */
  readonly count: string;
  /** To the next (`1`) or previous (`-1`) match, round at the ends, selected. */
  next(by: 1 | -1): void;
  /** Whether the replace row shows. */
  readonly replacing: boolean;
  /** Shows or hides the replace row. */
  setReplacing(replacing: boolean): void;
  /** What the replace field holds. */
  readonly replacement: string;
  /** For the replace field's `onChange`. */
  setReplacement(text: string): void;
  /** Replaces the match the bar is on, then goes on to the next. */
  replaceOne(): void;
  /** Replaces every match, one undo step. */
  replaceAll(): void;
  /** Closes the bar, the keys back in the document with the match selected. */
  close(): void;
  /** For the search field: it takes the keys, its text selected, when the bar opens (again). */
  readonly fieldRef: React.RefObject<HTMLInputElement | null>;
  /** Where the bar goes: under the fixed toolbar, at the pane's right (fixed). */
  readonly style: CSSProperties;
}

/**
 * The find bar's state and actions while `editor.find` is open (Ctrl+F; with its replace row,
 * Ctrl+H): matches highlighted on the pages, the one it is on selected. A UI renders the bar while
 * `editor.find` is set, keyed on `editor.find.opened` so its field takes the keys again when it is
 * opened again.
 * @beta
 */
export const useFindBar = (): FindBar => {
  const editor = useEditorRef();
  const session = editor.find as FindSession;
  const view = editor.view;
  useEditorFrame(view);
  const field = useRef<HTMLInputElement>(null);
  const [replacement, setReplacement] = useState("");
  // Unplaced until measured, but focusable (a hidden element isn't, and its field takes the keys at once).
  const [style, setStyle] = useState<CSSProperties>({ opacity: 0 });
  const find = session.find;
  const setFind = (f: FindState) => editor.setFind({ ...session, find: f });
  const matches = view ? matchesIn(view.state, view.schema, find) : [];
  const index = useMemo(() => {
    if (matches.length === 0) return -1;
    return matches.findIndex((m) => m.from === find.current);
  }, [matches, find.current]);
  // Opened (again, Ctrl+F while open): the field has the keys, its text selected.
  useEffect(() => {
    field.current?.focus();
    field.current?.select();
  }, []);
  // Under the fixed toolbar, at the pane's right.
  useLayoutEffect(() => {
    if (!view) return;
    const place = () => {
      const pane = paneOf(view);
      setStyle({
        position: "fixed",
        top: pane.top + 8,
        left: Math.max(pane.left + 8, pane.right - 8 - 380),
        width: Math.min(380, pane.right - pane.left - 16),
      });
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [view]);
  const go = (m: FindMatch | undefined) => {
    if (!m || !view) return;
    setFind({ ...find, current: m.from });
    view.run(() => ({ edits: [], selection: { anchor: m.from, head: m.to } }));
    view.redraw();
  };
  const next = (by: 1 | -1) => {
    if (matches.length === 0 || !view) return;
    let to: number;
    if (index >= 0) to = (index + by + matches.length) % matches.length;
    else {
      // From the caret: the first match after it, or the last before it.
      const head = view.state.selection.head;
      const after = matches.findIndex((m) => m.from >= head);
      to = by > 0 ? (after < 0 ? 0 : after) : (after <= 0 ? matches.length : after) - 1;
    }
    go(matches[to]);
  };
  const setQuery = (query: string) => {
    if (!view) return;
    const head = view.state.from;
    const matchesNow = findMatches(view.state, query, find.options, view.schema);
    const first = matchesNow.find((m) => m.from >= head) ?? matchesNow[0];
    setFind({ ...find, query, current: first?.from ?? null });
    if (first) view.run(() => ({ edits: [], selection: { anchor: first.from, head: first.to } }));
    view.redraw();
  };
  const toggleOption = (option: keyof FindOptions) => {
    setFind({ ...find, options: { ...find.options, [option]: !find.options[option] }, current: null });
    view?.redraw();
  };
  const replaceOne = () => {
    if (!view) return;
    const m = matches[index] ?? matches.find((x) => x.from >= view.state.from) ?? matches[0];
    if (!m) return;
    const tr = replaceMatch(m, replacement)(view.state, view.schema);
    if (!tr) return;
    view.dispatch(tr);
    // On to the next one after what was put in.
    const rest = findMatches(view.state, find.query, find.options, view.schema);
    const after = rest.find((x) => x.from >= view.state.selection.head) ?? rest[0];
    setFind({ ...find, current: after?.from ?? null });
    if (after) view.run(() => ({ edits: [], selection: { anchor: after.from, head: after.to } }));
    view.redraw();
  };
  const replaceEvery = () => {
    if (!view) return;
    if (view.run(replaceAll(find.query, replacement, find.options))) setFind({ ...find, current: null });
    view.redraw();
  };
  const count =
    find.query === ""
      ? ""
      : matches.length === 0
        ? "No results"
        : `${index >= 0 ? index + 1 : "–"} of ${matches.length}`;
  return {
    query: find.query,
    setQuery,
    options: find.options,
    toggleOption,
    matches,
    index,
    count,
    next,
    replacing: session.replace && !editor.readOnly,
    setReplacing: (replace) => editor.setFind({ ...session, replace }),
    replacement,
    setReplacement,
    replaceOne,
    replaceAll: replaceEvery,
    close: editor.closeFind,
    fieldRef: field,
    style,
  };
};
