// The fixed toolbar's tools around the plugins' items, as Google Docs has them: search (find and
// replace), print, paint format, zoom, the font size field, and inserting an image. The ones that
// act on more than the source (the files, the view, the printer) are `<TypstEditor>`'s, through
// `ToolbarActions`.

import {
  type EditorSchema,
  type EditorState,
  type EditorView,
  type FindMatch,
  type FindOptions,
  findMatches,
  replaceAll,
  replaceMatch,
  type ToolbarItem,
} from "@typstream/editor-core";
import { type CSSProperties, type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useViewFrame } from "./hooks";
import { paneOf } from "./place";
import type { ToolbarLayout } from "./toolbar";
import { Button, Caret, keepFocus, Layer, type MenuEntry, MenuList, Popover, REPLACE_KEY, usePopup } from "./ui";

/** How the pages are scaled: a factor, or to the editor's width. @beta */
export type Zoom = number | "fit";

/** The paint format brush: the format it carries, and whether it stays after one use. */
export interface Paint {
  sticky: boolean;
}

/** What the fixed toolbar's tools do, given by `<TypstEditor>`. */
export interface ToolbarActions {
  /** Opens find (and replace). */
  find(replace: boolean): void;
  /** Prints the document (its PDF). */
  print(): void;
  /** Whether a print is being prepared. */
  printing: boolean;
  zoom: Zoom;
  setZoom(zoom: Zoom): void;
  /** The brush, if it is picked up. */
  paint: Paint | null;
  /** Picks the brush up with the selection's format (or puts it down); `sticky` keeps it for more than one use. */
  togglePaint(sticky: boolean): void;
  /** Inserts an image file at the caret, `null` without a way to keep its file. */
  uploadImage: ((file: File) => void) | null;
  /** Inserts an image by its address, `null` without a resolver for addresses. */
  imageByUrl: ((url: string) => void) | null;
  /** The app's layout of the fixed toolbar (`TypstEditorProps.toolbarItems`), if it has one. */
  layout?: ToolbarLayout | ((defaults: ToolbarLayout) => ToolbarLayout);
}

// ---------------------------------------------------------------------------
// What the pages show at the selection

/**
 * The size (points) and font family the pages have at the selection: of the glyph before the
 * caret, or of every glyph selected (`null` where they differ). What the toolbar shows where the
 * source names none (Typst's 11pt, a template's).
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

/** One point up or down, as word processors step it. */
export const stepSize = (size: number, by: 1 | -1): number =>
  Math.min(SIZE_MAX, Math.max(SIZE_MIN, by > 0 ? Math.floor(size) + 1 : Math.ceil(size) - 1));

/**
 * The selection's font one point bigger or smaller (Ctrl+Shift+. and Ctrl+Shift+,), from the size
 * the toolbar shows; whether the editor has a size field to do it with.
 */
export const stepFontSize = (view: EditorView, by: 1 | -1): boolean => {
  const item = view.plugins.flatMap((p) => p.toolbar ?? []).find((i) => i.picker?.kind === "size");
  if (!item?.picker) return false;
  const size = points(item.picker.value(view.state, view.schema)) ?? laidOutText(view)?.size ?? 11;
  return view.run(item.picker.apply(`${stepSize(size, by)}pt`));
};

// ---------------------------------------------------------------------------
// Font size

/**
 * The font size: − and + around a field with the size at the selection (the source's, else what
 * the pages show), the sizes listed under it while it has the focus. Enter applies what was typed.
 */
