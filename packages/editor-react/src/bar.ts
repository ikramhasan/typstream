// The bar over the component at the selection: its name as a teacher says it, its choices, yes/no
// and numbers, Settings (a form for the rest of its arguments), the field that opens on its own
// (`EditorComponentSpec.field`: a formula), table rows and columns, Delete. Positioned from the
// component's box on the page (`EditorView.boxesOf`), inside the part of the window that shows the
// pages (`paneOf`).

import type { EditorParamSpec } from "@typstream/core";
import {
  addColumn,
  addRow,
  type Component,
  type ComponentSpec,
  deleteBlock,
  deleteColumn,
  deleteRow,
  deleteTable,
  type EditorView,
  type TableModel,
  tableAt,
} from "@typstream/editor-core";
import { type CSSProperties, type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useReadyView } from "./context";
import { onBar, specOf } from "./form";
import { useEditorFrame, usePlacement } from "./hooks";
import { type Box, barMoved, paneOf, placeBar, registerBar, unionOf } from "./place";

/** What {@link useComponentBar} returns. @beta */
export interface ComponentBar {
  /** The component at the selection (innermost), `null` for none: no bar. */
  readonly component: Component | null;
  /** Its spec from the plugins. */
  readonly spec: ComponentSpec | undefined;
  /** Its name as a teacher says it (never the Typst function's): `Multiple choice`. */
  readonly label: string;
  /** Its icon's name (lucide's), `square` where its spec has none. */
  readonly icon: string;
  /** Parameters shown on the bar: choices, yes/no, numbers. */
  readonly barParams: readonly EditorParamSpec[];
  /** Parameters in its Settings form: texts, lengths, lists. */
  readonly formParams: readonly EditorParamSpec[];
  /** The parameter whose field opens on its own (a click on it, Enter): a formula's. */
  readonly field: EditorParamSpec | undefined;
  /** Whether the Settings form is open. */
  readonly settings: boolean;
  /** Opens or closes the Settings form. */
  setSettings(open: boolean): void;
  /** Whether the field is open; while it is, the bar is in its panel (not shown on its own). */
  readonly fieldOpen: boolean;
  /** Opens or closes the field (the bar is in its panel while it is open). */
  setFieldOpen(open: boolean): void;
  /** The table the selection is in, where the component is one (`controls: "table"`). */
  readonly table: TableModel | null;
  /** Runs a table command (`addRow("below")`, `deleteColumn`), the keys back in the document. */
  run(command: Parameters<EditorView["run"]>[0]): void;
  /** Deletes the component (a table whole) and the line it leaves. */
  remove(): void;
  /** For the bar's element: it is measured to be placed. */
  readonly ref: RefObject<HTMLDivElement | null>;
  /**
   * Where the bar goes (fixed): above the component, below it where there is no room above, inside
   * the pane; hidden while it is scrolled out of view or while the field is open.
   */
  readonly style: CSSProperties;
  /** Whether the component is in view (the bar, its form and its field show). */
  readonly shown: boolean;
  /** What the Settings form and the field are placed by: the component and the bar together. */
  anchor(): Box | null;
}

/**
 * The bar by the component at the selection. Another component closes its form, and opens its field
 * if it has one and a click selected it (not a key: a Backspace that selects a formula before deleting
 * it would go on to delete in its field). A click on the component already selected, or Enter on one
 * selected with the keys, opens the field too.
 * @beta
 */
