// The fixed toolbar above the pages and the floating one over a text selection, from the plugins'
// items, without their markup. The fixed one is laid out as Google Docs' is: the insert menu, search,
// undo, redo, print and paint format, zoom, the text style, the font and its size, bold, italic,
// underline and the colours, link and image, alignment, lists, indentation and clear formatting;
// what doesn't fit goes, least used first, into a ⋮ menu. A WAI-ARIA toolbar: one Tab stop, the
// arrows between its controls, Escape back to the document, Alt+F10 to it from the document.

import type { EditorState, EditorView, ToolbarItem } from "@typstream/editor-core";
import {
  type CSSProperties,
  createContext,
  type FocusEvent as ReactFocusEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { TypstEditorController } from "./editor";
import { useEditorFrame } from "./hooks";
import { SEL } from "./keys";
import { type Box, componentBarBox, overlaps, paneOf } from "./place";
import { laidOutText } from "./size";

// ---------------------------------------------------------------------------
// What a toolbar shows

const runnable = new WeakMap<EditorState, Map<ToolbarItem, boolean>>();

/**
 * Whether an item does anything at the view's state: what its `enabled` says, else whether its
 * command applies (Align in a list item doesn't). Worked out once per state.
 * @beta
 */
export const canRun = (view: EditorView, item: ToolbarItem): boolean => {
  const { state, schema } = view;
  let known = runnable.get(state);
  if (!known) {
    known = new Map();
    runnable.set(state, known);
  }
  let can = known.get(item);
  if (can === undefined) {
    can = item.enabled ? item.enabled(state, schema) : item.run ? item.run(state, schema) !== null : false;
    known.set(item, can);
  }
  return can;
};

/** Groups in the order Google Docs' toolbar has them; a plugin's own come after. @beta */
export const TOOLBAR_ORDER: readonly string[] = [
  "add",
  "tools",
  "zoom",
  "styles",
  "block",
  "font",
  "size",
  "marks",
  "color",
  "insert",
  "align",
  "list",
  "indent",
  "clear",
  "script",
];

/** Items in their groups (`ToolbarItem.group`, else their own), the groups in `order`. @beta */
export const groupItems = (
  items: readonly ToolbarItem[],
  order: readonly string[] = TOOLBAR_ORDER,
): ToolbarItem[][] => {
  const groups = new Map<string, ToolbarItem[]>();
  for (const item of items) {
    const g = item.group ?? item.key;
    if (!groups.has(g)) groups.set(g, []);
    (groups.get(g) as ToolbarItem[]).push(item);
  }
  const rank = (g: string) => {
    const i = order.indexOf(g);
    return i < 0 ? order.length : i;
  };
  return [...groups.entries()].sort((a, b) => rank(a[0]) - rank(b[0])).map(([, v]) => v);
};

/**
 * What a toolbar shows at the view's state, as a string: a toolbar renders again only when this
 * changes, not on every key.
 * @beta
 */
export const toolbarStamp = (view: EditorView, items: readonly ToolbarItem[]): string => {
  const { state, schema } = view;
  const shown = laidOutText(view);
  const parts: unknown[] = [
    view.history.canUndo,
    view.history.canRedo,
    shown?.size,
    shown?.font,
    !!state.selection.node,
  ];
  const visit = (item: ToolbarItem) => {
    if (item.prompt) parts.push(item.prompt.value(state, schema));
    else if (item.picker) parts.push(item.picker.value(state, schema));
    else if (item.items) {
      parts.push(item.current?.(state, schema) ?? null);
      for (const i of item.items) parts.push(i.active?.(state, schema) ?? null, canRun(view, i));
    } else parts.push(item.active?.(state, schema) ?? null, canRun(view, item));
  };
  for (const item of items) visit(item);
  return JSON.stringify(parts);
};

/**
 * The layout of the fixed toolbar's controls: groups of keys, in order, with a separator between
 * groups. The editor's own: `add` (the Insert menu), `search`, `undo`, `redo`, `print`, `paint`,
 * `zoom` and `image`; the plugins' items by their `key` (`styles`, `font`, `size`, `strong`, `emph`,
 * `underline`, `color`, `highlight`, `link`, `align`, `list`, `enum`, `outdent`, `indent`,
 * `clear-formatting`, `strike`, `sub`, `super`, and a plugin's own).
 * @beta
 */
export type ToolbarLayout = readonly (readonly string[])[];

/**
 * A control of the fixed toolbar: a plugin's item, or one of the editor's own tools by its key
 * (`add`, `search`, `undo`, `redo`, `print`, `paint`, `zoom`, `image`).
 * @beta
 */
export interface ToolbarControl {
  /** The control's key, as a `ToolbarLayout` names it. */
  key: string;
  /** The group it is in by default. */
  group: string;
  /** The plugin's item; none for the editor's own tools. */
  item?: ToolbarItem;
}

/** A group of the fixed toolbar's controls, by the key the ⋮ menu knows it by. @beta */
export interface ToolbarGroup {
  /** The group's key: its first control's default group (what the ⋮ menu hides it by). */
  key: string;
  /** Its controls, in order. */
  controls: readonly ToolbarControl[];
}

/** The fixed toolbar's controls in their default groups: the editor's tools, then the plugins' items by group. */
const controlsOf = (view: EditorView): ToolbarControl[][] => {
  const items = view.plugins.flatMap((p) => p.toolbar ?? []);
  const byGroup = groupItems(items);
  // The image sits with the link, as Google Docs' insert buttons do.
  const images: ToolbarControl[] = [{ key: "image", group: "insert" }];
  const groups: ToolbarControl[][] = [
    // The insert menu first, where Google Docs' Insert menu is: a question, a table or an equation is
    // what a teacher adds most, so it never goes into the ⋮ menu.
    ...(view.plugins.some((p) => p.insert?.length) ? [[{ key: "add", group: "add" }]] : []),
    ["search", "undo", "redo", "print", "paint"].map((key) => ({ key, group: "tools" })),
    [{ key: "zoom", group: "zoom" }],
  ];
  let inserted = false;
  for (const group of byGroup) {
    const key = group[0]?.group ?? group[0]?.key ?? String(groups.length);
    const isInsert = key === "insert";
    // The insert buttons where the insert group would be, if no plugin item has it.
    if (!inserted && !isInsert && TOOLBAR_ORDER.indexOf(key) > TOOLBAR_ORDER.indexOf("insert")) {
      groups.push(images);
      inserted = true;
    }
    groups.push([...group.map((item) => ({ key: item.key, group: key, item })), ...(isInsert ? images : [])]);
    if (isInsert) inserted = true;
  }
  if (!inserted) groups.push(images);
  return groups;
};

/** The controls in the groups `layout` names, in its order: unknown keys, repeats and empty groups left out. */
const arrange = (defaults: ToolbarControl[][], layout: ToolbarLayout): ToolbarControl[][] => {
  const byKey = new Map(defaults.flat().map((c) => [c.key, c]));
  const used = new Set<string>();
  const out: ToolbarControl[][] = [];
  for (const keys of layout) {
    const group = keys.flatMap((k) => {
      const c = byKey.get(k);
      if (!c || used.has(k)) return [];
      used.add(k);
      return [c];
    });
    if (group.length) out.push(group);
  }
  return out;
};

/**
 * The fixed toolbar's groups: its controls by default (Google Docs' layout), or laid out as `layout`
 * says (a layout, or a function from the default to one). The image control is in it whether or not
 * the editor can insert one: a UI shows it where `uploadImage` or `imageByUrl` is set.
 * @beta
 */
export const toolbarGroups = (
  editor: TypstEditorController,
  layout?: ToolbarLayout | ((defaults: ToolbarLayout) => ToolbarLayout),
): ToolbarGroup[] => {
  const view = editor.view;
  if (!view) return [];
  const defaults = controlsOf(view);
  const groups = layout
    ? arrange(defaults, typeof layout === "function" ? layout(defaults.map((g) => g.map((c) => c.key))) : layout)
    : defaults;
  return groups.map((g, i) => ({
    // A group by the default group of its first control (which goes into the ⋮ menu when), once each.
    key:
      groups.findIndex((o) => o[0]?.group === g[0]?.group) === i
        ? (g[0] as ToolbarControl).group
        : `${(g[0] as ToolbarControl).group}+${i}`,
    controls: g,
  }));
};

// ---------------------------------------------------------------------------
// The ⋮ menu

/** Room the ⋮ button takes, with its separator. */
const MORE_WIDTH = 44;

/**
 * Which groups go into the ⋮ menu first where the row has no room: the least used. Bold, italic
 * and underline, the insert menu, and undo stay longest. A plugin's own groups go before all of them.
 */
const HIDE_ORDER = [
  "script",
  "clear",
  "indent",
  "list",
  "align",
  "insert",
  "zoom",
  "color",
  "size",
  "font",
  "styles",
  "tools",
  "marks",
  "add",
];

/** The groups to put in the ⋮ menu so the rest fit `room`, given each group's width by key. @beta */
export const groupsToHide = (keys: readonly string[], widths: ReadonlyMap<string, number>, room: number): string[] => {
  const width = (k: string) => widths.get(k) ?? 0;
  const total = keys.reduce((a, k) => a + width(k), 0);
  if (total <= room + 0.5) return [];
  const rank = (k: string) => {
    // A group an app's layout made again (`marks+3`) goes when the one it is part of would.
    const i = HIDE_ORDER.indexOf(k.replace(/\+\d+$/, ""));
    return i < 0 ? -1 : i;
  };
  const order = [...keys].sort((a, b) => rank(a) - rank(b) || keys.indexOf(b) - keys.indexOf(a));
  const hidden: string[] = [];
  let used = total + MORE_WIDTH;
  for (const k of order) {
    if (used <= room) break;
    hidden.push(k);
    used -= width(k);
  }
  // Room left by a wide group that went: the narrower ones after it in the order come back, most used first.
  for (const k of [...hidden].reverse()) {
    if (used + width(k) > room) continue;
    hidden.splice(hidden.indexOf(k), 1);
    used += width(k);
  }
  return hidden;
};

/**
 * Where the focus goes when a popup closes: back where it was when it opened (the document, after a
 * click on a button that leaves the focus there; the button, from the keyboard), so the selection is
 * as it was.
 */
const useReturnFocus = (button: RefObject<HTMLElement | null>) => {
  // One object for the component's life: effects that remember don't run again for it.
  const [focus] = useState(() => {
    let before: HTMLElement | null = null;
    return {
      remember: () => {
        const active = button.current?.ownerDocument.activeElement;
        before = active instanceof HTMLElement && active !== active.ownerDocument.body ? active : null;
      },
      restore: () => {
        const el = before?.isConnected ? before : button.current;
        before = null;
        el?.focus({ preventScroll: true });
      },
    };
  });
  return focus;
};

// ---------------------------------------------------------------------------
// Registries: what opens what, across a view's toolbars

/** A view's prompt buttons by their item's key, in the order they were mounted: what opens their fields. */
const prompts = new WeakMap<EditorView, { key: string; button: () => HTMLElement | null; open: () => void }[]>();

/** What opens a view's ⋮ menu, while the fixed toolbar has one. */
const overflows = new WeakMap<EditorView, () => void>();

/** A prompt to open once its button is mounted (in the ⋮ menu, which was opened for it). */
const pending = new WeakMap<EditorView, string>();

/** What focuses a view's fixed toolbar (its Tab stop). */
const toolbars = new WeakMap<EditorView, () => boolean>();

/**
 * Opens a prompt item's field (the link's, on Ctrl+K) from the toolbar that shows it: the floating
 * one over a selection, else the fixed one (from its ⋮ menu, opened for it). `false` when no toolbar
 * has the item.
 * @beta
 */
export const openPrompt = (view: EditorView, key: string): boolean => {
  // Not the floating toolbar's at a caret: it is going (it shows over a selection only), and its field with it,
  // though it may still be there for the frame it takes to follow the view.
  const { selection } = view.state;
  const floats = selection.anchor !== selection.head && !selection.node;
  const shown = (prompts.get(view) ?? []).filter((p) => {
    const b = p.button();
    if (!b || p.key !== key || getComputedStyle(b).visibility === "hidden") return false;
    return floats || !b.closest(SEL.floating);
  });
  const one = shown.find((p) => p.button()?.closest(SEL.floating)) ?? shown[0];
  if (!one) {
    // In the fixed toolbar's ⋮ menu: opened, then the field once its button is there.
    const more = overflows.get(view);
    if (!more) return false;
    pending.set(view, key);
    more();
    return true;
  }
  // In a narrow editor the fixed toolbar's button may be scrolled out of its row.
  one.button()?.scrollIntoView({ block: "nearest", inline: "nearest" });
  one.open();
  return true;
};

/** Focuses the view's fixed toolbar, at its Tab stop (Alt+F10); `false` without one. @beta */
export const focusToolbar = (view: EditorView): boolean => toolbars.get(view)?.() ?? false;

// ---------------------------------------------------------------------------
// The fixed toolbar

/** The fixed toolbar's controls the arrows move between: its buttons and fields, not a hidden file input. */
const CONTROL = 'button, input:not([type="file"]):not([type="hidden"])';

/** Options of {@link useFixedToolbar}. @beta */
export interface FixedToolbarOptions {
  /** The app's layout of the controls (see {@link ToolbarLayout}). */
  layout?: ToolbarLayout | ((defaults: ToolbarLayout) => ToolbarLayout);
  /** The room a group's separator takes (px, margins included): the first group shown has none. Default 11. */
  separatorWidth?: number;
}

/** What {@link useFixedToolbar} returns. @beta */
export interface FixedToolbar {
  /** Every group, in order. */
  readonly groups: readonly ToolbarGroup[];
  /** The groups the row has room for. */
  readonly shown: readonly ToolbarGroup[];
  /** The groups in the ⋮ menu (none: no ⋮ button). */
  readonly overflow: readonly ToolbarGroup[];
  /** Changes whenever what the toolbar shows does: a key for memoizing its controls. */
  readonly stamp: string;
  /** For the toolbar's element: a WAI-ARIA toolbar, one Tab stop, the arrows, Escape back to the document. */
  readonly toolbarProps: {
    ref: RefObject<HTMLDivElement | null>;
    role: "toolbar";
    "aria-label": string;
    "aria-orientation": "horizontal";
    "data-typst-editor-toolbar": "";
    onFocus(event: ReactFocusEvent): void;
    onKeyDown(event: ReactKeyboardEvent): void;
  };
  /** For the row the groups are in: measured to know how many fit (it shouldn't wrap; overflow hidden). */
  readonly rowRef: RefObject<HTMLDivElement | null>;
  /** For each group's element in the row: measured by its key. */
  groupProps(key: string): { "data-toolbar-group": string };
}

/**
 * The toolbar above the pages, in one row: groups that don't fit go, least used first, into a ⋮
 * menu at its end (`overflow`), so its height (and the pages under it) never moves. Its controls are
 * its buttons and fields (`button`, `input`): one is its Tab stop, the arrows, Home and End move
 * between them, Escape goes back to the document; Alt+F10 in the document comes to it.
 * @beta
 */
export const useFixedToolbar = (editor: TypstEditorController, options: FixedToolbarOptions = {}): FixedToolbar => {
  const view = editor.view;
  useEditorFrame(view);
  const separator = options.separatorWidth ?? 11;
  const items = view ? view.plugins.flatMap((p) => p.toolbar ?? []) : [];
  const groups = toolbarGroups(editor, options.layout);
  const stamp = view
    ? `${toolbarStamp(view, items)}|${editor.zoom}|${!!editor.paint}|${editor.printing}|${groups.map((g) => g.key).join(" ")}`
    : "";
  const bar = useRef<HTMLDivElement>(null);
  const row = useRef<HTMLDivElement>(null);
  /** The groups in the ⋮ menu, by key: what the row has no room for. */
  const [hidden, setHidden] = useState<readonly string[]>([]);
  /** Each group's width by key, as last measured in the row. */
  const widths = useRef(new Map<string, number>());
  /** The control that is the toolbar's Tab stop: the one last focused. */
  const stop = useRef<HTMLButtonElement | HTMLInputElement | null>(null);
  // The toolbar's own controls: not those of a popup opened from it (another layer), nor a nested toolbar's.
  const controls = useCallback(
    () =>
      [...(bar.current?.querySelectorAll<HTMLButtonElement | HTMLInputElement>(CONTROL) ?? [])].filter(
        (c) => c.closest(SEL.toolbar) === bar.current && !c.closest("[hidden]"),
      ),
    [],
  );
  const rove = useCallback(
    (to?: HTMLButtonElement | HTMLInputElement) => {
      const all = controls();
      const enabled = all.filter((b) => !b.disabled);
      const next = to ?? (stop.current && enabled.includes(stop.current) ? stop.current : (enabled[0] ?? null));
      stop.current = next;
      for (const b of all) {
        const index = b === next ? 0 : -1;
        if (b.tabIndex !== index) b.tabIndex = index;
      }
      // A control disabled under the focus (Undo, with nothing left to undo) would keep it, and take no keys.
      const active = bar.current?.ownerDocument.activeElement as HTMLButtonElement | HTMLInputElement | null;
      if (active?.disabled && all.includes(active)) next?.focus();
    },
    [controls],
  );
  // After every render: a selection enables and disables controls.
  useLayoutEffect(() => rove());
  // How many groups fit: measured after every render (a group's width changes with what it shows) and
  // when the toolbar's width does.
  const measure = useCallback(() => {
    const el = row.current;
    if (!el) return;
    const shownGroups = [...el.querySelectorAll<HTMLElement>("[data-toolbar-group]")].filter(
      (g) => g.parentElement === el,
    );
    // Without its separator: the first shown has none, wherever it was.
    for (const [i, g] of shownGroups.entries())
      widths.current.set(g.dataset.toolbarGroup as string, g.getBoundingClientRect().width + (i === 0 ? separator : 0));
    const keys = (el.dataset.groups ?? "").split(" ").filter(Boolean);
    const next = groupsToHide(keys, widths.current, el.clientWidth);
    setHidden((h) => (h.join(" ") === next.join(" ") ? h : next));
  }, [separator]);
  useLayoutEffect(() => {
    if (row.current) row.current.dataset.groups = groups.map((g) => g.key).join(" ");
    measure();
  });
  useLayoutEffect(() => {
    const el = bar.current;
    if (!el) return;
    const sizes = new ResizeObserver(measure);
    sizes.observe(el);
    return () => sizes.disconnect();
  }, [measure]);
  // Alt+F10 in the document: to the toolbar's Tab stop.
  useEffect(() => {
    if (!view) return;
    const focus = () => {
      const first =
        stop.current?.isConnected && !stop.current.disabled ? stop.current : controls().find((c) => !c.disabled);
      first?.focus();
      return !!first;
    };
    toolbars.set(view, focus);
    return () => {
      if (toolbars.get(view) === focus) toolbars.delete(view);
    };
  }, [view, controls]);
  // A popover's keys and focus come here too, through React's tree: only the toolbar's own controls count.
  const own = (target: EventTarget) => controls().includes(target as HTMLButtonElement);
  return {
    groups,
    shown: groups.filter((g) => !hidden.includes(g.key)),
    overflow: groups.filter((g) => hidden.includes(g.key)),
    stamp,
    toolbarProps: {
      ref: bar,
      role: "toolbar",
      "aria-label": "Formatting",
      "aria-orientation": "horizontal",
      "data-typst-editor-toolbar": "",
      onFocus: (e) => {
        if (own(e.target)) rove(e.target as HTMLButtonElement);
      },
      onKeyDown: (e) => {
        if (!own(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
        const enabled = controls().filter((b) => !b.disabled);
        const at = enabled.indexOf(e.target as HTMLButtonElement);
        const n = enabled.length;
        if (e.key === "ArrowRight") enabled[(at + 1) % n]?.focus();
        else if (e.key === "ArrowLeft") enabled[(at + n - 1) % n]?.focus();
        else if (e.key === "Home") enabled[0]?.focus();
        else if (e.key === "End") enabled[n - 1]?.focus();
        else if (e.key === "Escape") view?.focus();
        else return;
        e.preventDefault();
      },
    },
    rowRef: row,
    groupProps: (key) => ({ "data-toolbar-group": key }),
  };
};

/** What {@link useOverflowMenu} returns. @beta */
export interface OverflowMenu {
  /** Whether the ⋮ menu is open. */
  readonly open: boolean;
  /** Closes it, the focus back where it was when it opened. */
  close(): void;
  /** For the ⋮ button's `onClick`: opened from the keys (the button had the focus), the focus goes into its row. */
  toggle(): void;
  /** For the ⋮ button: what the focus goes back to from the keys. */
  readonly buttonRef: RefObject<HTMLButtonElement | null>;
  /** For the row of what didn't fit: a toolbar of its own, the arrows between its controls, Tab out. */
  readonly rowProps: {
    ref: RefObject<HTMLDivElement | null>;
    role: "toolbar";
    "aria-label": string;
    onKeyDown(event: ReactKeyboardEvent): void;
  };
}

/**
 * The ⋮ button's menu: the row of what didn't fit, as Google Docs opens it under the toolbar. A
 * prompt's shortcut (Ctrl+K) opens it when its item is in there.
 * @beta
 */
export const useOverflowMenu = (view: EditorView): OverflowMenu => {
  const [open, setOpen] = useState(false);
  const latest = useRef(open);
  latest.current = open;
  const button = useRef<HTMLButtonElement>(null);
  const focus = useReturnFocus(button);
  const row = useRef<HTMLDivElement>(null);
  /** Opened from the keys (the button had the focus): the focus goes into its row. */
  const fromKeys = useRef(false);
  /** The row's controls, not those of the popups opened from it (another layer). */
  const controls = () =>
    [...(row.current?.querySelectorAll<HTMLElement>(`button:not(:disabled), ${CONTROL}`) ?? [])].filter(
      (c) => !(c as HTMLButtonElement).disabled,
    );
  useEffect(() => {
    if (!open || !fromKeys.current) return;
    fromKeys.current = false;
    const frame = requestAnimationFrame(() => controls()[0]?.focus());
    return () => cancelAnimationFrame(frame);
  });
  useEffect(() => {
    const show = () => {
      if (latest.current) return;
      focus.remember();
      setOpen(true);
    };
    overflows.set(view, show);
    return () => {
      if (overflows.get(view) === show) overflows.delete(view);
    };
  }, [view, focus]);
  const close = () => {
    focus.restore();
    setOpen(false);
  };
  return {
    open,
    close,
    toggle: () => {
      if (open) return close();
      fromKeys.current = button.current?.ownerDocument.activeElement === button.current;
      focus.remember();
      setOpen(true);
    },
    buttonRef: button,
    rowProps: {
      ref: row,
      role: "toolbar",
      "aria-label": "More formatting",
      onKeyDown: (e) => {
        const all = controls();
        const at = all.indexOf(e.target as HTMLElement);
        if (at < 0 || e.ctrlKey || e.metaKey || e.altKey) return;
        const n = all.length;
        if (e.key === "ArrowRight") all[(at + 1) % n]?.focus();
        else if (e.key === "ArrowLeft") all[(at + n - 1) % n]?.focus();
        else if (e.key === "Home") all[0]?.focus();
        else if (e.key === "End") all[n - 1]?.focus();
        else if (e.key === "Tab") return close();
        else return;
        e.preventDefault();
      },
    },
  };
};

// ---------------------------------------------------------------------------
// A prompt's field (a link's URL)

/** What {@link usePromptField} returns. @beta */
export interface PromptField {
  /** Whether the field is open. */
  readonly open: boolean;
  /** Opens the field with what the item has at the selection (the link's URL), or closes it. */
  toggle(): void;
  /** Closes the field, the focus back where it was when it opened. */
  close(): void;
  /** The item's value at the selection (the link's URL), `null` where it has none: its button shows pressed. */
  readonly current: string | null;
  /** What the field holds. */
  readonly draft: string;
  /** For the field's `onChange` (a refusal is forgotten). */
  setDraft(text: string): void;
  /** What was typed isn't something the item takes (a link that would run code): the field says so. */
  readonly refused: boolean;
  /** Applies what was typed (Enter); refused, the field stays open. */
  submit(): void;
  /** Takes the item off (the link). */
  remove(): void;
  /** For the button: a prompt's shortcut (Ctrl+K) opens the field of the toolbar it is shown in. */
  readonly buttonRef: RefObject<HTMLButtonElement | null>;
}

/**
 * A prompt item's field (`ToolbarItem.prompt`: a link's URL): opened from its button, or by its
 * shortcut (Ctrl+K) from the toolbar that shows it; Enter applies it, Remove takes it off.
 * @beta
 */
export const usePromptField = (view: EditorView, item: ToolbarItem): PromptField => {
  const prompt = item.prompt as NonNullable<ToolbarItem["prompt"]>;
  const [open, setOpen] = useState(false);
  const [draft, setDraftState] = useState("");
  const [refused, setRefused] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const focus = useReturnFocus(button);
  useHoldFloating(open);
  const current = prompt.value(view.state, view.schema);
  const close = () => {
    focus.restore();
    setOpen(false);
  };
  const show = () => {
    if (open) return close();
    // Read now, not at the last render: the toolbars follow the view a frame late, and Ctrl+K may come sooner.
    setDraftState(prompt.value(view.state, view.schema) ?? "");
    setRefused(false);
    focus.remember();
    setOpen(true);
  };
  const apply = (value: string | null) => {
    const command = prompt.apply(value);
    // Refused: the field stays open and says so, rather than closing as if it had worked.
    if (value?.trim() && command(view.state, view.schema) === null) return setRefused(true);
    close();
    view.run(command);
    view.focus();
  };
  const latest = useRef({ open, show });
  latest.current = { open, show };
  useEffect(() => {
    const entry = {
      key: item.key,
      button: () => button.current,
      open: () => {
        if (!latest.current.open) latest.current.show();
      },
    };
    const list = prompts.get(view) ?? [];
    prompts.set(view, list);
    list.push(entry);
    if (pending.get(view) === item.key) {
      pending.delete(view);
      entry.open();
    }
    return () => {
      list.splice(list.indexOf(entry), 1);
    };
  }, [view, item.key]);
  return {
    open,
    toggle: show,
    close,
    current,
    draft,
    setDraft: (text) => {
      setDraftState(text);
      setRefused(false);
    },
    refused,
    submit: () => apply(draft),
    remove: () => apply(null),
    buttonRef: button,
  };
};

// ---------------------------------------------------------------------------
// The floating toolbar

/**
 * Says a popover is open on the floating toolbar around it, until what it returns is called: the
 * floating toolbar stays while its link field has the focus the document had. Provided by the
 * floating toolbar (`useFloatingToolbar`'s `hold`).
 * @beta
 */
export const FloatingHold = createContext<(() => () => void) | null>(null);

/** Keeps the floating toolbar around this popover while `open` (see {@link FloatingHold}). @beta */
export const useHoldFloating = (open: boolean): void => {
  const hold = useContext(FloatingHold);
  useLayoutEffect(() => (open ? hold?.() : undefined), [hold, open]);
};

/** Between the floating toolbar and the selection's line. */
const GAP = 10;

/** What {@link useFloatingToolbar} returns. @beta */
export interface FloatingToolbar {
  /** Whether it shows: a text selection, the editor focused (or a popover of its own open), the pointer released. */
  readonly show: boolean;
  /** The plugins' floating items, in their groups. */
  readonly groups: readonly (readonly ToolbarItem[])[];
  /** Changes whenever what the toolbar shows does: a key for memoizing its controls. */
  readonly stamp: string;
  /** For the toolbar's element (fixed): measured and placed. */
  readonly toolbarProps: {
    ref: RefObject<HTMLDivElement | null>;
    role: "toolbar";
    "aria-label": string;
    "data-typst-editor-floating": "";
    style: CSSProperties;
  };
  /** For {@link FloatingHold}'s provider around its controls. */
  hold(): () => void;
}

/**
 * The toolbar over a text selection (Plate's floating toolbar), while the editor has focus: above
 * its first line and clear of it, centred on it; below its last line where there is no room above,
 * under the fixed toolbar; never over the bar of the component the selection is in. It comes once
 * the pointer is released (not under a drag going up), is hidden while the selection is scrolled
 * out of view, and stays inside the editor's box.
 * @beta
 */
export const useFloatingToolbar = (view: EditorView): FloatingToolbar => {
  useEditorFrame(view);
  const ref = useRef<HTMLDivElement>(null);
  const [style, setStyle] = useState<CSSProperties | null>(null);
  // A popover of its own open (the link's field has the focus the document had).
  const [held, setHeld] = useState(0);
  const hold = useCallback(() => {
    setHeld((n) => n + 1);
    return () => setHeld((n) => n - 1);
  }, []);
  // The pointer down in the document: a selection being dragged out.
  const [pressed, setPressed] = useState(false);
  useEffect(() => {
    const down = (e: PointerEvent) => {
      if (e.button === 0) setPressed(true);
    };
    const up = () => setPressed(false);
    view.element.addEventListener("pointerdown", down, true);
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", up, true);
    return () => {
      view.element.removeEventListener("pointerdown", down, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", up, true);
    };
  }, [view]);
  const { selection } = view.state;
  const items = view.plugins.flatMap((p) => p.floating ?? []);
  const show =
    (view.focused || held > 0) &&
    !pressed &&
    selection.anchor !== selection.head &&
    !selection.node &&
    items.length > 0;
  // Placed again when the selection or the layout under it changes.
  useLayoutEffect(() => {
    if (!show) {
      setStyle(null);
      return;
    }
    const place = () => {
      const rects = view.selectionRects();
      const first = rects[0];
      const last = rects[rects.length - 1];
      const el = ref.current;
      if (!first || !last || !el) return setStyle(null);
      const pane = paneOf(view);
      // Measured at the width it may take: it wraps in an editor narrower than its row.
      const maxWidth = Math.max(pane.right - pane.left, 0);
      el.style.maxWidth = `${maxWidth}px`;
      const width = el.offsetWidth;
      const height = el.offsetHeight;
      const left = Math.min(...rects.map((r) => r.left));
      const right = Math.max(...rects.filter((r) => Math.abs(r.top - first.top) < 2).map((r) => r.right));
      const x = Math.max(pane.left, Math.min((left + right) / 2 - width / 2, pane.right - width));
      const at = (top: number): Box => ({ left: x, right: x + width, top, bottom: top + height });
      // The bar of the component the selection is in has its place by the component: not over it.
      const bar = componentBarBox(view);
      const fits = (top: number) =>
        top >= pane.top + 4 && top + height <= pane.bottom - 4 && !(bar && overlaps(at(top), bar));
      // Above the selection; below it; then clear of the bar, above or below that.
      const y =
        [
          first.top - height - GAP,
          last.bottom + GAP,
          ...(bar ? [bar.top - height - GAP, bar.bottom + GAP] : []),
          // A selection taller than what shows: at the top of it, over the selection.
        ].find(fits) ?? pane.top + 4;
      // The selection scrolled out of view: not over the fixed toolbar, nor over what is around the pages.
      const out = last.bottom <= pane.top || first.top >= pane.bottom;
      setStyle({ position: "fixed", left: x, top: y, maxWidth, ...(out ? { visibility: "hidden" } : {}) });
    };
    place();
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [show, view, view.state, view.layout]);
  return {
    show,
    groups: groupItems(items),
    stamp: show ? toolbarStamp(view, items) : "",
    toolbarProps: {
      ref,
      role: "toolbar",
      "aria-label": "Selection",
      "data-typst-editor-floating": "",
      style: style ?? { position: "fixed", visibility: "hidden", left: 0, top: 0 },
    },
    hold,
  };
};