export const FontSize = ({
  item,
  view,
  disabled,
}: {
  item: ToolbarItem & { picker: NonNullable<ToolbarItem["picker"]> };
  view: EditorView;
  disabled?: boolean;
}) => {
  const { picker } = item;
  const explicit = points(picker.value(view.state, view.schema));
  const shown = explicit ?? laidOutText(view)?.size ?? null;
  const label = shown === null ? "" : String(shown);
  const [draft, setDraft] = useState<string | null>(null);
  const [listOpen, setListOpen] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLSpanElement>(null);
  const apply = (size: number | null, focusDocument = true) => {
    setDraft(null);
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
  const entries: MenuEntry[] = picker.options
    .filter((o) => o.value !== null)
    .map((o) => ({
      key: o.label,
      label: o.label,
      active: points(o.value) === shown,
      onSelect: () => apply(points(o.value)),
    }));
  return (
    <span ref={box} className="tse-size">
      <Button
        label="Decrease font size"
        icon="minus"
        shortcut="Mod-Shift-,"
        disabled={disabled}
        onClick={() => step(-1)}
      />
      <input
        ref={field}
        className="tse-size-field"
        aria-label={item.label}
        title={item.label}
        inputMode="decimal"
        disabled={disabled}
        value={draft ?? label}
        onFocus={(e) => {
          e.currentTarget.select();
          setListOpen(true);
        }}
        onBlur={() => {
          setDraft(null);
          setListOpen(false);
        }}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") apply(points(draft ?? label));
          else if (e.key === "Escape") {
            setDraft(null);
            setListOpen(false);
            view.focus();
          } else if (e.key === "ArrowUp" || e.key === "ArrowDown") step(e.key === "ArrowUp" ? 1 : -1);
          else return;
          e.preventDefault();
          e.stopPropagation();
        }}
      />
      <Button
        label="Increase font size"
        icon="plus"
        shortcut="Mod-Shift-."
        disabled={disabled}
        onClick={() => step(1)}
      />
      {listOpen && (
        <Popover
          anchor={() => field.current?.getBoundingClientRect() ?? null}
          onClose={() => setListOpen(false)}
          // Escape leaves the field as it was, the keys back in the document (the field's own handler is too late).
          onEscape={() => {
            setDraft(null);
            setListOpen(false);
            view.focus();
          }}
          ignore={box}
          role="presentation"
          className="tse-size-list"
        >
          <MenuList label="Font sizes" entries={entries} />
        </Popover>
      )}
    </span>
  );
};

// ---------------------------------------------------------------------------
// Zoom

const ZOOMS: Zoom[] = ["fit", 0.5, 0.75, 0.9, 1, 1.25, 1.5, 2];

const zoomLabel = (z: Zoom) => (z === "fit" ? "Fit" : `${Math.round(z * 100)}%`);

/** The zoom menu: Fit, or a percentage of the pages' size. */
export const ZoomMenu = ({ actions }: { actions: ToolbarActions }) => {
  const { open, button, close, toggle, anchor } = usePopup();
  return (
    <>
      <Button
        label="Zoom"
        name="Zoom"
        description={zoomLabel(actions.zoom)}
        buttonRef={button}
        expanded={open}
        onClick={toggle}
        className="tse-dropdown tse-zoom"
      >
        <span className="tse-dropdown-text">{zoomLabel(actions.zoom)}</span>
        <Caret />
      </Button>
      {open && (
        <Popover anchor={anchor} onClose={close} ignore={button} role="presentation">
          <ZoomKeys onClose={close}>
            <MenuList
              label="Zoom"
              entries={ZOOMS.map((z) => ({
                key: String(z),
                label: zoomLabel(z),
                active: z === actions.zoom,
                onSelect: () => {
                  close();
                  actions.setZoom(z);
                },
              }))}
            />
          </ZoomKeys>
        </Popover>
      )}
    </>
  );
};

/** The arrows through a short menu's entries (the zoom menu's). */
const ZoomKeys = ({ onClose, children }: { onClose: () => void; children: ReactNode }) => {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const all = [...(ref.current?.querySelectorAll<HTMLButtonElement>("button") ?? [])];
    (all.find((b) => b.hasAttribute("data-active")) ?? all[0])?.focus({ preventScroll: true });
  }, []);
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the keys of the menu's entries inside
    <div
      ref={ref}
      onKeyDown={(e) => {
        const all = [...(ref.current?.querySelectorAll<HTMLButtonElement>("button") ?? [])];
        const at = all.indexOf(e.target as HTMLButtonElement);
        const n = all.length;
        if (e.key === "ArrowDown") all[(at + 1) % n]?.focus();
        else if (e.key === "ArrowUp") all[(at + n - 1) % n]?.focus();
        else if (e.key === "Tab") onClose();
        else return;
        e.preventDefault();
      }}
    >
      {children}
    </div>
  );
};

// ---------------------------------------------------------------------------
// Paint format and print

/** The paint format brush: a click picks up the selection's format for one use, a double click for many. */
export const PaintButton = ({ actions }: { actions: ToolbarActions }) => (
  // A double click is two clicks first: the second puts the brush down, the double click picks it up to keep.
  // biome-ignore lint/a11y/noStaticElementInteractions: the button inside takes the keys
  <span
    className="tse-paint"
    onDoubleClick={() => {
      if (!actions.paint) actions.togglePaint(true);
    }}
  >
    <Button
      label="Paint format"
      icon="paint-roller"
      shortcut={["Mod-Alt-c", "Mod-Alt-v"]}
      active={!!actions.paint}
      onClick={() => actions.togglePaint(false)}
    />
  </span>
);