export const useComponentBar = (): ComponentBar => {
  const view = useReadyView();
  useEditorFrame(view);
  const component = view.components()[0] ?? null;
  const spec = component ? specOf(view, component.name) : undefined;
  const [settings, setSettings] = useState(false);
  const params = spec?.params ?? [];
  // Choices, yes/no and numbers on the bar; the field that opens on its own (`field`) by itself;
  // the rest (texts, lengths, lists) in Settings.
  const field = spec?.field !== undefined ? params.find((p) => p.name === spec.field) : undefined;
  const barParams = params.filter((p) => p !== field && onBar(p));
  const formParams = params.filter((p) => p !== field && !onBar(p));
  const [fieldOpen, setFieldOpen] = useState(false);
  const bar = useRef<HTMLDivElement>(null);
  const key = component ? `${component.name}@${component.from}` : null;
  /** The pages were pressed after the last key: a component selected by a click opens its field. */
  const pressed = useRef(false);
  useEffect(() => {
    const el = view.element;
    const onDown = () => {
      pressed.current = true;
    };
    // Enter on a component selected with the keys opens its field (as on an equation).
    const onKey = (e: KeyboardEvent) => {
      pressed.current = false;
      const c = view.components()[0];
      const s = c ? specOf(view, c.name) : undefined;
      if (e.key !== "Enter" || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey || !s?.field) return;
      if (!view.state.selection.node || view.state.from !== c?.from || view.state.to !== c.to) return;
      e.preventDefault();
      e.stopPropagation();
      setFieldOpen(true);
    };
    // A click on the component already selected (its field closed by Escape) opens the field again:
    // the selection doesn't change, so the effect on another component below doesn't run.
    const win = el.ownerDocument.defaultView as Window;
    const onUp = (e: PointerEvent) => {
      if (e.button !== 0) return;
      const before = view.state.selection;
      win.setTimeout(() => {
        const c = view.components()[0];
        const s = c ? specOf(view, c.name) : undefined;
        const { selection } = view.state;
        if (!c || !s?.field || !selection.node || view.state.from !== c.from || view.state.to !== c.to) return;
        if (before.anchor === selection.anchor && before.head === selection.head && before.node) setFieldOpen(true);
      }, 0);
    };
    el.addEventListener("pointerdown", onDown, true);
    el.addEventListener("pointerup", onUp, true);
    el.addEventListener("keydown", onKey, true);
    return () => {
      el.removeEventListener("pointerdown", onDown, true);
      el.removeEventListener("pointerup", onUp, true);
      el.removeEventListener("keydown", onKey, true);
    };
  }, [view]);
  // Another component closes the form, and opens its field if it has one and a click selected it.
  // A click on what a package draws selects once the pages are laid out again (`refine`), after no key.
  // biome-ignore lint/correctness/useExhaustiveDependencies: on another component
  useEffect(() => {
    setSettings(false);
    setFieldOpen(!!field && pressed.current);
  }, [key]);
  /** Where the bar goes now, from the view as it is. */
  const measure = useCallback(() => {
    const c = view.components()[0];
    const el = bar.current;
    if (!c || !el) return null;
    const box = unionOf(view.boxesOf(c.from, c.to));
    if (!box) return undefined;
    const pane = paneOf(view);
    // Measured at the width it may take: a table's bar wraps in an editor narrower than its row.
    const maxWidth = Math.max(pane.right - pane.left, 0);
    el.style.maxWidth = `${maxWidth}px`;
    const size = { width: el.offsetWidth, height: el.offsetHeight };
    return { ...placeBar(box, size, pane), ...size, maxWidth };
  }, [view]);
  const placed = usePlacement(measure);
  /** The field is open, and the bar is in its panel (one popup, not two): nothing to keep clear of. */
  const merged = useRef(false);
  merged.current = fieldOpen && !!field;
  // What keeps clear of the bar (the floating toolbar) is placed again when it moves, whichever renders first.
  const where = placed ? `${placed.left},${placed.top},${placed.hidden},${merged.current},${!!component}` : "";
  // biome-ignore lint/correctness/useExhaustiveDependencies: on the bar's place
  useLayoutEffect(() => barMoved(view), [view, where]);
  // What must stay clear of the bar (the floating toolbar) asks where it is, whichever is placed first.
  useLayoutEffect(
    () =>
      registerBar(view, () => {
        if (merged.current) return null;
        const at = measure();
        return at && !at.hidden
          ? { left: at.left, top: at.top, right: at.left + at.width, bottom: at.top + at.height }
          : null;
      }),
    [view, measure],
  );
  // The form by the component, not over it: under it, or above the bar where there is no room under.
  const anchor = useCallback((): Box | null => {
    const c = view.components()[0];
    const at = merged.current ? undefined : bar.current?.getBoundingClientRect();
    return unionOf([...(c ? view.boxesOf(c.from, c.to) : []), ...(at ? [at] : [])]);
  }, [view]);
  const table =
    component && spec?.controls === "table" ? tableAt(view.state, view.state.selection.head, view.schema) : null;
  const run = (command: Parameters<EditorView["run"]>[0]) => {
    view.run(command);
    view.focus();
  };
  const shown = !!placed && !placed.hidden;
  // With its field open, the bar is in the field's panel: measured still (it says whether the
  // component is in view), but not shown.
  const style: CSSProperties =
    placed && shown && !merged.current
      ? { position: "fixed", left: placed.left, top: placed.top, maxWidth: placed.maxWidth }
      : { position: "fixed", left: 0, top: 0, visibility: "hidden", pointerEvents: "none" };
  return {
    component,
    spec,
    label: spec?.label ?? "Component",
    icon: spec?.icon ?? "square",
    barParams,
    formParams,
    field,
    settings,
    setSettings,
    fieldOpen,
    setFieldOpen,
    table,
    run,
    remove: () => {
      if (table) return run(deleteTable);
      if (!component) return;
      view.run(deleteBlock(component.from, component.to));
      view.focus();
    },
    ref: bar,
    style,
    shown,
    anchor,
  };
};

