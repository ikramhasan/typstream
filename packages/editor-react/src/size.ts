// The font size field (− [11] +) and what the pages show at the selection, and the zoom's steps.

import type { EditorView, ToolbarItem } from "@typstream/editor-core";
import { useState } from "react";
import { useReadyView } from "./context";
import type { Zoom } from "./editor";
import { useEditorFrame } from "./hooks";

/**
 * The size (points) and font family the pages have at the selection: of the glyph before the
 * caret, or of every glyph selected (`null` where they differ). What the toolbar shows where the
 * source names none (Typst's 11pt, a template's).
 * @beta
 */
export const laidOutText = (view: EditorView): { size: number | null; font: string | null } | null => {
  const layout = view.layout;
  if (!layout) return null;
  const { from, to } = view.state;
  const a = view.layoutOffset(from);
  const b = view.layoutOffset(to);
  // Text of the document, not math's own fonts.
  const text = layout.glyphs.filter((g) => g.from >= 0 && !(g.flags & 2));
  let picked = text.filter((g) => (from === to ? false : g.from >= a && g.to <= b));
  if (from === to || picked.length === 0) {
    // The glyph the caret follows, else the one it precedes.
    let before = null as (typeof text)[number] | null;
    let after = null as (typeof text)[number] | null;
    for (const g of text) {
      if (g.to <= a && (!before || g.to > before.to || (g.to === before.to && g.from >= before.from))) before = g;
      if (g.from >= a && (!after || g.from < after.from)) after = g;
    }
    const one = before ?? after;
    picked = one ? [one] : [];
  }
  if (picked.length === 0) return null;
  const first = picked[0] as (typeof text)[number];
  const size = picked.every((g) => Math.abs(g.size - first.size) < 0.05) ? Math.round(first.size * 10) / 10 : null;
  const font = picked.every((g) => g.font === first.font) && first.font ? first.font : null;
  return { size, font };
};

/** A size in points from what the source or the field has: `12pt`, `12`, `12.5`. */
const points = (value: string | null): number | null => {
  const m = /^\s*(\d+(?:\.\d+)?)\s*(pt)?\s*$/.exec(value ?? "");
  return m ? Number(m[1]) : null;
};

const SIZE_MIN = 1;
const SIZE_MAX = 400;

/** One point up or down, as word processors step it. @beta */
export const stepSize = (size: number, by: 1 | -1): number =>
  Math.min(SIZE_MAX, Math.max(SIZE_MIN, by > 0 ? Math.floor(size) + 1 : Math.ceil(size) - 1));

/**
 * The selection's font one point bigger or smaller (Ctrl+Shift+. and Ctrl+Shift+,), from the size
 * the toolbar shows; whether the editor has a size field to do it with.
 * @beta
 */
export const stepFontSize = (view: EditorView, by: 1 | -1): boolean => {
  const item = view.plugins.flatMap((p) => p.toolbar ?? []).find((i) => i.picker?.kind === "size");
  if (!item?.picker) return false;
  const size = points(item.picker.value(view.state, view.schema)) ?? laidOutText(view)?.size ?? 11;
  return view.run(item.picker.apply(`${stepSize(size, by)}pt`));
};

/** What {@link useFontSize} returns. @beta */
export interface FontSize {
  /** What the field shows: what is being typed, else the size at the selection (the source's, else the pages'). */
  readonly value: string;
  /** For the field's `onChange`. */
  setDraft(value: string): void;
  /** The size at the selection, `null` where the selection has several. */
  readonly size: number | null;
  /** Sets the size (points), clamped; the keys back in the document unless `focusDocument` is false. */
  apply(size: number | null, focusDocument?: boolean): void;
  /** One point up or down from what the field shows. */
  step(by: 1 | -1): void;
  /** The sizes to list under the field: each with whether it is the size at the selection. */
  readonly options: readonly { label: string; size: number; active: boolean }[];
  /** Whether the list shows (while the field has the focus). */
  readonly listOpen: boolean;
  /** Shows or hides the list (closed, what was typed is dropped). */
  setListOpen(open: boolean): void;
  /** Leaves what was typed and closes the list, the keys back in the document (Escape). */
  cancel(): void;
  /** For the field: Enter applies what was typed, Escape cancels, Up and Down step. */
  onKeyDown(event: React.KeyboardEvent<HTMLInputElement>): void;
}

/**
 * The font size field of a size picker (`item.picker.kind === "size"`): − and + around a field with
 * the size at the selection, the sizes listed under it while it has the focus.
 * @beta
 */
export const useFontSize = (item: ToolbarItem): FontSize => {
  const view = useReadyView();
  useEditorFrame(view);
  const picker = item.picker as NonNullable<ToolbarItem["picker"]>;
  const explicit = points(picker.value(view.state, view.schema));
  const shown = explicit ?? laidOutText(view)?.size ?? null;
  const label = shown === null ? "" : String(shown);
  const [draft, setDraftState] = useState<string | null>(null);
  const [listOpen, setListOpen] = useState(false);
  const apply = (size: number | null, focusDocument = true) => {
    setDraftState(null);
    setListOpen(false);
    if (size === null) return;
    const value = `${Math.round(Math.min(SIZE_MAX, Math.max(SIZE_MIN, size)) * 10) / 10}pt`;
    view.run(picker.apply(value));
    if (focusDocument) view.focus();
  };
  const step = (by: 1 | -1) => {
    const base = points(draft) ?? shown ?? 11;
    apply(stepSize(base, by), false);
  };
  const cancel = () => {
    setDraftState(null);
    setListOpen(false);
    view.focus();
  };
  return {
    value: draft ?? label,
    setDraft: setDraftState,
    size: shown,
    apply,
    step,
    options: picker.options.flatMap((o) => {
      const size = points(o.value);
      return o.value === null || size === null ? [] : [{ label: o.label, size, active: size === shown }];
    }),
    listOpen,
    setListOpen: (open) => {
      if (!open) setDraftState(null);
      setListOpen(open);
    },
    cancel,
    onKeyDown: (e) => {
      if (e.key === "Enter") apply(points(draft ?? label));
      else if (e.key === "Escape") cancel();
      else if (e.key === "ArrowUp" || e.key === "ArrowDown") step(e.key === "ArrowUp" ? 1 : -1);
      else return;
      e.preventDefault();
      e.stopPropagation();
    },
  };
};

/** The zoom menu's steps: Fit, then percentages of the pages' size. @beta */
export const ZOOMS: readonly Zoom[] = ["fit", 0.5, 0.75, 0.9, 1, 1.25, 1.5, 2];

/** A zoom as the menu says it: `Fit`, `125%`. @beta */
export const zoomLabel = (zoom: Zoom): string => (zoom === "fit" ? "Fit" : `${Math.round(zoom * 100)}%`);