/** Prints `bytes` (a PDF) from a frame of its own, or opens it where a frame can't print one (Safari). */
export const printPdf = (bytes: Uint8Array, doc: Document = document): void => {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/pdf" }));
  const win = doc.defaultView as Window;
  const safari = /^((?!chrome|android|crios|fxios).)*safari/i.test(win.navigator.userAgent);
  if (safari) {
    win.open(url, "_blank", "noopener");
    win.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return;
  }
  const frame = doc.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  Object.assign(frame.style, { position: "fixed", right: "0", bottom: "0", width: "0", height: "0", border: "0" });
  frame.src = url;
  frame.addEventListener("load", () => {
    try {
      frame.contentWindow?.focus();
      frame.contentWindow?.print();
    } catch {
      win.open(url, "_blank", "noopener");
    }
    // The print dialog holds the frame while it is open: removed well after.
    win.setTimeout(() => {
      frame.remove();
      URL.revokeObjectURL(url);
    }, 60_000);
  });
  doc.body.append(frame);
};

// ---------------------------------------------------------------------------
// Image

/** Image types Typst reads. */
const IMAGE_TYPES = "image/png,image/jpeg,image/gif,image/svg+xml,image/webp";

/** The image menu: a file from the computer, or an image's address. */
export const ImageMenu = ({ actions, view }: { actions: ToolbarActions; view: EditorView }) => {
  const { open, button, close, toggle, anchor } = usePopup();
  const [asking, setAsking] = useState(false);
  const [url, setUrl] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const { uploadImage, imageByUrl } = actions;
  if (!uploadImage && !imageByUrl) return null;
  const entries: MenuEntry[] = [
    ...(uploadImage
      ? [
          {
            key: "upload",
            label: "Upload from computer",
            icon: "upload",
            onSelect: () => {
              close();
              input.current?.click();
            },
          },
        ]
      : []),
    ...(imageByUrl
      ? [
          {
            key: "url",
            label: "By URL",
            icon: "link",
            onSelect: () => setAsking(true),
          },
        ]
      : []),
  ];
  return (
    <>
      <Button
        label="Insert image"
        icon="image"
        buttonRef={button}
        expanded={open}
        onClick={() => {
          setAsking(false);
          setUrl("");
          toggle();
        }}
      />
      <input
        ref={input}
        type="file"
        accept={IMAGE_TYPES}
        hidden
        aria-hidden="true"
        tabIndex={-1}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) uploadImage?.(file);
          else view.focus();
        }}
      />
      {open && (
        <Popover
          anchor={anchor}
          onClose={close}
          ignore={button}
          role={asking ? "dialog" : "presentation"}
          label="Image"
        >
          {asking && imageByUrl ? (
            <form
              className="tse-field"
              style={{ padding: 4, minWidth: 280 }}
              onSubmit={(e) => {
                e.preventDefault();
                if (!url.trim()) return;
                close();
                imageByUrl(url.trim());
              }}
            >
              <label htmlFor="tse-image-url">Image address</label>
              <input
                id="tse-image-url"
                type="text"
                value={url}
                placeholder="https://…/picture.png"
                // biome-ignore lint/a11y/noAutofocus: the field opened to type into it
                autoFocus
                onChange={(e) => setUrl(e.target.value)}
              />
              <span className="tse-actions">
                <button type="submit" className="tse-button" data-variant="primary">
                  Insert image
                </button>
              </span>
            </form>
          ) : (
            <MenuList label="Insert image" entries={entries} />
          )}
        </Popover>
      )}
    </>
  );
};

// ---------------------------------------------------------------------------
// Find and replace

/** What the find bar searches for, read by the decorations it draws. */
export interface FindState {
  query: string;
  options: FindOptions;
  /** The match the bar is on (its start), drawn as the current one. */
  current: number | null;
}

/** Matches of a search at a state, worked out once a state (the bar and the highlights ask alike). */
const found = new WeakMap<EditorState, { key: string; matches: FindMatch[] }>();

/** Where the find bar's search is in `state`. */
export const matchesIn = (state: EditorState, schema: EditorSchema, find: FindState): FindMatch[] => {
  if (!find.query) return [];
  const key = JSON.stringify([find.query, find.options]);
  const hit = found.get(state);
  if (hit?.key === key) return hit.matches;
  const matches = findMatches(state, find.query, find.options, schema);
  found.set(state, { key, matches });
  return matches;
};

/**
 * The find bar (Ctrl+F; with its replace row, Ctrl+H): matches highlighted on the pages, the one
 * it is on selected, Enter and Shift+Enter to the next and previous, Escape back to the document
 * with that match selected.
 */
