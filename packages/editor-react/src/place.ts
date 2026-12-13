// Where the chrome goes over the pages: the part of the window that shows them (the pane), and a
// bar's place by what it belongs to, inside that pane. The component's bar and the floating toolbar
// both ask here, so neither covers the fixed toolbar, leaves the editor, or lies over the other.

import type { EditorView } from "@typstream/editor-core";
import { SEL } from "./keys";

/** A rectangle in client coordinates. @beta */
export interface Box {
  /** Its left edge, px from the window's. */
  left: number;
  /** Its top edge, px from the window's. */
  top: number;
  /** Its right edge, px from the window's left. */
  right: number;
  /** Its bottom edge, px from the window's top. */
  bottom: number;
}

/** Between a bar and what it belongs to. */
export const BAR_GAP = 6;

/**
 * What of the window shows the pages: inside every ancestor that clips them, under the fixed
 * toolbar (the element with `useFixedToolbar`'s props), and within the editor's own box (the element
 * with `useTypstEditor`'s `rootProps`) and the window (8px in from the window's sides). What the
 * chrome over the pages stays inside: menus, bars, forms.
 * @beta
 */
export const paneOf = (view: EditorView): Box => {
  let top = 0;
  let bottom = window.innerHeight;
  const body = view.element.ownerDocument.body;
  for (let el = view.element.parentElement; el && el !== body; el = el.parentElement) {
    if (getComputedStyle(el).overflowY === "visible") continue;
    const r = el.getBoundingClientRect();
    top = Math.max(top, r.top);
    bottom = Math.min(bottom, r.bottom);
  }
  const root = view.element.closest(SEL.root) ?? view.element;
  const fixed = [...root.querySelectorAll(SEL.toolbar)].find((t) => t.closest(SEL.root) === root);
  if (fixed) top = Math.max(top, fixed.getBoundingClientRect().bottom);
  const r = root.getBoundingClientRect();
  return { top, bottom, left: Math.max(r.left, 8), right: Math.min(r.right, window.innerWidth - 8) };
};

/** The box around some rectangles; `null` for none. @beta */
export const unionOf = (rects: readonly Box[]): Box | null => {
  if (rects.length === 0) return null;
  return {
    left: Math.min(...rects.map((r) => r.left)),
    top: Math.min(...rects.map((r) => r.top)),
    right: Math.max(...rects.map((r) => r.right)),
    bottom: Math.max(...rects.map((r) => r.bottom)),
  };
};

/** Whether two boxes share any area. @beta */
export const overlaps = (a: Box, b: Box): boolean =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/**
 * A bar's place by `box` (its component): above it; below it where there is no room above (the
 * component is at the pane's top); else at the pane's top, over a component taller than the pane.
 * Its left edge is the component's, kept inside the pane. `hidden` once the component is scrolled
 * out of the pane.
 * @beta
 */
export const placeBar = (
  box: Box,
  size: { width: number; height: number },
  pane: Box,
): { left: number; top: number; hidden: boolean } => {
  const floor = pane.top + 4;
  let top = box.top - size.height - BAR_GAP;
  if (top < floor) top = box.bottom + BAR_GAP + size.height <= pane.bottom - 4 ? box.bottom + BAR_GAP : floor;
  const left = Math.max(pane.left, Math.min(box.left, pane.right - size.width));
  return { left, top, hidden: box.bottom <= pane.top || box.top >= pane.bottom };
};

/**
 * A popover's place by `anchor`, inside `pane`: below it, or above where there is no room below
 * (`prefer` the other way round), its left edge the anchor's, never outside the pane or the window.
 * @beta
 */
export const placePopover = (
  anchor: Box,
  size: { width: number; height: number },
  pane: Box,
  prefer: "below" | "above" = "below",
): { left: number; top: number } => {
  const vh = window.innerHeight;
  const below = anchor.bottom + BAR_GAP;
  const above = anchor.top - size.height - BAR_GAP;
  let top = prefer === "below" ? below : above;
  if (prefer === "below" && below + size.height > vh - 8 && above > 8) top = above;
  if (prefer === "above" && above < 8) top = below;
  top = Math.max(8, Math.min(top, vh - size.height - 8));
  const left = Math.max(pane.left, Math.min(anchor.left, pane.right - size.width));
  return { left, top };
};

const bars = new WeakMap<EditorView, () => Box | null>();

/** Says where a view's component bar is (or will be, once placed); what it returns takes it back. */
export const registerBar = (view: EditorView, measure: () => Box | null): (() => void) => {
  bars.set(view, measure);
  return () => {
    if (bars.get(view) === measure) bars.delete(view);
  };
};

/** The component bar's box now, for what must stay clear of it; `null` when none shows. */
export const componentBarBox = (view: EditorView): Box | null => bars.get(view)?.() ?? null;

const barMoves = new WeakMap<EditorView, Set<() => void>>();

/** Calls `listener` when the view's component bar moves, comes or goes; what it returns stops it. */
export const onBarMoved = (view: EditorView, listener: () => void): (() => void) => {
  const set = barMoves.get(view) ?? new Set<() => void>();
  barMoves.set(view, set);
  set.add(listener);
  return () => set.delete(listener);
};

/** Says the view's component bar moved: what keeps clear of it (the floating toolbar) is placed again. */
export const barMoved = (view: EditorView): void => {
  for (const listener of barMoves.get(view) ?? []) listener();
};