/** Table commands for a bar's buttons, by what they do. @beta */
export const tableCommands = {
  addRowAbove: addRow("above"),
  addRowBelow: addRow("below"),
  addColumnLeft: addColumn("left"),
  addColumnRight: addColumn("right"),
  deleteRow,
  deleteColumn,
} as const;

/** A ➕ at a table's edge. @beta */
export interface TableEdge {
  /** Where it goes (fixed), its size included. */
  style: CSSProperties;
  /** Adds the row (or column) after the last. */
  add(): void;
}

/** What {@link useTableEdges} returns. @beta */
export interface TableEdges {
  /** The ➕ on the table's bottom border (a row after the last), `null` while it is out of view. */
  readonly row: TableEdge | null;
  /** The ➕ on its right border (a column after the last). */
  readonly column: TableEdge | null;
}

/** ➕ at a table's bottom and right edges, while the selection is in it: a row after the last, a column after the last. @beta */
export const useTableEdges = (): TableEdges => {
  const view = useReadyView();
  const table = tableAt(view.state, view.state.selection.head, view.schema);
  const at = usePlacement(() => {
    if (!table) return null;
    // The table as it is drawn: its cells' box, not the line it stands on.
    const box = unionOf(view.boxesOf(table.from, table.to));
    if (!box) return null;
    const pane = paneOf(view);
    // Smaller in a narrow editor, where a full-size one covers a cell's text.
    const size = pane.right - pane.left < 420 ? 16 : 20;
    const inPane = (left: number, top: number) =>
      top >= pane.top && top + size <= pane.bottom && left >= pane.left - size && left + size <= pane.right + size;
    // On the table's bottom and right borders, not over the text after it.
    const row = { left: (box.left + box.right) / 2 - size / 2, top: box.bottom - size / 2 };
    const column = { left: box.right - size / 2, top: (box.top + box.bottom) / 2 - size / 2 };
    return {
      size,
      row: inPane(row.left, row.top) ? row : null,
      column: inPane(column.left, column.top) ? column : null,
    };
  });
  if (!table || !at) return { row: null, column: null };
  const inLast = (row: number, column: number) => {
    const cell = table.ranges[row]?.[column];
    if (cell) view.select({ anchor: cell.from + 1, head: cell.from + 1 });
  };
  const edge = (place: { left: number; top: number } | null, add: () => void): TableEdge | null =>
    place && {
      style: { position: "fixed", ...place, width: at.size, height: at.size },
      add: () => {
        add();
        view.focus();
      },
    };
  return {
    row: edge(at.row, () => {
      inLast(table.cells.length - 1, 0);
      view.run(addRow("below"));
    }),
    column: edge(at.column, () => {
      inLast(0, table.columns - 1);
      view.run(addColumn("right"));
    }),
  };
};