export const FindBar = ({
  view,
  find,
  setFind,
  replace,
  setReplace,
  onClose,
}: {
  view: EditorView;
  find: FindState;
  setFind: (f: FindState) => void;
  replace: boolean;
  setReplace: (open: boolean) => void;
  onClose: () => void;
}) => {
  useViewFrame(view);
  const field = useRef<HTMLInputElement>(null);
  const [replacement, setReplacement] = useState("");
  // Unplaced until measured, but focusable (a hidden element isn't, and its field takes the keys at once).
  const [style, setStyle] = useState<CSSProperties>({ opacity: 0 });
  const matches = matchesIn(view.state, view.schema, find);
  const index = useMemo(() => {
    if (matches.length === 0) return -1;
    const at = matches.findIndex((m) => m.from === find.current);
    return at >= 0 ? at : -1;
  }, [matches, find.current]);
  // Opened (again, Ctrl+F while open): the field has the keys, its text selected.
  useEffect(() => {
    field.current?.focus();
    field.current?.select();
  }, []);
  // Under the fixed toolbar, at the pane's right.
  useLayoutEffect(() => {
    const place = () => {
      const pane = paneOf(view);
      setStyle({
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
    if (!m) return;
    setFind({ ...find, current: m.from });
    view.run(() => ({ edits: [], selection: { anchor: m.from, head: m.to } }));
    view.redraw();
  };
  const next = (by: 1 | -1) => {
    if (matches.length === 0) return;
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
    const head = view.state.from;
    const matchesNow = findMatches(view.state, query, find.options, view.schema);
    const first = matchesNow.find((m) => m.from >= head) ?? matchesNow[0];
    setFind({ ...find, query, current: first?.from ?? null });
    if (first) view.run(() => ({ edits: [], selection: { anchor: first.from, head: first.to } }));
    view.redraw();
  };
  const toggle = (option: keyof FindOptions) => {
    setFind({ ...find, options: { ...find.options, [option]: !find.options[option] }, current: null });
    view.redraw();
  };
  const replaceOne = () => {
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
    if (view.run(replaceAll(find.query, replacement, find.options))) setFind({ ...find, current: null });
    view.redraw();
  };
  const count =
    find.query === ""
      ? ""
      : matches.length === 0
        ? "No results"
        : `${index >= 0 ? index + 1 : "–"} of ${matches.length}`;
  return (
    <Layer>
      {/* Escape anywhere in it closes it. */}
      <search
        className="tse-find"
        aria-label={replace ? "Find and replace" : "Find in document"}
        style={style}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            onClose();
          }
        }}
      >
        <div className="tse-find-row">
          <input
            ref={field}
            className="tse-find-field"
            type="text"
            aria-label="Find in document"
            placeholder="Find in document"
            value={find.query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault();
              next(e.shiftKey ? -1 : 1);
            }}
          />
          <span className="tse-find-count" aria-live="polite">
            {count}
          </span>
          <Button
            label="Previous"
            icon="arrow-up"
            shortcut="Shift-Enter"
            disabled={matches.length === 0}
            onClick={() => next(-1)}
          />
          <Button
            label="Next"
            icon="arrow-down"
            shortcut="Enter"
            disabled={matches.length === 0}
            onClick={() => next(1)}
          />
          <Button
            label="Match case"
            icon="case-sensitive"
            active={!!find.options.matchCase}
            onClick={() => toggle("matchCase")}
          />
          <Button
            label="Whole words"
            icon="whole-word"
            active={!!find.options.wholeWord}
            onClick={() => toggle("wholeWord")}
          />
          <Button
            label="Replace"
            icon="replace"
            shortcut={REPLACE_KEY}
            active={replace}
            onClick={() => setReplace(!replace)}
          />
          <Button label="Close" icon="x" shortcut="Escape" onClick={onClose} />
        </div>
        {replace && (
          <div className="tse-find-row">
            <input
              className="tse-find-field"
              type="text"
              aria-label="Replace with"
              placeholder="Replace with"
              value={replacement}
              onChange={(e) => setReplacement(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== "Enter") return;
                e.preventDefault();
                replaceOne();
              }}
            />
            <button
              type="button"
              className="tse-button tse-text-button"
              disabled={matches.length === 0}
              onMouseDown={keepFocus}
              onClick={replaceOne}
            >
              Replace
            </button>
            <button
              type="button"
              className="tse-button tse-text-button"
              disabled={matches.length === 0}
              onMouseDown={keepFocus}
              onClick={replaceEvery}
            >
              Replace all
            </button>
          </div>
        )}
      </search>
    </Layer>
  );
};
